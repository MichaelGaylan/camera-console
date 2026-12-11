import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanGlobal, withGlobalDefaults, parseTrusted, isTrusted, compose, fill } from '../server/settings.js';

// store.js reads CC_DATA when it loads, so set it first.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-set-'));
process.env.CC_DATA = path.join(tmp, 'data');
const store = await import('../server/store.js');
const storage = await import('../server/storage.js');

const prev = () => withGlobalDefaults();
const ok = () => {};

test('a bad folder is refused with a plain message; a good one is saved', () => {
  assert.throws(() => cleanGlobal({ storage: { mediaDir: 'Media' } }, prev(), { writable: ok }), /full folder path/);
  assert.throws(() => cleanGlobal({ storage: { mediaDir: 'E:\\Media' } }, prev(), { writable: () => { const e = new Error('x'); e.code = 'EACCES'; throw e; } }), /can't write.*EACCES/);
  const g = cleanGlobal({ storage: { mediaDir: 'E:\\Webserver\\Media', maxGB: '500' } }, prev(), { writable: ok, defaultMediaDir: 'C:\\CameraConsole\\data\\clips' });
  assert.equal(g.storage.mediaDir, 'E:\\Webserver\\Media'); assert.equal(g.storage.maxGB, 500);
  assert.deepEqual(g.storage.oldDirs, ['C:\\CameraConsole\\data\\clips'], 'the old folder is remembered so its clips still play');
});

test('the archive folder must be outside the recordings folder', () => {
  const dir = path.join(tmp, 'media');
  assert.throws(() => cleanGlobal({ storage: { mediaDir: dir, archiveDir: path.join(dir, 'archive') } }, prev(), { writable: ok }), /outside the recordings folder/);
  assert.doesNotThrow(() => cleanGlobal({ storage: { mediaDir: dir, archiveDir: path.join(tmp, 'archive') } }, prev(), { writable: ok }));
});

test('other values are clamped or fall back', () => {
  const g = cleanGlobal({ conn: { freezeSec: 1, offlineAfter: 'x', email: 'yes' }, colors: { motion: 'red', zone: '#00FF00' },
    messages: { emailSubject: '', link: 'javascript:alert(1)' }, logging: { keepDays: 0, maxKB: 10 } }, prev());
  assert.equal(g.conn.freezeSec, 5); assert.equal(g.conn.offlineAfter, 60); assert.equal(g.conn.email, false);
  assert.equal(g.colors.motion, '#ff3b3b'); assert.equal(g.colors.zone, '#00ff00');
  assert.equal(g.messages.emailSubject, '[CAMERA]: [EVENT]'); assert.equal(g.messages.link, '');
  assert.equal(g.logging.keepDays, 1); assert.equal(g.logging.maxKB, 50);
});

test('trusted addresses: exact, wildcard, range and localhost', () => {
  const req = ip => ({ socket: { remoteAddress: ip } });
  const list = 'localhost, 192.168.1.20 10.0.0.*, 172.16.5.0/24';
  assert.ok(isTrusted(req('::1'), list)); assert.ok(isTrusted(req('127.0.0.1'), list));
  assert.ok(isTrusted(req('::ffff:192.168.1.20'), list)); assert.ok(!isTrusted(req('192.168.1.21'), list));
  assert.ok(isTrusted(req('10.0.0.77'), list)); assert.ok(!isTrusted(req('10.0.1.77'), list));
  assert.ok(isTrusted(req('172.16.5.200'), list)); assert.ok(!isTrusted(req('172.16.6.1'), list));
  assert.ok(!isTrusted(req('192.168.1.20'), ''));
  for (const bad of ['*', '*.*.*.*', '10.*.*.*', '0.0.0.0/0', '10.0.0.0/8', 'example.com', '192.168.1.300'])
    assert.throws(() => parseTrusted(bad), /Trusted addresses/, bad);
});

test('message templates fill in the tags, including iSpy\'s [OBJECTNAME]', () => {
  assert.equal(fill('[EVENT]: [OBJECTNAME] / [CAMERA] [NOPE]', { EVENT: 'Alert', CAMERA: 'Porch' }), 'Alert: Porch / Porch [NOPE]');
  const m = compose({ ...withGlobalDefaults().messages, emailSubject: '[SERVER] [CAMERA]\n[EVENT]', link: 'http://192.168.1.10:8080' },
    { EVENT: 'Camera offline', CAMERA: 'Drive', REASON: 'no picture for 60 s', at: Date.now() }, 'Home');
  assert.equal(m.email.title, 'Home Drive Camera offline', 'no line breaks in a subject');
  assert.match(m.email.text, /^Camera offline on Drive: no picture for 60 s\n.+\n\nhttp:\/\/192\.168\.1\.10:8080$/);
  assert.equal(m.push.click, 'http://192.168.1.10:8080');
});

test('the size limit deletes the oldest recordings but never kept ones', () => {
  const dir = path.join(store.DATA, 'clips', 'cam-a'); fs.mkdirSync(dir, { recursive: true });
  store.clips.length = 0;
  for (let i = 0; i < 4; i++) { // newest first, like clips.json
    fs.writeFileSync(path.join(dir, `c${i}.mp4`), Buffer.alloc(1000));
    store.clips.push({ id: 'c' + i, cam: 'cam-a', name: 'A', start: Date.now() - i * 1000, file: `cam-a/c${i}.mp4`, keep: i === 3 });
  }
  store.config.storage.maxGB = 2000 / 1024 ** 3; // room for two
  const n = storage.enforceLimit(() => {});
  assert.equal(n, 2); assert.deepEqual(store.clips.map(c => c.id), ['c0', 'c3']);
  store.config.storage.maxGB = 0;
});

test('kept recordings are copied to the archive folder once', async () => {
  const arch = path.join(tmp, 'archive'); store.config.storage.archiveDir = arch;
  store.clips.length = 0;
  fs.writeFileSync(path.join(store.DATA, 'clips', 'cam-a', 'k.mp4'), 'video');
  store.clips.push({ id: 'k', cam: 'cam-a', name: 'Front: Porch', start: new Date(2026, 11, 11, 9).getTime(), file: 'cam-a/k.mp4', keep: true },
    { id: 'n', cam: 'cam-a', name: 'A', start: Date.now(), file: 'cam-a/c0.mp4' });
  assert.equal(await storage.archiveKept(() => {}), 1);
  assert.equal(fs.readFileSync(path.join(arch, 'Front_ Porch', '2026-12-11', 'k.mp4'), 'utf8'), 'video');
  assert.equal(await storage.archiveKept(() => {}), 0, 'not copied twice');
});

test('clips are found in earlier recordings folders, and odd paths are refused', () => {
  const old = path.join(tmp, 'old'); fs.mkdirSync(path.join(old, 'cam-b'), { recursive: true });
  fs.writeFileSync(path.join(old, 'cam-b', 'x.mp4'), '');
  store.config.storage.oldDirs = [old];
  assert.equal(storage.clipPath('cam-b/x.mp4'), path.join(old, 'cam-b', 'x.mp4'));
  assert.equal(storage.clipPath('../config.json'), null); assert.equal(storage.clipPath('cam-b/../../x.mp4'), null);
});

test('the event log keeps only recent lines and stays under the size cap', () => {
  const now = Date.now(), f = store.EVENTS_FILE;
  const line = (t, text) => JSON.stringify({ t, cam: 'c', name: 'A', text });
  fs.writeFileSync(f, [line(now - 40 * 86400000, 'old'), ...Array.from({ length: 2000 }, (_, i) => line(now - 1000 + i, 'x'.repeat(40) + i))].join('\n') + '\n');
  Object.assign(store.config.logging, { keepDays: 30, maxKB: 50 });
  store.trimEvents(now);
  const kept = fs.readFileSync(f, 'utf8').trim().split('\n');
  assert.ok(fs.statSync(f).size <= 50 * 1024); assert.ok(!kept.some(l => l.includes('"old"')));
  assert.match(kept.at(-1), /x{40}1999/, 'the newest line is kept');
});
