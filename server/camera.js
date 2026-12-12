// One camera: reads frames with ffmpeg, detects motion, fires alerts, drives the recorder,
// and reconnects by itself when the feed freezes or drops.
import net from 'node:net';
import { spawn } from 'node:child_process';
import { SW, SH, buildMask, detect, packDiff } from './motion.js';
import { MotionLog } from './motionlog.js';
import { Recorder, inputArgs, looksLikeSnapshot } from './recorder.js';
import { explainFfmpeg } from './explain.js';
import { logEvent, ffmpegPath } from './store.js';


const FIRST_PICTURE_MS = 30000;

export class Camera {
  constructor(cfg, hub) {
    this.cfg = cfg; this.hub = hub; this.closed = false;
    this.proc = null; this.server = null; this.backoff = 2000;
    this.pick = 0; this.tries = 0; this.problem = null; this.okTransport = null; this.snapUrls = new Set(); // see ways()
    this.downSince = Date.now(); this.offlineSent = false; // for camera offline / back online alerts
    this.reset();
    this.mlog = new MotionLog(); // motion level per second, saved with each clip (CAM-110)
    this.rec = new Recorder(this);
    this.timer = setInterval(() => this.watchdog(), 2000);
    this.start();
  }
  get ffmpegPath() { return ffmpegPath(this.hub.config.ffmpeg); }
  reset() {
    this.det = {}; this.maskInfo = buildMask(this.cfg.motion.zones);
    this.status = 'starting'; this.jpeg = null; this.diff = null;
    this.level = 0; this.inRange = false; this.motion = false; this.calib = true;
    this.lastMo = 0; this.moStart = 0; this.lastAlert = 0; this.alertOn = false; this.recLastMo = 0;
    this.lastFrame = 0; this.lastProc = 0; this.frameTimes = []; this.fps = 0;
    this.aiBusy = false; this.aiNext = 0; this.aiQuietLog = 0; this.lastAi = null;
  }
  log(text) { this.hub.push('log', logEvent(this.cfg.id, this.cfg.name, text)); }

  // The ways the reader can try to reach the camera, in order. With Connection = Automatic, a camera that
  // won't give a picture over TCP is tried over UDP, and if the substream never works, the main stream is
  // used for live view too (iSpy imports often have a guessed substream address).
  ways() {
    const c = this.cfg, urls = [['substream', c.detectUrl]];
    if (c.recordUrl && c.recordUrl !== c.detectUrl) urls.push(['main stream', c.recordUrl]);
    const tr = c.transport === 'udp' ? ['udp'] : c.transport === 'tcp' ? ['tcp'] : ['tcp', 'udp'];
    const out = [];
    for (const [which, url] of urls) {
      if (!url) continue;
      if (/^rtsps?:/i.test(url)) for (const t of tr) out.push({ which, url, transport: t });
      else out.push({ which, url, transport: null });
    }
    return out;
  }
  // Still-picture address (one JPEG per visit)? Guessed from the address, or learned when ffmpeg
  // ended cleanly within seconds, which is what a picture address does (it sends one JPEG and stops).
  isSnapshot(url) { return looksLikeSnapshot(url) || this.snapUrls.has(url); }
  // RTSP transport for another ffmpeg (recorder, AI snapshot) on this camera: the setting, or what worked.
  transportFor() { const t = this.cfg.transport; return t === 'udp' || t === 'tcp' ? t : (this.okTransport || 'tcp'); }

  start() {
    if (this.closed) return;
    if (!this.cfg.active) { this.status = 'off'; return; }
    if (!this.cfg.detectUrl) { this.status = 'no address'; return; }
    const ways = this.ways(); this.way = ways[this.pick % ways.length];
    this.startedAt = Date.now(); this.lastFrame = 0; this.status = this.tries ? 'reconnecting' : 'connecting'; this.froze = false; this.noPicture = false; this.gotJpeg = false; this.tries++;
    let buf = Buffer.alloc(0);
    const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);
    const server = this.server = net.createServer(sock => {
      sock.on('data', d => { // ffmpeg sends a run of JPEG pictures for the live view
        buf = buf.length ? Buffer.concat([buf, d]) : d;
        for (;;) {
          const s = buf.indexOf(SOI); if (s < 0) { buf = Buffer.alloc(0); break; }
          const e = buf.indexOf(EOI, s + 2); if (e < 0) { buf = buf.subarray(s); break; }
          this.jpeg = Buffer.from(buf.subarray(s, e + 2)); buf = buf.subarray(e + 2); this.gotJpeg = true;
        }
      });
      sock.on('error', () => {});
    });
    server.listen(0, '127.0.0.1', () => {
      if (this.server !== server) return server.close();
      const fps = Math.max(0.2, Math.min(15, +this.cfg.fps || 5));
      const args = ['-hide_banner', '-loglevel', 'error', ...inputArgs(this.way.url, { transport: this.way.transport, user: this.cfg.user, pass: this.cfg.pass, live: true,
          snapshot: this.isSnapshot(this.way.url) ? Math.min(fps, 5) : 0 }), '-an',
        '-filter_complex', `[0:v]fps=${fps},split=2[a][b];[a]scale=${SW}:${SH},format=gray[g];[b]scale=640:360,setsar=1[j]`,
        '-map', '[g]', '-f', 'rawvideo', 'pipe:1',
        '-map', '[j]', '-c:v', 'mjpeg', '-q:v', '7', '-f', 'image2pipe', `tcp://127.0.0.1:${server.address().port}`];
      const p = this.proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let raw = Buffer.alloc(0), err = '';
      const size = SW * SH;
      p.stdout.on('data', d => {
        raw = raw.length ? Buffer.concat([raw, d]) : d;
        while (raw.length >= size) { const f = raw.subarray(0, size); raw = raw.subarray(size); this.onFrame(new Uint8Array(f)); }
      });
      p.stderr.on('data', d => { err = (err + d).slice(-2000); });
      p.on('error', e => {
        this.status = 'error';
        this.problem = { text: 'Could not start ffmpeg: ' + e.message + '. Check Settings → ffmpeg.', detail: '', at: Date.now() };
        this.log(this.problem.text);
      });
      p.on('exit', code => {
        if (this.proc !== p) return;
        this.proc = null; server.close(); if (this.server === server) this.server = null;
        if (this.closed || !this.cfg.active) return;
        const gotPicture = !!this.lastFrame, way = this.way;
        if (code === 0 && /^https?:/i.test(way.url) && !this.isSnapshot(way.url) && Date.now() - this.startedAt < 15000) {
          this.snapUrls.add(way.url); this.problem = null; this.status = 'connecting'; this.rec.stop();
          this.log('This address gives still pictures, not video. Switching to picture mode (a new picture several times a second).');
          setTimeout(() => { if (!this.proc && !this.closed) this.start(); }, 500);
          return;
        }
        const why = explainFfmpeg(err, { froze: this.froze, gotPicture, noPicture: this.noPicture, transport: way.transport, which: way.which });
        this.problem = { ...why, at: Date.now(), which: way.which, transport: way.transport, tries: this.tries };
        // Never got a picture this way: try the next way next time (Automatic only gives more than one).
        if (!gotPicture && this.snapUrls.has(way.url)) this.snapUrls.delete(way.url); // picture mode didn't help either
        // A new way gets a quick try; only after every way has failed do the waits grow.
        let wait = this.backoff;
        if (!gotPicture) { this.pick = (this.pick + 1) % Math.max(1, this.ways().length); if (this.pick !== 0) wait = 2000; }
        this.status = 'reconnecting';
        const via = way.transport ? ` (${way.which}, ${way.transport.toUpperCase()})` : ` (${way.which})`;
        this.log((gotPicture ? 'Lost the camera feed' : 'No picture') + via + ': ' + why.text + (why.detail ? ' [' + why.detail + ']' : '') + ` Retrying in ${wait / 1000}s.`);
        setTimeout(() => { if (!this.proc && !this.closed) this.start(); }, wait);
        if (wait === this.backoff) this.backoff = Math.min(30000, this.backoff * 2);
      });
    });
  }
  stop() {
    const p = this.proc; this.proc = null; if (p) p.kill('SIGKILL');
    if (this.server) { this.server.close(); this.server = null; }
  }
  watchdog() {
    if (this.closed) return;
    this.offlineCheck(Date.now());
    if (!this.proc) return;
    // Before the first picture, allow at least 30 s: RTSP setup plus waiting for the camera's first
    // key frame can take longer than the frozen-feed time (H.265 cameras with long key-frame gaps).
    const F = this.hub.config.conn.freezeSec * 1000, limit = this.lastFrame ? F : Math.max(F, FIRST_PICTURE_MS);
    const since = Date.now() - (this.lastFrame || this.startedAt);
    if (since > limit) { this.froze = !!this.lastFrame; this.noPicture = !this.lastFrame; this.proc.kill('SIGKILL'); }
  }
  // Settings → Connection alerts: tell you when a camera has been offline for a while, and when it's back.
  offlineCheck(now) {
    const C = this.hub.config.conn, watch = this.cfg.active && !!this.cfg.detectUrl;
    if (!watch) { this.downSince = now; this.offlineSent = false; return; }
    if (this.status === 'live') { this.downSince = null; return; }
    if (this.downSince == null) this.downSince = now;
    if (!this.offlineSent && now - this.downSince >= C.offlineAfter * 1000) {
      this.offlineSent = true;
      this.connAlert('Camera offline', `no picture for ${Math.round((now - this.downSince) / 1000)} s`);
    }
  }
  connAlert(event, reason) {
    const C = this.hub.config.conn, c = this.cfg;
    this.log(event + ': ' + reason);
    this.hub.push('alert', { cam: c.id, name: c.name, when: event === 'Camera offline' ? 'alert' : 'end', why: event.toLowerCase(), notify: true, actions: ['banner'] });
    for (const kind of ['email', 'push']) if (C[kind])
      this.hub.notifyOut(kind, { EVENT: event, CAMERA: c.name, REASON: reason }, event === 'Camera offline' ? 'alert' : 'end', null)
        .then(err => { if (err) this.log((kind === 'email' ? 'Email' : 'Phone push') + ' not sent: ' + err); });
  }

  onFrame(gray) {
    const now = Date.now(), c = this.cfg, M = c.motion;
    if (!this.lastFrame) {
      const w = this.way, first = this.ways()[0];
      this.log('Connected' + (w && (w.which !== first.which || w.transport !== first.transport) ? ` using the ${w.which}${w.transport ? ' over ' + w.transport.toUpperCase() : ''}` : ''));
      this.backoff = 2000; this.tries = 0; this.problem = null; this.noPicture = false;
      if (w?.transport) this.okTransport = w.transport;
      if (this.offlineSent) { this.offlineSent = false; if (this.hub.config.conn.back) this.connAlert('Camera back online', 'the picture is back'); }
    }
    this.lastFrame = now; this.status = 'live';
    this.frameTimes.push(now); while (this.frameTimes[0] < now - 5000) this.frameTimes.shift();
    this.fps = this.frameTimes.length > 1 ? (this.frameTimes.length - 1) / ((now - this.frameTimes[0]) / 1000) : 0;
    if (now - this.lastProc < M.processMs) return;
    this.lastProc = now;
    const r = detect(this.det, gray, M, this.maskInfo);
    this.level = r.level; this.diff = r.diff;
    this.mlog.keepSec = c.rec.buffer + c.rec.max + 120; this.mlog.add(now, r.level);
    this.calib = now - this.startedAt < c.rec.calib * 1000;
    this.inRange = !this.calib && M.detector !== 'none' && r.level >= M.min && r.level <= M.max;
    if (this.inRange) { this.lastMo = now; if (!this.motion) { this.motion = true; this.moStart = now; } }
    else if (this.motion && now - this.lastMo > M.hold * 1000 + M.processMs * 1.2) this.motion = false;
    this.alerts(now); this.recording(now);
  }

  alerts(now) {
    const A = this.cfg.alerts; if (!A.enabled || this.calib) return;
    if (A.mode === 'movement') {
      if (this.motion && now - this.moStart >= A.minDur * 1000 && now - this.lastAlert >= A.interval * 1000) {
        if (this.cfg.ai?.on && this.hub.ai?.ready()) { if (!this.aiBusy && now >= this.aiNext) this.aiLook(); }
        else { this.lastAlert = now; this.alertOn = true; this.fire('alert', 'motion level ' + Math.round(this.level)); }
      }
      if (this.alertOn && !this.motion) { this.alertOn = false; this.fire('end', 'no more motion'); }
    } else {
      const quiet = now - Math.max(this.lastMo, this.startedAt);
      if (quiet >= A.interval * 1000 && now - this.lastAlert >= A.interval * 1000) { this.lastAlert = now; this.fire('alert', `no movement for ${A.interval}s`); }
    }
  }
  // Add-ons: let the AI look before alerting. Nothing on the camera's list seen: no alert, look again in 2 s
  // while motion goes on. Only known people/vehicles: run the "someone known" actions (like opening a gate).
  aiLook() {
    this.aiBusy = true;
    this.hub.ai.check(this).then(d => {
      const t = Date.now();
      this.lastAi = { at: t, verdict: d.verdict, reason: d.reason, ms: d.result?.ms };
      if (d.verdict === 'nothing') {
        this.aiNext = t + 2000;
        if (t - this.aiQuietLog > 60000) { this.aiQuietLog = t; this.log('AI: ' + d.reason + ' (no alert)'); }
        return;
      }
      this.lastAlert = t;
      if (d.anyKnown && !d.unknown.length) this.fire('known', d.reason, d);
      if (d.verdict === 'alert') { this.alertOn = true; this.fire('alert', d.reason, d); }
    }).catch(e => {
      this.lastAlert = Date.now(); this.alertOn = true;
      this.fire('alert', `motion level ${Math.round(this.level)} (AI check failed: ${e.message})`);
    }).finally(() => { this.aiBusy = false; });
  }
  fire(when, why, ai) {
    const c = this.cfg, acts = c.alerts.actions.filter(a => a.when === when);
    if (when === 'alert' && c.rec.mode === 'alert') this.beginRec('alert');
    const label = (when === 'alert' ? 'Alert: ' : when === 'known' ? 'Known: ' : 'Alert ended: ') + why;
    if (when === 'known' && !acts.some(a => a.type === 'log')) this.log(label);
    this.hub.push('alert', { cam: c.id, name: c.name, when, why, notify: c.alerts.notify, actions: acts.map(a => a.type) });
    for (const a of acts) {
      if (a.type === 'log') this.log(label);
      if (a.type === 'email' || a.type === 'push') {
        const kind = a.type; // wording comes from Settings → Messaging
        this.hub.notifyOut(kind, { EVENT: when === 'alert' ? 'Alert' : when === 'known' ? 'Known arrival' : 'Alert ended', CAMERA: c.name, REASON: why }, when === 'known' ? 'end' : when, this.jpeg)
          .then(err => { if (err) this.log((kind === 'email' ? 'Email' : 'Phone push') + ' not sent: ' + err); });
      }
      if (a.type === 'webhook' && a.p) {
        fetch(a.p, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ camera: c.name, cameraId: c.id, event: when, reason: why, level: Math.round(this.level), time: new Date().toISOString(),
            ...(ai ? { known: ai.names, plates: ai.plates, unknown: ai.unknown } : {}) }),
          signal: AbortSignal.timeout(8000) }).catch(e => this.log('Web address call failed: ' + e.message));
      }
      // Gate openers and relays (Shelly, Tasmota, most smart relays) switch on a plain web address visit.
      if (a.type === 'relay' && a.p) {
        fetch(a.p, { signal: AbortSignal.timeout(8000) })
          .then(r => this.log(r.ok ? 'Switched: ' + a.p.replace(/\/\/[^@/]*@/, '//') : `Switch address answered ${r.status}`))
          .catch(e => this.log('Switch address failed: ' + e.message));
      }
    }
  }
  beginRec(why) { if (this.rec.begin(why, this.jpeg)) { this.recLastMo = Date.now(); this.log('Recording started (' + why + ')'); } }
  recording(now) {
    const R = this.cfg.rec, man = this.manualRec; // man: Record All in the Recordings panel (CAM-071)
    if (R.mode === 'none' && !man) { if (this.rec.active) this.rec.end(); return; }
    if (!this.rec.active && (man || (!this.calib && (R.mode === 'continuous' || (R.mode === 'motion' && this.motion))))) this.beginRec(man ? 'manual' : R.mode);
    const a = this.rec.active; if (!a) return;
    if (this.motion) this.recLastMo = now;
    const dur = (now - a.from) / 1000, nonstop = man || R.mode === 'continuous';
    if (dur >= R.max || (!nonstop && dur >= R.min && now - this.recLastMo >= R.inactivity * 1000)) this.rec.end();
  }
  // Record All: record this camera now, whatever its recording mode, until Stop Record (a new clip every Max seconds).
  recordNow() {
    if (!this.cfg.active || this.closed || !this.rec.url) return false;
    this.manualRec = true;
    if (!this.rec.proc) this.rec.start(); // cameras set to No recording keep no video pieces until now
    return true;
  }
  // Stop Record: end the clip being recorded now. Cameras set to Continuous start a new clip straight away.
  stopRecording() {
    const was = !!this.rec.active || this.manualRec;
    this.manualRec = false;
    if (this.rec.active) { this.rec.end(); this.log('Recording stopped (Stop Record)'); }
    if (!this.rec.wanted()) this.rec.stop();
    return was;
  }
  clipSaved(clip) { this.hub.addClip(clip); this.log(`Saved a ${Math.floor(clip.dur / 60)}:${String(clip.dur % 60).padStart(2, '0')} recording`); }

  // Apply new settings; restart only the parts that need it.
  apply(next) {
    const prev = this.cfg; this.cfg = next;
    const feed = ['active', 'detectUrl', 'recordUrl', 'fps', 'transport', 'user', 'pass'].some(k => prev[k] !== next[k]);
    const recChange = ['transport', 'user', 'pass'].some(k => prev[k] !== next[k]) || prev.recordUrl !== next.recordUrl || prev.active !== next.active || prev.rec.mode !== next.rec.mode || prev.rec.audio !== next.rec.audio;
    this.maskInfo = buildMask(next.motion.zones);
    if (prev.motion.detector !== next.motion.detector || prev.motion.suppress !== next.motion.suppress) this.det = {};
    if (!next.active) this.manualRec = false;
    if (feed) { this.stop(); this.reset(); this.pick = 0; this.tries = 0; this.problem = null; this.okTransport = null; this.backoff = 2000; this.start(); }
    if (recChange) this.rec.restart();
  }
  snapshot(withDiff) {
    return { id: this.cfg.id, status: this.status, fps: +this.fps.toFixed(1), level: Math.round(this.level), inRange: this.inRange,
      motion: this.motion, calib: this.calib && this.status === 'live',
      calibLeft: Math.max(0, Math.ceil(this.cfg.rec.calib - (Date.now() - (this.startedAt || 0)) / 1000)),
      rec: this.rec.recording(), ai: this.lastAi, tries: this.tries, problem: this.status === 'live' ? null : this.problem,
      via: this.status === 'live' && this.way ? { which: this.way.which, transport: this.way.transport } : null, diff: withDiff && this.diff ? packDiff(this.diff, this.maskInfo.mask) : undefined };
  }
  close() { this.closed = true; clearInterval(this.timer); this.stop(); this.rec.close(); }
}
