import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Updater, newer, parseVersion, readRelease, parseSum, cleanUpdates, updateDefaults, updateScript } from '../server/updates.js';
import * as brand from '../server/brand.js';

const bump = v => { const [a, b, c] = parseVersion(v); return `${a}.${b + 1}.${c}`; };
const NEXT = bump(brand.VERSION);
const exeBytes = Buffer.from('pretend setup program ' + NEXT);
const sha = crypto.createHash('sha256').update(exeBytes).digest('hex');
const release = (over = {}) => ({
  tag_name: 'v' + NEXT, body: 'New things\n\n**To install or upgrade:** download it', html_url: 'https://github.com/x/y/releases/tag/v' + NEXT,
  assets: [{ name: `CameraConsole-Setup-${NEXT}.exe`, size: exeBytes.length, digest: 'sha256:' + sha,
    browser_download_url: `https://github.com/x/y/releases/download/v${NEXT}/CameraConsole-Setup-${NEXT}.exe` }],
  ...over,
});
// A pretend fetch: the release answer, then the file.
function fakeFetch(rel, body = exeBytes) {
  return async url => /releases\/latest/.test(url)
    ? { ok: true, status: 200, json: async () => rel }
    : { ok: true, status: 200, body: (async function* () { yield body.subarray(0, 5); yield body.subarray(5); })() };
}
function makeUpdater(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-upd-'));
  const svc = path.join(dir, 'service'); fs.mkdirSync(svc); fs.writeFileSync(path.join(svc, 'service.exe'), '');
  const logs = [], launched = [];
  const settings = { ...updateDefaults() };
  const u = new Updater({ dataDir: path.join(dir, 'data'), serviceDir: svc, platform: 'win32', fetch: fakeFetch(release()),
    getSettings: () => settings, log: t => logs.push(t), ...over });
  u.launch = async exe => { launched.push(exe); };
  return { u, dir, logs, launched, settings };
}

test('versions compare by number, not as text', () => {
  assert.ok(newer('0.10.0', '0.9.1'));
  assert.ok(newer('v1.0.0', '0.99.99'));
  assert.ok(!newer('0.10.0', '0.10.0'));
  assert.ok(!newer('0.9.9', '0.10.0'));
  assert.ok(!newer('garbage', '0.1.0'));
});

test('a release is used only with a matching setup file from GitHub', () => {
  const r = readRelease(release());
  assert.equal(r.version, NEXT); assert.equal(r.sha256, sha); assert.equal(r.notes, 'New things');
  assert.equal(readRelease(release({ assets: [] })), null, 'no setup file');
  assert.equal(readRelease(release({ tag_name: 'latest' })), null, 'not a version');
  const evil = release(); evil.assets[0].browser_download_url = 'https://evil.example/CameraConsole-Setup.exe';
  assert.equal(readRelease(evil), null, 'downloads only from GitHub');
  const plain = release(); plain.assets[0].browser_download_url = plain.assets[0].browser_download_url.replace('https', 'http');
  assert.equal(readRelease(plain), null, 'https only');
  const wrongName = release(); wrongName.assets[0].name = 'CameraConsole-Setup-0.0.1.exe';
  assert.equal(readRelease(wrongName), null, 'file name must match the version');
});

test('checksum file lines are read', () => {
  assert.equal(parseSum(`${sha}  CameraConsole-Setup.exe\n`), sha);
  assert.equal(parseSum('nope'), null);
});

test('settings are checked', () => {
  assert.deepEqual(cleanUpdates({ check: false, auto: 'yes', hour: 30 }), { check: false, auto: true, hour: 3 });
  assert.deepEqual(cleanUpdates({ hour: '22' }, { check: true, auto: false, hour: 3, feed: 'x' }), { check: true, auto: false, hour: 22, feed: 'x' });
});

test('check finds a newer version and logs it once', async () => {
  const { u, logs } = makeUpdater();
  const v = await u.check(); await u.check();
  assert.equal(v.available, true); assert.equal(v.latest, NEXT); assert.equal(v.release.version, NEXT);
  assert.equal(logs.filter(l => l.startsWith('Update available')).length, 1);
});

test('the same version is not offered', async () => {
  const { u } = makeUpdater({ fetch: fakeFetch(release({ tag_name: 'v' + brand.VERSION, assets: [{ ...release().assets[0], name: `CameraConsole-Setup-${brand.VERSION}.exe` }] })) });
  const v = await u.check();
  assert.equal(v.available, false); assert.equal(v.error, null);
});

test('a failed check says why and never throws', async () => {
  const { u } = makeUpdater({ fetch: async () => ({ ok: false, status: 404 }) });
  assert.match((await u.check()).error, /No releases/);
  const { u: u2 } = makeUpdater({ fetch: async () => { throw new Error('offline'); } });
  assert.match((await u2.check()).error, /offline/);
});

test('install downloads, checks the checksum, and hands over to the setup program', async () => {
  const { u, launched, dir } = makeUpdater();
  const v = await u.install();
  assert.equal(v.phase, 'installing');
  assert.equal(launched.length, 1);
  assert.deepEqual(fs.readFileSync(launched[0]), exeBytes);
  const pending = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'updates', 'pending.json'), 'utf8'));
  assert.equal(pending.to, NEXT); assert.equal(pending.from, brand.VERSION);
});

test('a download that does not match its checksum is deleted and not installed', async () => {
  const { u, launched, dir } = makeUpdater({ fetch: fakeFetch(release(), Buffer.from('tampered')) });
  await assert.rejects(u.install(), /checksum/);
  assert.equal(launched.length, 0);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'data', 'updates')), []);
  assert.equal(u.state.phase, 'idle');
});

test('a release without any checksum is refused', async () => {
  const rel = release(); delete rel.assets[0].digest;
  const { u, launched } = makeUpdater({ fetch: fakeFetch(rel) });
  await assert.rejects(u.install(), /no checksum/);
  assert.equal(launched.length, 0);
});

test('a .sha256 file next to the setup file works when GitHub gives no digest', async () => {
  const rel = release(); delete rel.assets[0].digest;
  rel.assets.push({ name: rel.assets[0].name + '.sha256', browser_download_url: rel.assets[0].browser_download_url + '.sha256' });
  const base = fakeFetch(rel);
  const fetch = async url => url.endsWith('.sha256') ? { ok: true, status: 200, text: async () => `${sha}  x.exe` } : base(url);
  const { u, launched } = makeUpdater({ fetch });
  await u.install();
  assert.equal(launched.length, 1);
});

test('installing needs the Windows service from setup', async () => {
  const { u } = makeUpdater({ platform: 'linux' });
  assert.equal(u.canInstall(), false);
  await assert.rejects(u.install(), /setup program/);
});

test('automatic installs wait for the chosen hour and for recordings to finish', async () => {
  let hour = 2, recording = false;
  const { u, launched, settings } = makeUpdater({ now: () => new Date(2026, 11, 12, hour, 15).getTime(), busy: () => recording });
  await u.check();
  assert.equal(await u.tick(), false, 'not the chosen hour (3)');
  hour = 3; recording = true;
  assert.equal(await u.tick(), false, 'a camera is recording');
  recording = false; settings.auto = false;
  assert.equal(await u.tick(), false, 'automatic installs are off');
  settings.auto = true;
  assert.equal(await u.tick(), true);
  assert.equal(launched.length, 1);
});

test('after the restart, the log says whether the update worked', () => {
  const { u, logs, dir } = makeUpdater();
  fs.mkdirSync(path.join(dir, 'data', 'updates'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data', 'updates', 'pending.json'), JSON.stringify({ from: '0.0.1', to: brand.VERSION }));
  assert.equal(u.afterRestart().ok, true);
  assert.match(logs.at(-1), /Updated from version 0\.0\.1/);
  assert.equal(u.afterRestart(), null, 'said only once');
  fs.writeFileSync(path.join(dir, 'data', 'updates', 'pending.json'), JSON.stringify({ from: brand.VERSION, to: NEXT }));
  assert.equal(u.afterRestart().ok, false);
  assert.match(logs.at(-1), /did not finish/);
});

test('the scheduled script runs setup quietly and removes its task', () => {
  const s = updateScript('C:\\CameraConsole\\data\\updates\\CameraConsole-Setup-1.0.0.exe', 'C:\\CameraConsole\\data\\updates\\setup.log');
  assert.match(s, /\/VERYSILENT \/SUPPRESSMSGBOXES \/NORESTART/);
  assert.match(s, /schtasks \/Delete \/TN "CameraConsole update" \/F/);
});
