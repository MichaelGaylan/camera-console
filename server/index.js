// Camera Console server: web page + API for your cameras.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { phoneUrls as lanUrls } from './addresses.js';
import { fileURLToPath } from 'node:url';
import { config, logEvent, saveConfig, clips, saveClips, recentEvents, cameraDefaults, setPassword, checkPassword, cleanPassword, trimEvents, EVENTS_FILE, DATA, ffmpegPath } from './store.js';
import { publicCatalog, addressesFor, findWorking, isLocalHost, parseIspy } from './catalog.js';
import * as onvif from './onvif.js';
import { Camera } from './camera.js';
import { cleanZone } from './motion.js';
import * as brand from './brand.js';
import { Notifier, publicNotify, cleanNotify } from './notify.js';
import { AddOns, cleanCamAi, FACE_DIR } from './addons.js';
import { cleanGlobal, compose, isTrusted, clientIp, MESSAGE_TAGS } from './settings.js';
import { DEFAULT_MEDIA, clipPath, removeClipFiles, startStorageJobs, archiveKept, mediaRoot } from './storage.js';
import { playableCopy, videoCodec } from './playable.js';
import { queryClips, keepClips, removeClips, expiredClips, cleanIds } from './clips.js';
import { Updater, cleanUpdates } from './updates.js';
import { cleanLayout } from './layout.js';
import { buildExport, readExport, planImport } from './transfer.js';
import { cleanSchedule, due, current, withAction, ACTION_WORDS } from './schedule.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
// The web port: the Windows service sets PORT (chosen by the installer); otherwise the saved setting.
const port = Number(process.env.PORT || config.port);
const phoneUrls = () => lanUrls(port);
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));

// ---- Live updates to open pages (Server-Sent Events) ----
const listeners = new Set();
const hub = {
  config,
  notifier: new Notifier(() => config.notify),
  push(type, data) { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const l of listeners) l.res.write(msg); },
  addClip(c) { clips.unshift(c); saveClips(); hub.push('clip', c); },
  // Send an email or push using the wording in Settings → Messaging. Returns null when sent, or why not.
  notifyOut(kind, vars, when, jpeg) {
    const m = compose(config.messages, { ...vars, at: Date.now() }, serverName())[kind];
    return hub.notifier.send(kind, { ...m, when, jpeg, server: serverName() });
  },
};
hub.ai = new AddOns(text => hub.push('log', logEvent('', 'AI', text)));
const consoleLog = text => hub.push('log', logEvent('', 'Console', text));
const serverName = () => config.general.name || brand.APP_NAME;
const cams = new Map();
for (const c of config.cams) cams.set(c.id, new Camera(c, hub));

// ---- Updates (Settings → Updates, About, and the Update available button) ----
const updater = new Updater({
  dataDir: DATA, serviceDir: path.join(ROOT, '..', 'service'), feed: config.updates.feed,
  getSettings: () => ({ check: config.updates.check, auto: config.updates.auto, hour: config.updates.hour }),
  busy: () => [...cams.values()].some(c => c.rec.active),
  log: text => hub.push('log', logEvent('', 'Update', text)),
  push: (type, data) => hub.push(type, data),
});

// ---- Sign in ----
// Sign-ins survive a restart (kept in data/sessions.json), so phones don't have to sign in again.
const SESS_FILE = path.join(DATA, 'sessions.json');
const sessions = new Map(Object.entries((() => { try { return JSON.parse(fs.readFileSync(SESS_FILE, 'utf8')); } catch { return {}; } })()));
const saveSessions = () => { for (const [t, e] of sessions) if (e < Date.now()) sessions.delete(t); fs.writeFile(SESS_FILE, JSON.stringify(Object.fromEntries(sessions)), () => {}); };
const SESSION_MS = 30 * 24 * 3600 * 1000;
const token = req => (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('cc_session='))?.slice(11);
// A device on the trusted list (Settings → IP access) counts as signed in.
const signedIn = req => { const t = token(req), e = t && sessions.get(t); return (!!e && e > Date.now()) || isTrusted(req, config.access.trusted); };
function startSession(res) {
  const t = crypto.randomBytes(32).toString('hex'); sessions.set(t, Date.now() + SESSION_MS); saveSessions();
  res.setHeader('Set-Cookie', `cc_session=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
}
app.get('/api/session', (req, res) => {
  const ok = signedIn(req);
  res.json({ signedIn: ok, needsSetup: !config.password, brand, phoneUrls: phoneUrls(), ...(ok ? { name: config.general.name, colors: config.colors, trusted: isTrusted(req, config.access.trusted) } : {}) });
});
app.post('/api/setup', (req, res) => {
  if (config.password) return res.status(403).json({ error: 'A password is already set.' });
  const pw = cleanPassword(req.body.password); if (pw.length < 6) return res.status(400).json({ error: 'Use at least 6 characters.' });
  setPassword(pw); startSession(res); consoleLog(`Console password chosen (from ${clientIp(req)}).`); res.json({ ok: true });
});
let lastFail = 0;
app.post('/api/login', async (req, res) => {
  if (Date.now() - lastFail < 1500) await new Promise(r => setTimeout(r, 1500)); // slow down guessing
  if (!config.password) return res.status(409).json({ error: 'No password is set yet. Reload the page to choose one.', needsSetup: true });
  if (!checkPassword(req.body.password)) {
    lastFail = Date.now();
    // In the Log, so a password that "stopped working" can be traced (never the password itself).
    consoleLog(`Sign-in refused: wrong password (from ${clientIp(req)}).`);
    return res.status(401).json({ error: 'Wrong password.' });
  }
  startSession(res); res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { sessions.delete(token(req)); saveSessions(); res.setHeader('Set-Cookie', 'cc_session=; Path=/; Max-Age=0'); res.json({ ok: true }); });
app.use(['/api', '/media'], (req, res, next) => signedIn(req) ? next() : res.status(401).json({ error: 'Please sign in.' }));

// ---- Cameras ----
const view = c => ({ ...cams.get(c.id)?.cfg ?? c });
const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
function clean(body, prev) {
  const b = body || {}, m = b.motion || {}, a = b.alerts || {}, r = b.rec || {}, pm = prev.motion, pa = prev.alerts, pr = prev.rec;
  const zones = Array.isArray(m.zones) ? m.zones.slice(0, 20).map(cleanZone) : pm.zones;
  const types = ['banner', 'chime', 'flash', 'log', 'email', 'push', 'webhook', 'relay'];
  const actions = Array.isArray(a.actions) ? a.actions.slice(0, 20).filter(x => types.includes(x.type) && (!['webhook', 'relay'].includes(x.type) || /^https?:\/\/\S+$/i.test(x.p || '')))
    .map(x => ({ when: ['end', 'known'].includes(x.when) ? x.when : 'alert', type: x.type, ...(x.p ? { p: String(x.p).slice(0, 500) } : {}) })) : pa.actions;
  return {
    id: prev.id, name: String(b.name ?? prev.name).slice(0, 60) || 'Camera', active: b.active ?? prev.active,
    detectUrl: String(b.detectUrl ?? prev.detectUrl).trim(), recordUrl: String(b.recordUrl ?? prev.recordUrl).trim(), fps: num(b.fps, 0.2, 15, prev.fps),
    transport: ['auto', 'tcp', 'udp'].includes(b.transport) ? b.transport : (prev.transport || 'auto'),
    user: String(b.user ?? prev.user ?? '').trim().slice(0, 100), pass: String(b.pass ?? prev.pass ?? '').slice(0, 200),
    motion: { detector: ['two', 'bg', 'none'].includes(m.detector) ? m.detector : pm.detector, min: num(m.min, 0, 100, pm.min), max: num(m.max, 0, 100, pm.max),
      gain: num(m.gain, 1, 100, pm.gain), processMs: num(m.processMs, 100, 5000, pm.processMs), suppress: m.suppress ?? pm.suppress,
      display: ['none', 'highlight', 'grid'].includes(m.display) ? m.display : pm.display, hold: num(m.hold, 0, 60, pm.hold), zones },
    alerts: { enabled: a.enabled ?? pa.enabled, notify: a.notify ?? pa.notify, mode: a.mode === 'nomotion' ? 'nomotion' : (a.mode ? 'movement' : pa.mode),
      interval: num(a.interval, 0, 86400, pa.interval), minDur: num(a.minDur, 0, 60, pa.minDur), actions },
    rec: { mode: ['none', 'motion', 'alert', 'continuous'].includes(r.mode) ? r.mode : pr.mode, buffer: num(r.buffer, 0, 120, pr.buffer),
      inactivity: num(r.inactivity, 0, 600, pr.inactivity), min: num(r.min, 0, 3600, pr.min), max: num(r.max, 10, 7200, pr.max),
      calib: num(r.calib, 0, 300, pr.calib), audio: r.audio ?? pr.audio },
    ai: cleanCamAi(b.ai, prev.ai),
    schedule: cleanSchedule(b.schedule, prev.schedule),
  };
}
function persist() { config.cams = [...cams.values()].map(c => c.cfg); saveConfig(); }
app.get('/api/cams', (req, res) => res.json([...cams.values()].map(c => c.cfg)));
app.post('/api/cams', (req, res) => {
  const cfg = clean(req.body, cameraDefaults(req.body?.name || 'New camera'));
  cams.set(cfg.id, new Camera(cfg, hub)); persist(); res.json(cfg);
});
app.put('/api/cams/:id', (req, res) => {
  const cam = cams.get(req.params.id); if (!cam) return res.status(404).json({ error: 'No such camera.' });
  cam.apply(clean(req.body, cam.cfg)); persist(); res.json(cam.cfg);
});
app.delete('/api/cams/:id', (req, res) => {
  const cam = cams.get(req.params.id); if (!cam) return res.status(404).end();
  cam.close(); cams.delete(req.params.id); delete config.layout.tiles[req.params.id]; persist(); res.json({ ok: true });
});
app.post('/api/cams/:id/copy', (req, res) => {
  const src = cams.get(req.params.id)?.cfg; if (!src) return res.status(404).end();
  const p = req.body.parts || {}, copy = o => JSON.parse(JSON.stringify(o));
  for (const id of req.body.to || []) {
    const cam = cams.get(id); if (!cam || id === src.id) continue;
    const next = copy(cam.cfg);
    if (p.motion) next.motion = { ...copy(src.motion), zones: next.motion.zones };
    if (p.zones) next.motion.zones = copy(src.motion.zones);
    if (p.alerts) { next.alerts = copy(src.alerts); next.ai = copy(src.ai); }
    if (p.rec) next.rec = copy(src.rec);
    if (p.schedule) next.schedule = copy(src.schedule);
    cam.apply(next);
  }
  persist(); res.json({ ok: true });
});
// The Recordings panel's buttons, like iSpy's (CAM-071). All On / All Off: every camera on or off.
// Record on Detect / Record on Alert / Record Off: every camera's recording mode. Alerts On / Off.
const allCfgs = () => [...cams.values()].map(c => c.cfg);
app.post('/api/cams/all', (req, res) => {
  const b = req.body || {}, mode = ['none', 'motion', 'alert', 'continuous'].includes(b.recMode) ? b.recMode : null;
  const alerts = typeof b.alerts === 'boolean' ? b.alerts : null, active = mode || alerts !== null ? null : b.active !== false;
  for (const cam of cams.values()) {
    const c = cam.cfg;
    if (active !== null && c.active !== active) cam.apply({ ...c, active });
    if (mode && c.rec.mode !== mode) cam.apply({ ...c, rec: { ...c.rec, mode } });
    if (alerts !== null && c.alerts.enabled !== alerts) cam.apply({ ...c, alerts: { ...c.alerts, enabled: alerts } });
  }
  if (mode) consoleLog(`Every camera set to ${{ none: 'no recording', motion: 'record on motion', alert: 'record on alert', continuous: 'record continuously' }[mode]} (from ${clientIp(req)}).`);
  if (alerts !== null) consoleLog(`Alerts turned ${alerts ? 'on' : 'off'} for every camera (from ${clientIp(req)}).`);
  persist(); res.json(allCfgs());
});
// Record All / Stop Record: start recording every camera that's on now, or end every recording now.
app.post('/api/cams/record', (req, res) => {
  const on = req.body?.on !== false; let n = 0;
  for (const cam of cams.values()) if (on ? cam.recordNow() : cam.stopRecording()) n++;
  consoleLog(on ? `Record All: recording ${n} camera${n === 1 ? '' : 's'} until Stop Record (from ${clientIp(req)}).` : `Stop Record: stopped ${n} recording${n === 1 ? '' : 's'} (from ${clientIp(req)}).`);
  res.json({ count: n });
});
// Snapshot All: save the current picture of every camera to <recordings folder>\snapshots\<day>.
app.post('/api/cams/snapshots', (req, res) => {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hms = `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const dir = path.join(mediaRoot(), 'snapshots', day);
  const live = [...cams.values()].filter(cam => cam.jpeg && cam.status === 'live');
  let n = 0;
  if (!live.length) return res.json({ count: 0, folder: dir });
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const cam of live) {
      const name = (cam.cfg.name.replace(/[^\w -]+/g, '').trim() || cam.cfg.id) + ' ' + hms + '.jpg';
      fs.writeFileSync(path.join(dir, name), cam.jpeg); n++;
    }
  } catch (e) { return res.status(500).json({ error: 'Could not save snapshots: ' + e.message }); }
  consoleLog(`Snapshot All: saved ${n} picture${n === 1 ? '' : 's'} to ${dir}`);
  res.json({ count: n, folder: dir });
});

// ---- Schedules (CAM-025): each camera's own times, checked every 15 seconds ----
function runActs(cam, acts, why) {
  let changed = 0;
  for (const act of acts) {
    const next = withAction(cam.cfg, act); if (!next) continue;
    cam.apply(next); changed++; cam.log(`${why}: ${ACTION_WORDS[act]}`);
  }
  return changed;
}
let schedAt = Date.now();
setInterval(() => {
  // After the computer sleeps, catch up on at most the last 10 minutes; Apply Schedule does the rest.
  const now = Date.now(), from = Math.max(schedAt, now - 600000); schedAt = now;
  let changed = 0;
  for (const cam of cams.values()) if (cam.cfg.schedule?.on) changed += runActs(cam, due(cam.cfg.schedule.items, from, now).map(x => x.act), 'Schedule');
  if (changed) { persist(); hub.push('cams', allCfgs()); }
}, 15000);
// Apply Schedule: put every camera that uses a schedule how its schedule says it should be right now.
app.post('/api/schedule/apply', (req, res) => {
  let changed = 0, used = 0;
  for (const cam of cams.values()) if (cam.cfg.schedule?.on) { used++; changed += runActs(cam, current(cam.cfg.schedule.items, Date.now()), 'Apply Schedule'); }
  if (changed) persist();
  consoleLog(`Apply Schedule: ${used} camera${used === 1 ? ' uses' : 's use'} a schedule, ${changed} setting${changed === 1 ? '' : 's'} changed (from ${clientIp(req)}).`);
  hub.push('cams', allCfgs()); res.json({ used, changed, cams: allCfgs() });
});
// ---- Camera wall layout: Save layout and Lock layout (CAM-103-105) ----
app.get('/api/layout', (req, res) => res.json(config.layout));
app.put('/api/layout', (req, res) => {
  const was = config.layout.locked;
  config.layout = cleanLayout(req.body, [...cams.keys()]); saveConfig();
  if (was !== config.layout.locked) consoleLog(`Screen layout ${config.layout.locked ? 'locked' : 'unlocked'} (from ${clientIp(req)}).`);
  hub.push('layout', config.layout); res.json(config.layout);
});

// ---- Export / import the camera list (CAM-106-108) ----
app.post('/api/export/cameras', (req, res) => {
  const withPw = req.body?.passwords === true;
  let file;
  try { file = buildExport([...cams.values()].map(c => c.cfg), config.layout, { passwords: withPw, filePassword: req.body?.filePassword, app: brand.APP_NAME, version: brand.VERSION, name: config.general.name }); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  consoleLog(`Camera list exported (${file.cameras.length} cameras, ${file.passwords === 'locked' ? 'with camera passwords locked by a file password' : 'without camera passwords'}) from ${clientIp(req)}.`);
  const d = new Date(), p = n => String(n).padStart(2, '0');
  res.set({ 'Content-Disposition': `attachment; filename="camera-list-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json"`, 'Cache-Control': 'no-store' }).json(file);
});
// The file is sent as text so a big camera list isn't stopped by the 200 KB limit for other requests.
app.post('/api/import/cameras', express.text({ limit: '5mb', type: 'text/plain' }), (req, res) => {
  let body; try { body = JSON.parse(req.body); } catch { return res.status(400).json({ error: 'That file could not be read.' }); }
  let got; try { got = readExport(body.file, String(body.filePassword || '')); } catch (e) { return res.status(400).json({ error: e.message }); }
  const pick = Array.isArray(body.pick) ? new Set(body.pick.map(String)) : null;
  const incoming = got.cameras.filter(c => !pick || pick.has(String(c.id)));
  if (!incoming.length) return res.status(400).json({ error: 'Check at least one camera.' });
  const plan = planImport(incoming, [...cams.values()].map(c => c.cfg), { replace: body.replace !== false, newId: () => cameraDefaults().id });
  const idMap = {}; let added = 0, replaced = 0;
  for (const p of plan) {
    idMap[p.incoming.id] = p.id;
    if (p.target) { const cam = cams.get(p.id); cam.apply(clean(p.incoming, cam.cfg)); replaced++; }
    else { const cfg = clean(p.incoming, { ...cameraDefaults(p.incoming.name || 'Camera'), id: p.id }); cams.set(cfg.id, new Camera(cfg, hub)); added++; }
  }
  if (body.useLayout !== false && got.layout) {
    const tiles = { ...config.layout.tiles };
    for (const [from, t] of Object.entries(got.layout.tiles || {})) if (idMap[from]) tiles[idMap[from]] = t;
    config.layout = cleanLayout({ tiles, locked: got.layout.locked === true }, [...cams.keys()]);
  }
  persist(); hub.push('layout', config.layout);
  consoleLog(`Camera list imported: ${added} added, ${replaced} updated, ${got.passwords === 'unlocked' ? 'camera passwords included' : 'no camera passwords'} (from ${clientIp(req)}).`);
  res.json({ added, replaced, passwords: got.passwords, cams: [...cams.values()].map(c => c.cfg), layout: config.layout });
});

app.get('/api/cams/:id/snapshot.jpg', (req, res) => {
  const j = cams.get(req.params.id)?.jpeg; if (!j) return res.status(404).end();
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }).end(j);
});

// ---- Camera models: brand + model -> addresses, find a working address, ONVIF search, iSpy import ----
app.get('/api/models', (req, res) => res.json(publicCatalog()));
const modelQuery = b => ({ brand: String(b.brand || ''), model: b.model ?? '', ip: String(b.ip || '').trim().slice(0, 100), user: String(b.user || '').slice(0, 100),
  pass: String(b.pass || '').slice(0, 200), ch: num(b.ch, 1, 64, 1), port: num(b.port, 0, 65535, 0) });
app.post('/api/models/addresses', (req, res) => res.json(addressesFor(modelQuery(req.body))));
let finding = false; // one search at a time: each one starts several ffmpeg runs
app.post('/api/models/find', async (req, res) => {
  const q = modelQuery(req.body);
  if (!isLocalHost(q.ip)) return res.status(400).json({ error: 'Enter a home-network address, like 192.168.1.50.' });
  if (finding) return res.status(429).json({ error: 'Already trying addresses. Wait for that to finish.' });
  finding = true;
  try { res.json(await findWorking(ffmpegPath(config.ffmpeg), q)); } catch (e) { res.status(500).json({ error: e.message }); } finally { finding = false; }
});
app.get('/api/onvif/discover', async (req, res) => res.json(await onvif.discover(3000)));
app.post('/api/onvif/streams', async (req, res) => {
  let u; try { u = new URL(String(req.body.xaddr || '')); } catch { return res.status(400).json({ error: 'Bad camera address.' }); }
  if (!/^https?:$/.test(u.protocol) || !isLocalHost(u.hostname)) return res.status(400).json({ error: 'Only cameras on your home network can be asked.' });
  const user = String(req.body.user || ''), pass = String(req.body.pass || '');
  try {
    const r = await onvif.streams(u.href, user, pass);
    r.profiles = r.profiles.map(p => ({ ...p, uri: onvif.withAuth(p.uri, user, pass) }));
    res.json(r);
  } catch (e) { res.status(502).json({ error: e.name === 'TimeoutError' ? 'The camera did not answer.' : e.message }); }
});
app.post('/api/import/ispy', express.text({ limit: '5mb', type: 'text/plain' }), (req, res) => {
  if (typeof req.body !== 'string' || !/<camera\b/i.test(req.body)) return res.status(400).json({ error: "That doesn't look like iSpy's camera list (objects.xml)." });
  res.json({ cameras: parseIspy(req.body).slice(0, 200) });
});

// ---- Status stream: camera states every half second, plus alerts, log lines and new clips ----
app.get('/api/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const l = { res, focus: String(req.query.cam || '') };
  listeners.add(l);
  const tick = () => res.write(`event: state\ndata: ${JSON.stringify([...cams.values()].map(c => c.snapshot(c.cfg.id === l.focus)))}\n\n`);
  tick(); const t = setInterval(tick, 500);
  req.on('close', () => { clearInterval(t); listeners.delete(l); });
});

// ---- Add-ons: AI, people and plates (Settings → AI and people) ----
const ai = hub.ai;
const aiView = () => ({ ...ai.status(), ...ai.publicPeople() });
const aiErr = fn => async (req, res) => { try { await fn(req, res); if (!res.headersSent) res.json(aiView()); } catch (e) { res.status(400).json({ error: e.message }); } };
app.get('/api/ai', (req, res) => res.json(aiView()));
app.put('/api/ai/settings', aiErr(req => { ai.saveSettings(req.body || {}); if (ai.settings.enabled && ai.status().missing.length) ai.downloadMissing(); }));
app.post('/api/ai/download', aiErr(() => { ai.downloadMissing(); }));
app.put('/api/ai/groups', aiErr(req => ai.saveGroups(req.body.groups)));
app.post('/api/ai/people', aiErr(req => ai.savePerson(req.body || {})));
app.put('/api/ai/people/:id', aiErr(req => ai.savePerson(req.body || {}, req.params.id)));
app.delete('/api/ai/people/:id', aiErr(req => ai.deletePerson(req.params.id)));
// A face photo for a person: the picture is sent as a JPEG; the largest face in it is kept.
app.post('/api/ai/people/:id/photo', express.raw({ type: 'image/jpeg', limit: '8mb' }), aiErr(async req => {
  if (!ai.settings.faces) throw new Error('Turn on face recognition first (Setup tab).');
  if (!Buffer.isBuffer(req.body) || req.body.length < 100) throw new Error('That picture could not be read.');
  const face = await ai.call('enroll', { jpeg: req.body }, 20000);
  if (!face) throw new Error('No clear face found in that picture. Use a sharp photo looking at the camera.');
  ai.addFace(req.params.id, face);
}));
app.delete('/api/ai/people/:id/faces/:fid', aiErr(req => ai.removeFace(req.params.id, req.params.fid)));
app.post('/api/ai/seen/:id/claim', aiErr(req => ai.claimSeen(req.params.id, String(req.body.person || ''))));
app.delete('/api/ai/seen/:id', aiErr(req => ai.forgetSeen(req.params.id)));
app.post('/api/ai/delete-face-data', aiErr(() => ai.deleteFaceData()));
app.get('/api/ai/pic/:id.jpg', (req, res) => {
  if (!/^[a-f0-9]{12}$/.test(req.params.id)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400').sendFile(path.join(FACE_DIR, req.params.id + '.jpg'), err => { if (err && !res.headersSent) res.status(404).end(); });
});
// "Test now" on a camera's AI tab: look at the current picture and say what the AI would do.
app.post('/api/cams/:id/ai-test', async (req, res) => {
  const cam = cams.get(req.params.id); if (!cam) return res.status(404).json({ error: 'No such camera.' });
  if (!ai.ready()) return res.status(400).json({ error: 'Turn on AI and let the models download first (AI and people → Setup).' });
  try { const d = await ai.check(cam); res.json({ verdict: d.verdict, reason: d.reason, ms: d.result.ms, objects: d.result.objects.map(o => ({ label: o.label, score: +o.score.toFixed(2), box: o.box })) }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// ---- Recordings and events ----
app.get('/api/clips', (req, res) => res.json(queryClips(clips, req.query)));
app.delete('/api/clips/:id', (req, res) => {
  const [c] = removeClips(clips, [req.params.id]); if (!c) return res.status(404).end();
  saveClips(); removeClipFiles(c); res.json({ ok: true });
});
// Delete several clips at once (the Delete button in the clips panel).
app.post('/api/clips/delete', (req, res) => {
  const gone = removeClips(clips, cleanIds(req.body.ids)); if (gone.length) saveClips();
  gone.forEach(removeClipFiles); res.json({ ok: true, deleted: gone.length });
});
// Keep clips (skip the automatic cleanup), or stop keeping them.
app.post('/api/clips/keep', (req, res) => {
  const n = keepClips(clips, cleanIds(req.body.ids), req.body.keep !== false); if (n) { saveClips(); archiveKept().catch(() => {}); } res.json({ ok: true, changed: n });
});
app.get('/api/events', (req, res) => res.json(recentEvents().slice(0, 200)));
app.get('/api/update', (req, res) => res.json(updater.view()));
app.post('/api/update/check', async (req, res) => res.json(await updater.check()));
app.post('/api/update/install', async (req, res) => {
  try { res.json(await updater.install('button')); } catch (e) { res.status(400).json({ error: e.message }); }
});
const GLOBAL = ['general', 'storage', 'messages', 'conn', 'access', 'logging', 'colors'];
const settingsView = () => ({ retentionDays: config.retentionDays, ffmpeg: config.ffmpeg, port, notify: publicNotify(config.notify),
  ...Object.fromEntries(GLOBAL.map(k => [k, config[k]])), updates: updater.view().settings, defaultMediaDir: DEFAULT_MEDIA, tags: MESSAGE_TAGS });
app.get('/api/settings', (req, res) => res.json({ ...settingsView(), ip: clientIp(req) }));
app.put('/api/settings', (req, res) => {
  // Check the console-wide settings first, so a bad folder or address saves nothing.
  let g;
  try { g = cleanGlobal(req.body, Object.fromEntries(GLOBAL.map(k => [k, config[k]])), { defaultMediaDir: DEFAULT_MEDIA }); }
  catch (err) { return res.status(400).json({ error: err.message }); }
  // Change password (CAM-085): checked before anything is saved, and the new one must be typed
  // twice, so a typo or a box the browser filled in by itself can't lock you out.
  const newPw = cleanPassword(req.body.newPassword);
  if (newPw) {
    if (!checkPassword(req.body.oldPassword)) return res.status(400).json({ error: 'Current password is wrong. Nothing was saved.' });
    if (newPw.length < 6) return res.status(400).json({ error: 'Use at least 6 characters for the new password. Nothing was saved.' });
    if (newPw !== cleanPassword(req.body.newPassword2)) return res.status(400).json({ error: 'The two new passwords don\'t match. Nothing was saved.' });
  }
  config.retentionDays = num(req.body.retentionDays, 1, 3650, config.retentionDays);
  if (req.body.ffmpeg) config.ffmpeg = String(req.body.ffmpeg).trim();
  if (newPw) { setPassword(newPw); consoleLog(`Console password changed in Settings (from ${clientIp(req)}).`); }
  if (req.body.notify) config.notify = cleanNotify(req.body.notify, config.notify);
  const checkNow = req.body.updates?.check === true && !config.updates.check;
  if (req.body.updates) config.updates = cleanUpdates(req.body.updates, config.updates);
  const logChanged = req.body.logging && (g.logging.keepDays !== config.logging.keepDays || g.logging.maxKB !== config.logging.maxKB);
  Object.assign(config, g);
  saveConfig(); if (logChanged) trimEvents();
  if (checkNow) updater.check();
  res.json({ ok: true, ...settingsView(), ip: clientIp(req) });
});
// Send a test email or push, using the saved settings.
app.post('/api/notify/test', async (req, res) => {
  const kind = req.body.kind === 'push' ? 'push' : 'email';
  const live = [...cams.values()].find(c => c.jpeg);
  try {
    const m = compose(config.messages, { EVENT: 'Test alert', CAMERA: live?.cfg.name || 'Front Porch', REASON: 'This is a test. Alerts will arrive like this.', at: Date.now() }, serverName())[kind];
    await hub.notifier[kind]({ ...m, when: 'alert', jpeg: live?.jpeg, server: serverName() });
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
// The event log as a plain text file (Settings → Logging → Download).
app.get('/api/events/log.txt', (req, res) => {
  let lines = [];
  try { lines = fs.readFileSync(EVENTS_FILE, 'utf8').split('\n').filter(Boolean); } catch {}
  const p = n => String(n).padStart(2, '0'), fmt = t => { const d = new Date(t); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const text = lines.map(l => { try { const e = JSON.parse(l); return `${fmt(e.t)}  ${e.name}  ${e.text}`; } catch { return null; } }).filter(Boolean).join('\r\n');
  res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="event-log.txt"', 'Cache-Control': 'no-store' }).send(text || 'The event log is empty.');
});
// Recordings, from the recordings folder in Settings → Storage (or an earlier one that still holds the file).
app.get('/media/clips/:cam/:file', (req, res) => {
  const f = clipPath(req.params.cam + '/' + req.params.file);
  if (!f) return res.status(404).end();
  res.sendFile(f, { maxAge: '1h' });
});
// What video a recording holds, so the playback window knows whether this browser can show it.
app.get('/api/clips/codec/:cam/:file', async (req, res) => {
  const f = clipPath(req.params.cam + '/' + req.params.file);
  if (!f) return res.status(404).end();
  res.json({ codec: await videoCodec(ffmpegPath(config.ffmpeg), f) });
});
// A viewing copy (H.264) of a recording this browser can't show, such as H.265 on Chrome/Edge (CAM-068).
app.get('/media/play/:cam/:file', async (req, res) => {
  const f = clipPath(req.params.cam + '/' + req.params.file);
  if (!f) return res.status(404).end();
  try {
    const c = await playableCopy(ffmpegPath(config.ffmpeg), f);
    res.type(c.type).sendFile(c.file, { maxAge: '1h' });
  } catch (e) { res.status(500).type('text/plain').send(e.message); }
});

// Delete recordings older than the retention setting, once an hour.
function retention() {
  const gone = removeClips(clips, expiredClips(clips, config.retentionDays)); // clips marked Keep stay
  if (gone.length) { gone.forEach(removeClipFiles); saveClips(); }
}
retention(); setInterval(retention, 3600000);
startStorageJobs(); // size limit + archive copies, every 10 minutes
trimEvents(); setInterval(trimEvents, 6 * 3600000);
updater.afterRestart(); updater.start(); // check for updates a minute after start, then every 6 hours

app.use(express.static(path.join(ROOT, 'public'), { index: 'index.html' }));
app.listen(port, '0.0.0.0', () => {
  console.log(`${brand.APP_NAME} ${brand.VERSION} is running.`);
  console.log(`Open http://localhost:${port} on this computer${phoneUrls().length ? ', or ' + phoneUrls().join(' or ') + ' on your phone' : ''}.`);
}).on('error', err => {
  // Usually another program (such as iSpy's web server) already uses this port.
  console.error(err.code === 'EADDRINUSE'
    ? `Port ${port} is already used by another program, so ${brand.APP_NAME} can't start. Run the setup program again and pick another port.`
    : `Could not start the web server: ${err.message}`);
  process.exit(1);
});
const shutdown = () => { for (const c of cams.values()) c.close(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
