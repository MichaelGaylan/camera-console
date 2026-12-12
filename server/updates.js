// Updates (CAM-072-075): check for a newer setup program, download it, check it, and run it.
//
// Where updates come from: the newest GitHub Release of UPDATE_REPO in brand.js. The camera
// computer reads it without any password, so that repository holds only the setup files.
// How an update is installed: the setup program stops this Windows service while it upgrades,
// and Windows would stop anything this service started too. So the console hands the setup
// program to the Windows Task Scheduler, which runs it on its own (as SYSTEM, like the service).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as brand from './brand.js';

const run = promisify(execFile);
const TASK = (brand.APP_NAME.replace(/[^A-Za-z0-9]/g, '') || 'App') + ' update';
const MAX_BYTES = 600 * 1024 * 1024;
// Only these hosts may serve the setup file (GitHub's download hosts), unless a test feed is set.
const GITHUB_HOSTS = /^(github\.com|api\.github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|[a-z0-9-]+\.githubusercontent\.com)$/i;

// ---- Settings (Settings → Updates) ----
export const updateDefaults = () => ({ check: true, auto: true, hour: 3 });
export function cleanUpdates(b = {}, prev = updateDefaults()) {
  const p = { ...updateDefaults(), ...prev };
  const hour = Math.round(Number(b.hour));
  return {
    ...p,
    check: typeof b.check === 'boolean' ? b.check : p.check,
    auto: typeof b.auto === 'boolean' ? b.auto : p.auto,
    hour: Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : p.hour,
  };
}

// ---- Versions ----
export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? m.slice(1, 4).map(Number) : null;
}
export function newer(a, b) { // true if version a is newer than version b
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

// Pick the setup file and its checksum out of a GitHub "latest release" answer.
// Returns null when the release has no setup file for this app.
export function readRelease(rel, { allowHost } = {}) {
  const version = String(rel?.tag_name || '').replace(/^v/, '');
  if (!parseVersion(version)) return null;
  const want = new RegExp(`-Setup-${version.replace(/\./g, '\\.')}\\.exe$`, 'i');
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const exe = assets.find(a => want.test(a.name || ''));
  if (!exe) return null;
  let url; try { url = new URL(exe.browser_download_url); } catch { return null; }
  const hostOk = url.protocol === 'https:' && GITHUB_HOSTS.test(url.hostname) || (allowHost && url.host === allowHost);
  if (!hostOk) return null;
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(exe.digest || '')?.[1]?.toLowerCase() || null;
  const sumFile = assets.find(a => a.name === exe.name + '.sha256');
  return {
    version, name: exe.name, url: url.href, size: Number(exe.size) || 0, sha256: digest,
    sumUrl: sumFile?.browser_download_url || null,
    // The release page's install steps are for downloading by hand, so they're left out here.
    notes: String(rel.body || '').split(/\n\s*\*\*To install/)[0].replace(/\*\*/g, '').trim().slice(0, 4000), page: String(rel.html_url || ''), published: rel.published_at || null,
  };
}

// The setup file's own checksum line: "<64 hex>  name.exe" (or just the hex).
export const parseSum = text => /^\s*([0-9a-f]{64})\b/i.exec(String(text || ''))?.[1]?.toLowerCase() || null;

// The few lines the Task Scheduler runs: install quietly, write the log into data\updates,
// then remove the one-time task.
export function updateScript(exe, log) {
  return [
    '@echo off',
    `"${exe}" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- "/LOG=${log}"`,
    `schtasks /Delete /TN "${TASK}" /F >nul 2>&1`,
    '',
  ].join('\r\n');
}

export class Updater {
  // opts: dataDir, getSettings(), busy() (true while a camera records), log(text), push(type, data),
  //       feed (test only), fetch, platform, serviceDir, now()
  constructor(opts) {
    this.o = { fetch: globalThis.fetch, platform: process.platform, now: Date.now, ...opts };
    this.dir = path.join(this.o.dataDir, 'updates');
    this.feed = this.o.feed || `https://api.github.com/repos/${brand.UPDATE_REPO}/releases/latest`;
    this.testHost = this.o.feed ? new URL(this.o.feed).host : null;
    this.state = { current: brand.VERSION, latest: null, available: false, checkedAt: null, error: null, phase: 'idle', progress: 0 };
    this.release = null;
    this.timers = [];
  }

  // Installing from the console only works when setup put it there as a Windows service.
  canInstall() {
    return this.o.platform === 'win32' && !!this.o.serviceDir && fs.existsSync(path.join(this.o.serviceDir, 'service.exe'));
  }

  view() {
    const r = this.release;
    return { ...this.state, canInstall: this.canInstall(), settings: this.o.getSettings(),
      release: r && this.state.available ? { version: r.version, notes: r.notes, page: r.page, published: r.published, size: r.size } : null };
  }
  set(p) { Object.assign(this.state, p); this.o.push?.('update', this.view()); }

  // Ask GitHub for the newest release. Never throws; the reason goes into state.error.
  async check() {
    try {
      const r = await this.o.fetch(this.feed, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CameraConsole-Updater' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 404) throw new Error('No releases found yet.');
      if (!r.ok) throw new Error(`The update server answered ${r.status}.`);
      const rel = readRelease(await r.json(), { allowHost: this.testHost });
      if (!rel) throw new Error('The newest release has no setup file.');
      const was = this.state.available && this.state.latest;
      this.release = rel;
      const available = newer(rel.version, brand.VERSION);
      this.set({ latest: rel.version, available, checkedAt: this.o.now(), error: null });
      if (available && was !== rel.version) this.o.log?.(`Update available: version ${rel.version} (you have ${brand.VERSION}).`);
    } catch (e) {
      this.set({ checkedAt: this.o.now(), error: e.name === 'TimeoutError' ? 'The update server did not answer.' : e.message });
    }
    return this.view();
  }

  async download(rel) {
    fs.mkdirSync(this.dir, { recursive: true });
    for (const f of fs.readdirSync(this.dir)) if (/\.exe(\.part)?$/i.test(f) && f !== rel.name) fs.rmSync(path.join(this.dir, f), { force: true });
    let want = rel.sha256;
    if (!want && rel.sumUrl) {
      const s = await this.o.fetch(rel.sumUrl, { headers: { 'User-Agent': 'CameraConsole-Updater' }, signal: AbortSignal.timeout(20000) });
      if (s.ok) want = parseSum(await s.text());
    }
    if (!want) throw new Error('The release has no checksum, so the download could not be checked. Nothing was installed.');
    const file = path.join(this.dir, rel.name), part = file + '.part';
    const r = await this.o.fetch(rel.url, { headers: { Accept: 'application/octet-stream', 'User-Agent': 'CameraConsole-Updater' }, signal: AbortSignal.timeout(30 * 60000) });
    if (!r.ok || !r.body) throw new Error(`The download failed (${r.status}).`);
    const hash = crypto.createHash('sha256'), out = fs.createWriteStream(part);
    let got = 0, lastPush = 0;
    try {
      for await (const chunk of r.body) {
        got += chunk.length;
        if (got > MAX_BYTES) throw new Error('The download is far bigger than expected. Nothing was installed.');
        hash.update(chunk);
        if (!out.write(chunk)) await new Promise(res => out.once('drain', res));
        if (rel.size && this.o.now() - lastPush > 500) { lastPush = this.o.now(); this.set({ progress: Math.min(99, Math.floor(got * 100 / rel.size)) }); }
      }
      await new Promise((res, rej) => out.end(err => err ? rej(err) : res()));
    } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
    if (hash.digest('hex') !== want) { fs.rmSync(part, { force: true }); throw new Error('The download did not match its checksum, so it was deleted. Nothing was installed.'); }
    fs.renameSync(part, file);
    return file;
  }

  // Hand the setup program to the Task Scheduler. It stops this service, upgrades, and starts it again.
  async launch(exe) {
    const log = path.join(this.dir, 'setup.log');
    const cmd = path.join(this.dir, 'install-update.cmd');
    fs.writeFileSync(cmd, updateScript(exe, log));
    const sch = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe');
    await run(sch, ['/Create', '/TN', TASK, '/TR', `"${cmd}"`, '/SC', 'ONCE', '/ST', '00:00', '/RU', 'SYSTEM', '/RL', 'HIGHEST', '/F'], { windowsHide: true });
    await run(sch, ['/Run', '/TN', TASK], { windowsHide: true });
  }

  // Download, check and install the newest version. why: 'button' or 'automatic'.
  async install(why = 'button') {
    if (!this.canInstall()) throw new Error('Updates can only be installed here when the console was installed with the setup program. Download the new setup file instead.');
    if (['downloading', 'installing'].includes(this.state.phase)) throw new Error('An update is already being installed.');
    await this.check();
    const rel = this.release;
    if (!this.state.available || !rel) throw new Error(this.state.error || `You already have the newest version (${brand.VERSION}).`);
    this.set({ phase: 'downloading', progress: 0, error: null });
    this.o.log?.(`Downloading version ${rel.version} (${why === 'automatic' ? 'automatic update' : 'Install update'}).`);
    try {
      const exe = await this.download(rel);
      this.set({ phase: 'installing', progress: 100 });
      fs.writeFileSync(path.join(this.dir, 'pending.json'), JSON.stringify({ from: brand.VERSION, to: rel.version, at: this.o.now(), why }));
      this.o.log?.(`Installing version ${rel.version}. The console restarts in about a minute.`);
      await this.launch(exe);
    } catch (e) {
      const msg = e.stderr ? String(e.stderr).trim() || e.message : e.message;
      this.set({ phase: 'idle', progress: 0, error: msg });
      this.o.log?.('Update failed: ' + msg);
      throw new Error(msg);
    }
    return this.view();
  }

  // After a restart: say whether the update that was being installed worked.
  afterRestart() {
    const f = path.join(this.dir, 'pending.json');
    let p; try { p = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
    fs.rmSync(f, { force: true });
    const ok = p.to === brand.VERSION;
    this.o.log?.(ok ? `Updated from version ${p.from} to ${p.to}.` : `The update to version ${p.to} did not finish; still on ${brand.VERSION}. See ${path.join(this.dir, 'setup.log')}.`);
    return { ...p, ok };
  }

  // Automatic installs: only in the chosen hour, and not while a camera is recording.
  async tick() {
    const s = this.o.getSettings();
    if (!s.auto || !s.check || !this.state.available || !this.canInstall() || this.state.phase !== 'idle') return false;
    if (new Date(this.o.now()).getHours() !== s.hour) return false;
    if (this.o.busy?.()) return false; // try again in a few minutes
    if (this.failedFor === this.state.latest) return false; // one automatic try per version
    try { await this.install('automatic'); return true; } catch { this.failedFor = this.state.latest; return false; }
  }

  start() {
    const checkSoon = () => { if (this.o.getSettings().check) this.check(); };
    this.timers.push(setTimeout(checkSoon, 60000));
    this.timers.push(setInterval(checkSoon, 6 * 3600000));
    this.timers.push(setInterval(() => this.tick(), 5 * 60000));
    for (const t of this.timers) t.unref?.();
  }
  stop() { for (const t of this.timers) { clearTimeout(t); clearInterval(t); } this.timers = []; }
}
