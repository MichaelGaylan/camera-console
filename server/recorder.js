// Recording without re-encoding: ffmpeg copies the camera's own video into 5-second
// pieces on disk. When a clip is needed, the pieces from the buffer through the end are
// joined into one MP4. This keeps CPU use very low and gives a real pre-record buffer.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA } from './store.js';
import { mediaRoot } from './storage.js';
import { videoCodec } from './playable.js';
import { motionFile } from './motionlog.js';

const SEG = 5; // seconds per piece

// Put the camera's user name and password into the address, unless the address already has them.
export function withLogin(url, user, pass) {
  if (!user || !/^(rtsps?|https?|rtmp):\/\//i.test(url)) return url;
  const m = /^([a-z]+:\/\/)([^/?#]*)(.*)$/i.exec(url);
  if (!m || m[2].includes('@')) return url;
  return m[1] + encodeURIComponent(user) + (pass ? ':' + encodeURIComponent(pass) : '') + '@' + m[2] + m[3];
}

// ffmpeg input options for a camera address. opt.transport: 'tcp' or 'udp' for RTSP.
// opt.live: for the live/motion reader only (stamp frames with the PC clock, so cameras with
// broken timestamps can't stall the picture; drop damaged frames instead of stopping).
// Web addresses that give one still picture per visit (iSpy calls these "JPEG" sources), not a video stream.
export function looksLikeSnapshot(url) {
  if (!/^https?:/i.test(url) || /mjpe?g|video\.cgi|videostream|\/stream(?!ing)|\.m3u8|faststream/i.test(url)) return false;
  return /\.(jpe?g|png)(\?|$)|snapshot|snap\.cgi|image\.cgi|still|\/picture\b|\/jpg\/image|getimage|cgi-bin\/jpg/i.test(url);
}

export function inputArgs(url, opt = {}) {
  url = withLogin(url, opt.user, opt.pass);
  // Picture address: ask the camera for a new picture opt.snapshot times a second.
  if (opt.snapshot) return ['-re', '-f', 'image2', '-loop', '1', '-framerate', String(opt.snapshot), '-i', url];
  const live = opt.live ? ['-fflags', '+genpts+discardcorrupt', '-use_wallclock_as_timestamps', '1'] : [];
  if (/^rtsps?:/i.test(url)) return [...live, '-rtsp_transport', opt.transport === 'udp' ? 'udp' : 'tcp', '-timeout', '10000000', '-i', url];
  if (/^(https?|rtmp):/i.test(url)) return [...live, '-i', url];
  return ['-re', '-stream_loop', '-1', '-i', url]; // a video file: loop it (demo / testing)
}

const stamp = d => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const parseStamp = f => { const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.ts$/.exec(f); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null; };

export class Recorder {
  constructor(cam) {
    this.cam = cam; this.proc = null; this.active = null; this.pending = []; this.fails = 0;
    this.segDir = path.join(DATA, 'segments', cam.cfg.id);
    fs.mkdirSync(this.segDir, { recursive: true });
    this.timer = setInterval(() => { this.watchdog(); this.cleanup(); }, 5000);
  }
  // Clips go to the recordings folder from Settings → Storage (read each time, so a change applies to the next clip).
  get clipDir() { const d = path.join(mediaRoot(), this.cam.cfg.id); try { fs.mkdirSync(d, { recursive: true }); } catch {} return d; }
  get url() { const c = this.cam.cfg; return c.recordUrl || c.detectUrl; }
  wanted() { const c = this.cam.cfg; return c.active && (c.rec.mode !== 'none' || !!this.cam.manualRec) && !!this.url; }

  start() {
    if (this.proc || !this.wanted() || this.cam.closed) return;
    const c = this.cam.cfg;
    if (this.cam.isSnapshot(this.url)) { // a still-picture address can't be recorded as video
      if (!this.warnedSnap) { this.warnedSnap = true; this.cam.log('Recording is off for this camera: its address gives still pictures, not video. Add a video (RTSP) address as the main stream to record.'); }
      return;
    }
    const args = ['-hide_banner', '-loglevel', 'error', '-fflags', '+genpts', ...inputArgs(this.url, { transport: this.cam.transportFor(this.url), user: c.user, pass: c.pass }),
      '-map', '0:v:0', ...(c.rec.audio ? ['-map', '0:a:0?', '-c:a', 'aac'] : ['-an']), '-c:v', 'copy',
      '-f', 'segment', '-segment_time', String(SEG), '-segment_format', 'mpegts', '-reset_timestamps', '1', '-strftime', '1',
      path.join(this.segDir, '%Y%m%d-%H%M%S.ts')];
    this.startedAt = Date.now(); this.lastSeg = Date.now();
    const p = this.proc = spawn(this.cam.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-400); });
    p.on('error', e => this.cam.log('Recorder could not start ffmpeg: ' + e.message));
    p.on('exit', code => {
      if (this.proc !== p) return; this.proc = null;
      if (this.cam.closed || !this.wanted()) return;
      // Log only the first failure in a row, then retry more and more slowly (up to once a minute).
      if (code && this.fails === 0) this.cam.log('Recorder lost the camera (' + (err.trim().split('\n').pop() || 'code ' + code) + '), will keep retrying');
      this.fails = (this.fails || 0) + 1;
      this.waiting = true;
      setTimeout(() => { this.waiting = false; this.start(); }, Math.min(60000, 3000 * 2 ** (this.fails - 1)));
    });
  }
  stop() { const p = this.proc; this.proc = null; if (p) p.kill('SIGKILL'); }
  restart() { this.stop(); if (this.active) this.end(); setTimeout(() => this.start(), 500); }

  segments() {
    try { return fs.readdirSync(this.segDir).map(f => ({ f, t: parseStamp(f) })).filter(s => s.t).sort((a, b) => a.t - b.t); } catch { return []; }
  }
  // Restart the recorder if no new piece has appeared for a while (frozen camera).
  watchdog() {
    if (!this.proc) { if (this.wanted() && !this.waiting) this.start(); return; }
    const segs = this.segments(), last = segs[segs.length - 1];
    if (last && last.t > this.lastSeg) { this.lastSeg = last.t; if (this.fails) { this.fails = 0; this.cam.log('Recorder reconnected'); } }
    if (Date.now() - Math.max(this.lastSeg, this.startedAt) > SEG * 1000 * 5) {
      this.cam.log('Recorder feed froze, reconnecting'); this.stop(); this.start();
    }
  }
  // Delete pieces older than the buffer unless a clip still needs them.
  cleanup() {
    const keep = Math.min(Date.now() - (this.cam.cfg.rec.buffer + 30) * 1000,
      ...(this.active ? [this.active.from - SEG * 1000] : []), ...this.pending.map(p => p.from - SEG * 1000));
    for (const s of this.segments()) if (s.t < keep) fs.rm(path.join(this.segDir, s.f), { force: true }, () => {});
  }

  recording() { return this.active ? { since: this.active.from, why: this.active.why } : null; }
  begin(why, jpeg) {
    if (this.active || !this.proc) return false;
    const now = Date.now(), name = stamp(new Date(now));
    const dir = this.clipDir;
    this.active = { trig: now, from: now - this.cam.cfg.rec.buffer * 1000, why, name, dir };
    if (jpeg) fs.writeFile(path.join(dir, name + '.jpg'), jpeg, () => {});
    return true;
  }
  end() {
    const ev = this.active; if (!ev) return; this.active = null;
    ev.end = Date.now(); this.pending.push(ev);
    setTimeout(() => this.finalize(ev), (SEG + 3) * 1000); // let the last piece finish writing
  }
  finalize(ev) {
    const done = () => { this.pending = this.pending.filter(p => p !== ev); };
    const segs = this.segments().filter(s => s.t >= ev.from - SEG * 1000 && s.t <= ev.end);
    if (!segs.length) { done(); this.cam.log('Recording failed: no video pieces were found'); return; }
    const list = path.join(this.segDir, ev.name + '.txt');
    fs.writeFileSync(list, segs.map(s => `file '${path.join(this.segDir, s.f).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const out = path.join(ev.dir, ev.name + '.mp4');
    // H.265 video is labelled 'hvc1' so Safari (iPhone) and Edge will play it; still a straight copy.
    videoCodec(this.cam.ffmpegPath, path.join(this.segDir, segs[0].f)).then(codec => this.join(ev, segs, list, out, codec === 'hevc' ? ['-tag:v', 'hvc1'] : [], done));
  }
  join(ev, segs, list, out, tag, done) {
    const p = spawn(this.cam.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
      '-c', 'copy', ...tag, '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', out], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-400); });
    p.on('exit', code => {
      fs.rm(list, { force: true }, () => {}); done();
      if (code) { this.cam.log('Could not save recording: ' + err.trim().split('\n').pop()); return; }
      const start = segs[0].t;
      const probe = spawn(this.cam.ffmpegPath.replace(/ffmpeg(\.exe)?$/i, m => m.replace(/ffmpeg/i, 'ffprobe')),
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { stdio: ['ignore', 'pipe', 'ignore'] });
      let txt = ''; probe.stdout.on('data', d => { txt += d; });
      probe.on('error', () => {});
      probe.on('close', () => {
      const dur = Math.round(parseFloat(txt)) || Math.round((ev.end - start) / 1000);
      // Motion level for each second of the clip, for the graph along the playback window's play line (CAM-110).
      let motion = null;
      if (this.cam.mlog) try { fs.writeFileSync(path.join(ev.dir, ev.name + '.json'), motionFile(this.cam.mlog.range(start, dur))); motion = `${this.cam.cfg.id}/${ev.name}.json`; } catch {}
      this.cam.clipSaved({ id: this.cam.cfg.id + '-' + ev.name, cam: this.cam.cfg.id, name: this.cam.cfg.name, start, dur,
        pre: Math.round((ev.trig - start) / 1000), why: ev.why,
        file: `${this.cam.cfg.id}/${ev.name}.mp4`, thumb: fs.existsSync(path.join(ev.dir, ev.name + '.jpg')) ? `${this.cam.cfg.id}/${ev.name}.jpg` : null, motion });
      });
    });
  }
  close() { clearInterval(this.timer); this.stop(); }
}
