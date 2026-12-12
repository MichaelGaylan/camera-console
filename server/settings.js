// Console-wide settings (the iSpy "Settings" window): name, storage, messages,
// connection alerts, trusted addresses, logging and colors.
// Everything here is checked before it's saved, so a bad value falls back to the last good one.
import fs from 'node:fs';
import path from 'node:path';
import { forwarded, remoteWho } from './remote.js';

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const bool = (v, d) => typeof v === 'boolean' ? v : d;
const color = (v, d) => /^#[0-9a-f]{6}$/i.test(String(v ?? '')) ? String(v).toLowerCase() : d;

export const MESSAGE_TAGS = ['[EVENT]', '[CAMERA]', '[REASON]', '[TIME]', '[DATE]', '[SERVER]'];

export function globalDefaults() {
  return {
    general: { name: '' },
    storage: { mediaDir: '', archiveDir: '', maxGB: 0, oldDirs: [] },
    messages: {
      emailSubject: '[CAMERA]: [EVENT]',
      emailBody: '[EVENT] on [CAMERA]: [REASON]\n[DATE] [TIME]',
      pushTitle: '[CAMERA]: [EVENT]',
      pushBody: '[REASON]\n[DATE] [TIME]',
      link: '',
    },
    conn: { freezeSec: 12, offlineAfter: 60, email: false, push: true, back: true },
    access: { trusted: '' },
    logging: { enabled: true, keepDays: 30, maxKB: 2048 },
    colors: { motion: '#ff3b3b', alert: '#e81123', zone: '#ffffff' },
  };
}

export function withGlobalDefaults(c = {}) {
  const d = globalDefaults(), out = {};
  for (const k of Object.keys(d)) out[k] = { ...d[k], ...(c[k] || {}) };
  if (!Array.isArray(out.storage.oldDirs)) out.storage.oldDirs = [];
  return out;
}

// A Windows (C:\...) or POSIX (/...) absolute folder path. Network shares (\\server\share) too.
export const absDir = p => /^([a-z]:[\\/]|\\\\[^\\]+\\[^\\]+|\/)/i.test(p);
const norm = p => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
export const inside = (child, parent) => { const c = norm(child), p = norm(parent); return c === p || c.startsWith(p + path.sep) || c.startsWith(p + '/') || c.startsWith(p + '\\'); };

// Try to create the folder and write a file in it, so a folder the service can't use is caught now, not at the first alert.
export function checkWritable(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, '.camera-console-write-test');
  fs.writeFileSync(probe, 'ok'); fs.rmSync(probe, { force: true });
}

// Merge settings from the page into the saved ones. Throws an Error with a plain message for a problem the person must fix.
export function cleanGlobal(body, prev, { defaultMediaDir, writable = checkWritable } = {}) {
  const b = body || {}, next = withGlobalDefaults(JSON.parse(JSON.stringify(prev)));
  if (b.general) next.general.name = str(b.general.name, 60);
  if (b.storage) {
    const s = b.storage, ps = prev.storage;
    const media = str(s.mediaDir ?? ps.mediaDir, 260), archive = str(s.archiveDir ?? ps.archiveDir, 260);
    for (const [label, dir] of [['Recordings folder', media], ['Archive folder', archive]]) {
      if (!dir) continue;
      if (!absDir(dir)) throw new Error(`${label}: give a full folder path, like E:\\Webserver\\Media.`);
      try { writable(dir); } catch (e) { throw new Error(`${label}: can't write to ${dir} (${e.code || e.message}).`); }
    }
    const mediaRoot = media || defaultMediaDir;
    if (archive && mediaRoot && (inside(archive, mediaRoot) || inside(mediaRoot, archive)))
      throw new Error('Archive folder: use a folder outside the recordings folder, or archived clips could be deleted with old recordings.');
    // Remember earlier recordings folders, so clips saved there still play.
    const before = ps.mediaDir || defaultMediaDir;
    if (mediaRoot && before && norm(before) !== norm(mediaRoot) && !next.storage.oldDirs.some(d => norm(d) === norm(before)))
      next.storage.oldDirs = [before, ...next.storage.oldDirs].slice(0, 10);
    next.storage.mediaDir = media; next.storage.archiveDir = archive;
    next.storage.maxGB = int(s.maxGB, 0, 100000, ps.maxGB);
  }
  if (b.messages) {
    const m = b.messages, pm = prev.messages, d = globalDefaults().messages;
    for (const k of ['emailSubject', 'pushTitle']) next.messages[k] = str(m[k] ?? pm[k], 200) || d[k];
    for (const k of ['emailBody', 'pushBody']) next.messages[k] = String(m[k] ?? pm[k]).slice(0, 2000).trim() || d[k];
    const link = str(m.link ?? pm.link, 300);
    next.messages.link = !link || /^https?:\/\/\S+$/i.test(link) ? link : pm.link;
  }
  if (b.conn) {
    const c = b.conn, pc = prev.conn;
    next.conn = { freezeSec: int(c.freezeSec, 5, 300, pc.freezeSec), offlineAfter: int(c.offlineAfter, 10, 86400, pc.offlineAfter),
      email: bool(c.email, pc.email), push: bool(c.push, pc.push), back: bool(c.back, pc.back) };
  }
  if (b.access) {
    const list = parseTrusted(str(b.access.trusted, 2000));
    next.access.trusted = list.map(e => e.text).join(', ');
  }
  if (b.logging) {
    const l = b.logging, pl = prev.logging;
    next.logging = { enabled: bool(l.enabled, pl.enabled), keepDays: int(l.keepDays, 1, 3650, pl.keepDays), maxKB: int(l.maxKB, 50, 1024 * 1024, pl.maxKB) };
  }
  if (b.colors) for (const k of ['motion', 'alert', 'zone']) next.colors[k] = color(b.colors[k], prev.colors[k]);
  return next;
}

// ---- Trusted addresses: devices that skip the password ----
// Accepts exact addresses (192.168.1.20, ::1), wildcards (192.168.1.*) and ranges (192.168.1.0/24).
const v4 = s => { const p = s.split('.'); if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) return null; return p.reduce((a, x) => a * 256 + +x, 0); };
export function parseTrusted(text) {
  const out = [];
  for (const raw of String(text || '').split(/[\s,;]+/)) {
    const t = raw.trim(); if (!t) continue;
    if (t === 'localhost') { out.push({ text: t, test: ip => ip === '127.0.0.1' || ip === '::1' }); continue; }
    let m;
    if ((m = /^(\d{1,3}(?:\.(?:\d{1,3}|\*)){3})$/.exec(t)) && t.includes('*')) {
      const parts = t.split('.'), stars = parts.filter(p => p === '*').length;
      if (stars > 2 || parts.slice(parts.indexOf('*')).some(p => p !== '*')) throw new Error(`Trusted addresses: "${t}" is too broad or not valid. Use something like 192.168.1.*`);
      const base = v4(parts.map(p => p === '*' ? '0' : p).join('.')); if (base === null) throw new Error(`Trusted addresses: "${t}" is not valid.`);
      const bits = 32 - stars * 8; out.push({ text: t, test: ip => { const n = v4(ip); return n !== null && (n >>> (32 - bits)) === (base >>> (32 - bits)); } });
      continue;
    }
    if ((m = /^([\d.]+)\/(\d{1,2})$/.exec(t))) {
      const base = v4(m[1]), bits = +m[2];
      if (base === null || bits > 32) throw new Error(`Trusted addresses: "${t}" is not valid.`);
      if (bits < 16) throw new Error(`Trusted addresses: "${t}" is too broad. Use /16 or narrower.`);
      out.push({ text: t, test: ip => { const n = v4(ip); return n !== null && (bits === 32 ? n === base : (n >>> (32 - bits)) === (base >>> (32 - bits))); } });
      continue;
    }
    if (v4(t) !== null || /^[0-9a-f:]+$/i.test(t) && t.includes(':')) {
      const want = t.toLowerCase(), loop = want === '127.0.0.1' || want === '::1';
      out.push({ text: t, test: ip => ip === want || (loop && (ip === '127.0.0.1' || ip === '::1')) });
      continue;
    }
    throw new Error(`Trusted addresses: "${t}" is not an IP address.`);
  }
  return out;
}
export const clientIp = req => String(req.socket?.remoteAddress || '').replace(/^::ffff:/i, '').toLowerCase();
// Where a request is from, for the Log: the device's address, or "remote access, <account>, <address>".
export const fromText = req => forwarded(req) ? remoteWho(req) : clientIp(req);
export function isTrusted(req, text) {
  // Requests passed on by Remote access (Tailscale serve) arrive from 127.0.0.1 on this computer:
  // they must always sign in, even if 127.0.0.1 is on the trusted list (CAM-094).
  if (!text || forwarded(req)) return false;
  try { const ip = clientIp(req); return parseTrusted(text).some(e => e.test(ip)); } catch { return false; }
}

// ---- Message templates ----
export function fill(template, vars) {
  return String(template || '').replace(/\[(EVENT|CAMERA|OBJECTNAME|REASON|TIME|DATE|SERVER)\]/g, (_, k) => String(vars[k === 'OBJECTNAME' ? 'CAMERA' : k] ?? ''));
}
// vars: { EVENT, CAMERA, REASON, at (ms) }. Returns { email: {title, text}, push: {title, text, click} }.
export function compose(messages, vars, serverName) {
  const d = new Date(vars.at || Date.now());
  const v = { ...vars, TIME: d.toLocaleTimeString(), DATE: d.toLocaleDateString(), SERVER: serverName };
  const link = messages.link;
  return {
    email: { title: fill(messages.emailSubject, v).replace(/[\r\n]+/g, ' '), text: fill(messages.emailBody, v) + (link ? '\n\n' + link : '') },
    push: { title: fill(messages.pushTitle, v).replace(/[\r\n]+/g, ' '), text: fill(messages.pushBody, v), click: link || '' },
  };
}
