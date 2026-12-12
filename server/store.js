// Settings, event log and clip list, kept as plain files in the data folder.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { withNotifyDefaults } from './notify.js';
import { withGlobalDefaults } from './settings.js';
import { updateDefaults } from './updates.js';
import { camAiDefaults } from './ai/defaults.js';
import { cleanLayout } from './layout.js';
import { scheduleDefaults } from './schedule.js';

// 8080 is avoided on purpose: iSpy's own web server uses it, and both run side by side
// during the switchover. The Windows installer picks a free port, starting here.
export const DEFAULT_PORT = 8765;
export const DATA = path.resolve(process.env.CC_DATA || path.join(process.cwd(), 'data'));
fs.mkdirSync(DATA, { recursive: true });
const CONFIG = path.join(DATA, 'config.json');
const CLIPS = path.join(DATA, 'clips.json');
const EVENTS = path.join(DATA, 'events.jsonl');

export function cameraDefaults(name = 'New camera') {
  return {
    id: 'cam-' + crypto.randomBytes(4).toString('hex'),
    name, active: true, detectUrl: '', recordUrl: '', fps: 5, transport: 'auto', user: '', pass: '',
    motion: { detector: 'two', min: 10, max: 45, gain: 37, processMs: 750, suppress: true, display: 'none', hold: 0,
      zones: [{ x: 0.03, y: 0.5, w: 0.94, h: 0.4 }] },
    alerts: { enabled: true, notify: true, mode: 'movement', interval: 180, minDur: 0,
      actions: [{ when: 'alert', type: 'banner' }, { when: 'alert', type: 'flash' }, { when: 'alert', type: 'log' }] },
    rec: { mode: 'alert', buffer: 20, inactivity: 15, min: 45, max: 900, calib: 20, audio: true },
    ai: camAiDefaults(),
    schedule: scheduleDefaults(), // turn on/off, recording and alerts by time of day (CAM-025, see schedule.js)
  };
}

// Fill in any settings a camera is missing (for files saved by older versions).
function withDefaults(c) {
  const d = cameraDefaults(c.name);
  return { ...d, ...c, motion: { ...d.motion, ...c.motion }, alerts: { ...d.alerts, ...c.alerts }, rec: { ...d.rec, ...c.rec }, ai: { ...d.ai, ...c.ai }, schedule: { ...d.schedule, ...c.schedule } };
}

const read = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
function writeSafe(f, obj) { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2)); fs.renameSync(tmp, f); }

const cfg = read(CONFIG, {});
export const config = {
  port: cfg.port || DEFAULT_PORT, // the Windows service sets PORT, which wins (see index.js)
  ffmpeg: cfg.ffmpeg || 'ffmpeg', // as shown in Settings; plain 'ffmpeg' means the built-in copy (see ffmpegPath)
  retentionDays: cfg.retentionDays ?? 14,
  password: cfg.password || null, // { salt, hash } — never the plain password
  notify: withNotifyDefaults(cfg.notify), // email + phone push; secrets stay in this file only
  ...withGlobalDefaults(cfg), // general, storage, messages, conn, access, logging, colors (see settings.js)
  updates: { ...updateDefaults(), ...cfg.updates }, // Settings → Updates (see updates.js)
  cams: (cfg.cams || []).map(withDefaults),
};
// Camera wall layout: tile places and sizes, and Lock layout (CAM-103-105, see layout.js).
config.layout = cleanLayout(cfg.layout, config.cams.map(c => c.id));
// The ffmpeg program to run. A full path typed in Settings wins. Otherwise use the copy
// the Windows installer put next to the app (FFMPEG, set by the service, or ../ffmpeg),
// and last of all whatever "ffmpeg" is on the PATH.
const BUNDLED = [process.env.FFMPEG, path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'ffmpeg', 'ffmpeg.exe')]
  .find(f => f && fs.existsSync(f));
export function ffmpegPath(setting = config.ffmpeg) {
  const s = String(setting || '').trim();
  return !s || /^ffmpeg(\.exe)?$/i.test(s) ? (BUNDLED || 'ffmpeg') : s;
}
export const saveConfig = () => writeSafe(CONFIG, config);

export const clips = read(CLIPS, []);
export const saveClips = () => writeSafe(CLIPS, clips);

const recent = [];
export function logEvent(camId, camName, text) {
  const e = { t: Date.now(), cam: camId, name: camName, text };
  recent.unshift(e); if (recent.length > 300) recent.pop();
  if (config.logging.enabled) fs.appendFile(EVENTS, JSON.stringify(e) + '\n', () => {});
  return e;
}
export const EVENTS_FILE = EVENTS;
// Keep the event log file small: drop lines older than "Keep logs for" and trim to "Largest log size" (newest kept).
export function trimEvents(now = Date.now()) {
  let lines; try { lines = fs.readFileSync(EVENTS, 'utf8').split('\n').filter(Boolean); } catch { return 0; }
  const cut = now - config.logging.keepDays * 86400000, max = config.logging.maxKB * 1024;
  let keep = lines.filter(l => { try { return JSON.parse(l).t >= cut; } catch { return false; } });
  let size = keep.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0);
  while (keep.length && size > max) size -= Buffer.byteLength(keep.shift()) + 1;
  const dropped = lines.length - keep.length;
  if (dropped) writeText(EVENTS, keep.length ? keep.join('\n') + '\n' : '');
  return dropped;
}
function writeText(f, text) { const tmp = f + '.tmp'; fs.writeFileSync(tmp, text); fs.renameSync(tmp, f); }
export const recentEvents = () => recent;
// Load the tail of the event log at start.
try { fs.readFileSync(EVENTS, 'utf8').trim().split('\n').slice(-300).reverse().forEach(l => { try { recent.push(JSON.parse(l)); } catch {} }); } catch {}

// Passwords are stored as a salted scrypt hash.
// Spaces at the start or end are dropped (CAM-084): a password copied from a note often
// brings a space or line break along, and nobody can see it in a password box.
export const cleanPassword = pw => String(pw ?? '').trim();
export function setPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  config.password = { salt, hash: crypto.scryptSync(cleanPassword(pw), salt, 64).toString('hex') };
  saveConfig();
}
const matches = pw => crypto.timingSafeEqual(crypto.scryptSync(pw, config.password.salt, 64), Buffer.from(config.password.hash, 'hex'));
export function checkPassword(pw) {
  if (!config.password) return false;
  const raw = String(pw ?? ''), clean = cleanPassword(raw);
  // Exact first (passwords set before 0.11.2 may end in a space), then without the spaces.
  return matches(raw) || (clean !== raw && matches(clean));
}
