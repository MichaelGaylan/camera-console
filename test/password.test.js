// CAM-083: the console password must keep working after signing out, saving Settings,
// restarting (an upgrade or update restarts the service the same way) and a page left open.
// Runs the real server, as the page talks to it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resetPassword } from '../server/reset-password.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-login-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const URL0 = `http://127.0.0.1:${PORT}`;
// No update checks (no internet in tests).
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ updates: { check: false, auto: false, hour: 3 } }));

let proc;
async function start() {
  proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env: { ...process.env, CC_DATA: DATA, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { await fetch(URL0 + '/api/session'); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('console did not start');
}
async function stop() {
  if (!proc || proc.exitCode !== null) return;
  const done = new Promise(r => proc.once('exit', r)); proc.kill(); await done;
}
const restart = async () => { await stop(); await start(); };

async function call(method, url, body, cookie) {
  const r = await fetch(URL0 + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, body: j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const login = pw => call('POST', '/api/login', { password: pw });
async function signedIn(pw) { const r = await login(pw); assert.equal(r.status, 200, `sign in with "${pw}": ${r.body.error}`); return r.cookie; }
// What the Settings window's Save sends when the password boxes are left empty.
const settingsBody = extra => ({ retentionDays: 14, ffmpeg: 'ffmpeg', general: { name: 'Home' }, ...extra });

before(start);
after(stop);

test('choose a password, sign out, sign back in with the same password', async () => {
  const s = await call('POST', '/api/setup', { password: 'Driveway 2026' });
  assert.equal(s.status, 200);
  const out = await call('POST', '/api/logout', null, s.cookie);
  assert.equal(out.status, 200);
  assert.equal((await call('GET', '/api/session', null, s.cookie)).body.signedIn, false);
  await signedIn('Driveway 2026');
});

test('a wrong password is refused and noted in the Log (without the password)', async () => {
  const r = await login('driveway 2026');
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'Wrong password.');
  const ev = (await call('GET', '/api/events', null, await signedIn('Driveway 2026'))).body;
  const line = ev.find(e => /Sign-in refused/.test(e.text));
  assert.ok(line, 'refused sign-in is in the Log');
  assert.ok(!/driveway/i.test(JSON.stringify(ev)), 'the Log never holds a password');
});

test('spaces copied along at the start or end do not matter', async () => {
  await signedIn(' Driveway 2026\n');
});

test('saving Settings with the password boxes empty keeps the password', async () => {
  const c = await signedIn('Driveway 2026');
  assert.equal((await call('PUT', '/api/settings', settingsBody(), c)).status, 200);
  // Older pages sent the boxes even when empty.
  assert.equal((await call('PUT', '/api/settings', settingsBody({ oldPassword: '', newPassword: '' }), c)).status, 200);
  await call('POST', '/api/logout', null, c);
  await signedIn('Driveway 2026');
});

test('a new password typed differently twice is refused, and nothing is saved', async () => {
  const c = await signedIn('Driveway 2026');
  const r = await call('PUT', '/api/settings', settingsBody({ retentionDays: 99, oldPassword: 'Driveway 2026', newPassword: 'Backyard 2026', newPassword2: 'Backyard 2O26' }), c);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /don't match/);
  assert.equal((await call('GET', '/api/settings', null, c)).body.retentionDays, 14);
  await signedIn('Driveway 2026');
});

test('a wrong current password in Settings says so without signing you out', async () => {
  const c = await signedIn('Driveway 2026');
  const r = await call('PUT', '/api/settings', settingsBody({ oldPassword: 'nope', newPassword: 'Backyard 2026', newPassword2: 'Backyard 2026' }), c);
  assert.equal(r.status, 400); // 401 made the page jump to Sign in
  assert.equal((await call('GET', '/api/session', null, c)).body.signedIn, true);
  await signedIn('Driveway 2026');
});

test('the password survives a restart (what an upgrade or update does)', async () => {
  await restart();
  await signedIn('Driveway 2026');
  const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8'));
  assert.ok(cfg.password?.hash && !JSON.stringify(cfg).includes('Driveway'), 'only the hash is kept');
});

test('changing the password works, before and after a restart', async () => {
  const c = await signedIn('Driveway 2026');
  const r = await call('PUT', '/api/settings', settingsBody({ oldPassword: 'Driveway 2026', newPassword: 'Backyard 2026', newPassword2: 'Backyard 2026' }), c);
  assert.equal(r.status, 200);
  assert.equal((await login('Driveway 2026')).status, 401);
  await signedIn('Backyard 2026');
  await restart();
  await signedIn('Backyard 2026');
});

test('after Reset console password, a page left open is told to choose a new password', async () => {
  await stop(); resetPassword(DATA); await start();
  const r = await login('Backyard 2026');
  assert.equal(r.status, 409);
  assert.equal(r.body.needsSetup, true);
  assert.equal((await call('POST', '/api/setup', { password: 'Garage 2026' })).status, 200);
  await restart();
  await signedIn('Garage 2026');
});
