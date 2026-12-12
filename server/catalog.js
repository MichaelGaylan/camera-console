// Camera model catalog: turns brand + model + IP + user + password into stream addresses,
// tries addresses to see which ones answer, and reads camera addresses out of an iSpy camera list.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'camera-models.json');
export const catalog = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// The catalog as the page needs it (brands sorted, "Other" last).
export function publicCatalog() {
  const brands = [...catalog.brands].sort((a, b) => (a.id === 'other') - (b.id === 'other') || a.name.localeCompare(b.name));
  return { version: catalog.version, updated: catalog.updated, talkLevels: catalog.talkLevels, sources: catalog.sources, families: catalog.families, brands };
}

const enc = s => encodeURIComponent(String(s ?? ''));
// Fill one address pattern. Channel numbers start at 1.
export function fill(tpl, { ip, port, user, pass, ch = 1 }) {
  if (!tpl) return '';
  const n = Math.max(1, Math.min(64, parseInt(ch, 10) || 1));
  const auth = user ? `${enc(user)}:${enc(pass)}@` : '';
  return tpl.replace(/\{(\w+)\}/g, (m, k) => ({
    auth, user: enc(user), pass: enc(pass), ip: String(ip || '').trim(), port: String(port),
    ch: String(n), ch0: String(n - 1), ch2: String(n).padStart(2, '0'),
  })[k] ?? m);
}

// Addresses to offer for a brand (and model, if picked). The model's own pattern comes first.
export function addressesFor({ brand, model, ip, user, pass, ch, port }) {
  const b = catalog.brands.find(x => x.id === brand); if (!b) return [];
  const m = model !== '' && model != null ? b.models?.[Number(model)] : null;
  const fams = [...new Set([m?.family, ...(m ? [] : b.families)].filter(Boolean))];
  return fams.map(id => {
    const f = catalog.families[id]; if (!f?.main) return { family: id, label: f?.label || id, notes: f?.notes || '' };
    const p = Number(port) || f.port || 554, v = { ip, port: p, user, pass, ch };
    return { family: id, label: f.label, port: p, main: fill(f.main, v), sub: fill(f.sub, v), notes: f.notes || '' };
  });
}

// Only try addresses on the home network: private IPv4, link-local, this computer, or a .local name.
export function isLocalHost(h) {
  h = String(h || '').trim().toLowerCase();
  if (/^[a-z0-9-]+\.local$/.test(h) || h === 'localhost') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); if (!m) return false;
  const [a, b] = [+m[1], +m[2]]; if (m.slice(1).some(x => +x > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

// Is a TCP port open? (Quick check before starting ffmpeg.)
export function portOpen(host, port, ms = 1500) {
  return new Promise(res => {
    const s = net.connect({ host, port }); const done = ok => { s.destroy(); res(ok); };
    s.setTimeout(ms, () => done(false)); s.once('connect', () => done(true)); s.once('error', () => done(false));
  });
}

// Try one address with ffmpeg: does a picture arrive? Returns { ok, codec, width, height, error }.
export function tryAddress(ffmpeg, url, ms = 9000) {
  return new Promise(res => {
    const args = ['-hide_banner', '-nostdin', ...(/^rtsp:/i.test(url) ? ['-rtsp_transport', 'tcp'] : []), '-i', url, '-an', '-frames:v', '1', '-f', 'null', '-'];
    let err = '', p;
    try { p = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) { return res({ ok: false, error: 'ffmpeg not found' }); }
    const t = setTimeout(() => p.kill('SIGKILL'), ms);
    p.stderr.on('data', d => { if (err.length < 20000) err += d; });
    p.on('error', () => { clearTimeout(t); res({ ok: false, error: 'ffmpeg not found' }); });
    p.on('close', code => { clearTimeout(t); res(readTry(code, err)); });
  });
}

// What ffmpeg's exit code and messages say about the address.
export function readTry(code, err) {
  const v = /Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})/.exec(err);
  if (code === 0 && v) return { ok: true, codec: v[1], width: +v[2], height: +v[3] };
  return { ok: false, error: /401|Unauthorized/i.test(err) ? 'wrong user or password' : /404|Not Found/i.test(err) ? 'no such stream' : /refused/i.test(err) ? 'connection refused' : code === null ? 'no answer' : 'no picture' };
}

// Try every pattern for a brand: skip ports that are closed, then try main and sub streams.
export async function findWorking(ffmpeg, q) {
  const list = addressesFor(q).filter(a => a.main);
  const open = new Map();
  for (const port of new Set(list.map(a => a.port))) open.set(port, await portOpen(q.ip, port));
  const out = await Promise.all(list.map(async a => {
    if (!open.get(a.port)) return { ...a, main: a.main, mainResult: { ok: false, error: `port ${a.port} closed` } };
    const mainResult = await tryAddress(ffmpeg, a.main);
    const subResult = mainResult.ok && a.sub ? await tryAddress(ffmpeg, a.sub) : null;
    return { ...a, mainResult, subResult };
  }));
  return out;
}

// Read cameras out of iSpy's objects.xml (%APPDATA%\iSpy\XML\objects.xml).
// Each <camera name="..."> holds <settings><videosourcestring>address</videosourcestring>.
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
export function parseIspy(xml) {
  const out = [];
  for (const m of String(xml).matchAll(/<camera\b([^>]*)>([\s\S]*?)<\/camera>/gi)) {
    const name = unxml((/\bname="([^"]*)"/i.exec(m[1]) || [])[1] || '').trim();
    const src = (/<videosourcestring>([\s\S]*?)<\/videosourcestring>/i.exec(m[2]) || /\bvideosourcestring="([^"]*)"/i.exec(m[2]) || [])[1];
    const url = src ? unxml(src).trim() : '';
    if (!/^(rtsp|rtsps|https?|rtmp):\/\//i.test(url)) { out.push({ name: name || 'Camera', url: '', skipped: url ? 'not a network stream' : 'no address' }); continue; }
    const g = guessSub(url);
    // iSpy keeps the user name and password in their own boxes, not always in the address.
    const field = k => { const v = (new RegExp(`<${k}>([\\s\\S]*?)</${k}>`, 'i').exec(m[2]) || new RegExp(`\\b${k}="([^"]*)"`, 'i').exec(m[2]) || [])[1]; return v == null ? '' : unxml(v).trim(); };
    const user = field('login'), pass = field('password'), mode = field('rtspmode');
    out.push({ name: (name || 'Camera').slice(0, 60), url, brand: g.brand, ...(g.sub && g.sub !== url ? { sub: g.sub, subGuessed: true } : {}),
      ...(user ? { user, pass } : {}), transport: mode === '1' ? 'tcp' : mode === '2' ? 'udp' : 'auto' });
  }
  return out;
}

// Given a main-stream address, guess its substream (same camera, small stream) and the pattern it uses.
const SUBS = [
  ['Dahua style', /([?&]subtype=)0\b/i, '$11'],
  ['Hikvision style', /(\/Streaming\/Channels\/\d*?)01\b/i, '$102'],
  ['Hikvision style', /(\/h264\/ch\d+\/)main(\/)/i, '$1sub$2'],
  ['Reolink', /(h26[45]Preview_\d+_)main\b/i, '$1sub'],
  ['TP-Link style', /(\/stream)1\b/i, '$12'],
  ['Foscam', /\/videoMain\b/, '/videoSub'],
  ['Uniview', /(\/unicast\/c\d+\/)s0(\/live)/i, '$1s1$2'],
  ['Night Owl Wi-Fi style', /(\/ch\d+_)0(\.264)/i, '$11$2'],
  ['Channel style', /(\/ch\d+\/)0\b/i, '$11'],
  ['Xiongmai style', /(stream=)0(\.sdp)/i, '$11$2'],
  ['HiSilicon style', /(\/av0_)0\b/i, '$11'],
  ['Vivotek', /(live\d+s)1(\.sdp)/i, '$12$2'],
  ['D-Link style', /\/live1\.sdp\b/i, '/live2.sdp'],
];
export function guessSub(url) {
  for (const [brand, re, rep] of SUBS) if (re.test(url)) return { brand, sub: url.replace(re, rep) };
  return { brand: '', sub: '' };
}

// One picture from an address, as a small JPEG (Camera Finder's preview). Resolves { jpeg } or { error }.
export function grabPicture(ffmpeg, url, ms = 12000) {
  return new Promise(res => {
    const args = ['-hide_banner', '-nostdin', ...(/^rtsp:/i.test(url) ? ['-rtsp_transport', 'tcp'] : []), '-i', url, '-an', '-frames:v', '1', '-vf', 'scale=480:-2', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1'];
    const out = []; let err = '', p;
    try { p = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch { return res({ error: 'ffmpeg not found' }); }
    const t = setTimeout(() => p.kill('SIGKILL'), ms);
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => { if (err.length < 20000) err += d; });
    p.on('error', () => { clearTimeout(t); res({ error: 'ffmpeg not found' }); });
    p.on('close', code => { clearTimeout(t); const jpeg = Buffer.concat(out); res(code === 0 && jpeg.length > 100 ? { jpeg } : { error: readTry(code, err).error }); });
  });
}
