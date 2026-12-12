// Camera Finder: a small app of its own that finds every camera on the home network, Wi-Fi and
// wired, on this computer's networks and on others you name. It brings together the network
// scan (scan.js), the ONVIF search, brand-and-model addresses with Find working address, Import
// from iSpy and a picture preview, and hands a camera over to Camera Console.
//
// Start: Start menu → Camera Console → Camera Finder (or `npm run finder`). It listens on this
// computer only (127.0.0.1), opens its window, and quits by itself a couple of minutes after the
// window is closed.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as brand from './brand.js';
import { publicCatalog, addressesFor, findWorking, isLocalHost, parseIspy, grabPicture } from './catalog.js';
import * as onvif from './onvif.js';
import { Scanner, localNetworks, COMMON } from './scan.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const FIRST_PORT = 8770;
const consolePort = Number(arg('console-port', process.env.CONSOLE_PORT || readConsolePort()));
const noOpen = process.argv.includes('--no-open');
const TOKEN = crypto.randomBytes(24).toString('hex');

function readConsolePort() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'data', 'config.json'), 'utf8')).port || 8765; } catch { return 8765; }
}
// ffmpeg: the copy installed with Camera Console, else whatever is on the PATH.
const FFMPEG = [process.env.FFMPEG, path.join(ROOT, '..', 'ffmpeg', 'ffmpeg.exe')].find(p => p && fs.existsSync(p)) || 'ffmpeg';

// Only home-network addresses, only rtsp/http(s).
export function localUrl(u) {
  try { const x = new URL(String(u || '')); return /^(rtsps?|https?):$/.test(x.protocol) && isLocalHost(x.hostname) ? x.href : ''; } catch { return ''; }
}

export function makeApp({ scanner = new Scanner(), ffmpeg = FFMPEG, consoleUrl = `http://localhost:${consolePort}`, beat = () => {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Only pages from this computer, by name, so another web site can't drive the scan.
  app.use((req, res, next) => /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '') ? next() : res.status(403).end());
  app.use(express.json({ limit: '100kb' }));
  app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'public', 'finder.html')));
  app.get('/finder.js', (req, res) => res.sendFile(path.join(ROOT, 'public', 'finder.js')));
  app.get('/api/ping', (req, res) => res.json({ app: 'camera-finder', version: brand.VERSION }));
  app.get('/api/token', (req, res) => res.json({ token: TOKEN }));
  app.use('/api', (req, res, next) => req.get('x-finder') === TOKEN ? next() : res.status(403).json({ error: 'Reload the Camera Finder window.' }));
  app.post('/api/alive', (req, res) => { beat(); res.json({ ok: true }); });

  app.get('/api/info', async (req, res) => {
    let consoleOk = false;
    try { consoleOk = (await fetch(consoleUrl.replace('localhost', '127.0.0.1') + '/api/session', { signal: AbortSignal.timeout(1500) })).ok; } catch {}
    res.json({ name: brand.FINDER_NAME, app: brand.APP_NAME, version: brand.VERSION, build: brand.BUILD, consoleUrl, consoleOk, networks: localNetworks(), common: COMMON });
  });

  // Network scan
  app.post('/api/scan', (req, res) => {
    const b = req.body || {};
    try { res.json(scanner.start({ ranges: Array.isArray(b.ranges) ? b.ranges.map(String).slice(0, 20) : [], extra: String(b.extra || '').slice(0, 2000), common: !!b.common, timeout: +b.timeout || 900 })); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.get('/api/scan', (req, res) => res.json(scanner.view()));
  app.post('/api/scan/stop', (req, res) => { scanner.stop(); res.json(scanner.view()); });

  // Brand and model (same as Camera Console's Add camera)
  const num = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const q = b => ({ brand: String(b.brand || ''), model: b.model ?? '', ip: String(b.ip || '').trim().slice(0, 100), user: String(b.user || '').slice(0, 100),
    pass: String(b.pass || '').slice(0, 200), ch: num(b.ch, 1, 64, 1), port: num(b.port, 0, 65535, 0) });
  app.get('/api/models', (req, res) => res.json(publicCatalog()));
  app.post('/api/models/addresses', (req, res) => res.json(addressesFor(q(req.body || {}))));
  let finding = false;
  app.post('/api/models/find', async (req, res) => {
    const x = q(req.body || {});
    if (!isLocalHost(x.ip)) return res.status(400).json({ error: 'Enter a home-network address, like 192.168.1.50.' });
    if (finding) return res.status(429).json({ error: 'Already trying addresses. Wait for that to finish.' });
    finding = true;
    try { res.json(await findWorking(ffmpeg, x)); } catch (e) { res.status(500).json({ error: e.message }); } finally { finding = false; }
  });

  // ONVIF
  app.get('/api/onvif/discover', async (req, res) => res.json(await onvif.discover(3000)));
  app.post('/api/onvif/streams', async (req, res) => {
    const u = localUrl(req.body?.xaddr); if (!/^https?:/.test(u)) return res.status(400).json({ error: 'Only cameras on your home network can be asked.' });
    const user = String(req.body.user || ''), pass = String(req.body.pass || '');
    try {
      const r = await onvif.streams(u, user, pass);
      r.profiles = r.profiles.map(p => ({ ...p, uri: onvif.withAuth(p.uri, user, pass) }));
      res.json(r);
    } catch (e) { res.status(502).json({ error: e.name === 'TimeoutError' ? 'The camera did not answer.' : e.message }); }
  });

  // Import from iSpy (read here, not kept)
  app.post('/api/import/ispy', express.text({ limit: '5mb', type: 'text/plain' }), (req, res) => {
    const list = parseIspy(req.body || ''); res.json({ cameras: list });
  });

  // One picture from an address, to see which camera it is.
  let grabbing = 0;
  app.post('/api/picture', async (req, res) => {
    const u = localUrl(req.body?.url); if (!u) return res.status(400).json({ error: 'Only camera addresses on your home network.' });
    if (grabbing >= 3) return res.status(429).json({ error: 'Busy getting other pictures. Try again in a moment.' });
    grabbing++;
    try { const r = await grabPicture(ffmpeg, String(req.body.url)); if (r.jpeg) res.type('image/jpeg').send(r.jpeg); else res.status(502).json({ error: r.error }); }
    finally { grabbing--; }
  });
  return app;
}

// Open the window: Edge in app mode (looks like its own program), else the default browser.
function openWindow(url) {
  if (noOpen) return;
  if (process.platform === 'win32') {
    const edge = ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].map(v => process.env[v] && path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(p => p && fs.existsSync(p));
    const child = edge ? spawn(edge, [`--app=${url}`, '--window-size=1180,860'], { detached: true, stdio: 'ignore' })
      : spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {}); child.unref();
  } else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

async function main() {
  // Already open? Just show its window again.
  for (let p = FIRST_PORT; p < FIRST_PORT + 20; p++) {
    try { const r = await fetch(`http://127.0.0.1:${p}/api/ping`, { signal: AbortSignal.timeout(800) }); if ((await r.json()).app === 'camera-finder') { openWindow(`http://localhost:${p}/`); return; } } catch {}
  }
  let last = Date.now();
  const app = makeApp({ beat: () => { last = Date.now(); } });
  const listen = p => new Promise((ok, bad) => { const s = app.listen(p, '127.0.0.1', () => ok(s)); s.on('error', bad); });
  let port = FIRST_PORT, server;
  for (; port < FIRST_PORT + 20; port++) { try { server = await listen(port); break; } catch {} }
  if (!server) { console.error('No free port for Camera Finder'); process.exit(1); }
  const url = `http://localhost:${port}/`;
  console.log(`${brand.FINDER_NAME} is open at ${url}`);
  openWindow(url);
  // Quit once the window has been closed for a while (the page checks in every 15 seconds).
  setInterval(() => { if (Date.now() - last > 3 * 60 * 1000) process.exit(0); }, 15000).unref();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
