import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripUrlPassword, buildExport, readExport, planImport, seal, open } from '../server/transfer.js';
import { cleanLayout, arrange, COLS } from '../server/layout.js';

const cam = (id, name, extra = {}) => ({
  id, name, active: true, detectUrl: `rtsp://admin:s3cret@192.168.1.${id.slice(-1)}/sub`, recordUrl: `rtsp://admin:s3cret@192.168.1.${id.slice(-1)}/main`,
  user: 'admin', pass: 'pw-' + id,
  motion: { zones: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, { pts: [[0.1, 0.1], [0.5, 0.1], [0.3, 0.6]], x: 0.1, y: 0.1, w: 0.4, h: 0.5 }], gain: 37 },
  alerts: { enabled: true, actions: [{ when: 'alert', type: 'email' }] }, rec: { mode: 'alert', buffer: 20 }, ai: { on: true, known: ['family'] }, ...extra,
});
const cams = [cam('cam-0000000a', 'Front'), cam('cam-0000000b', 'Back')];
const layout = { locked: true, tiles: { 'cam-0000000a': { x: 0, y: 0, w: 24, h: 14 }, 'cam-0000000b': { x: 24, y: 0, w: 24, h: 14 } } };

test('passwords are taken out of addresses but the user name stays', () => {
  assert.equal(stripUrlPassword('rtsp://admin:pa:ss@10.0.0.5:554/x?y=1'), 'rtsp://admin@10.0.0.5:554/x?y=1');
  assert.equal(stripUrlPassword('rtsp://10.0.0.5/x'), 'rtsp://10.0.0.5/x');
  assert.equal(stripUrlPassword('http://cam/snap.jpg?user=a@b'), 'http://cam/snap.jpg?user=a@b', 'an @ after the host is not a login');
});

test('export without passwords keeps every setting and zone but no password anywhere', () => {
  const f = buildExport(cams, layout, { passwords: false });
  const text = JSON.stringify(f);
  assert.ok(!text.includes('s3cret') && !text.includes('pw-cam'), 'no camera password in the file');
  assert.equal(f.passwords, 'none'); assert.equal(f.secrets, undefined);
  assert.deepEqual(f.cameras[0].motion.zones, cams[0].motion.zones, 'boxes and shapes come along');
  assert.deepEqual(f.cameras[0].alerts, cams[0].alerts); assert.deepEqual(f.layout, layout);
  assert.equal(f.cameras[0].detectUrl, 'rtsp://admin@192.168.1.a/sub');
  const r = readExport(JSON.parse(text));
  assert.equal(r.passwords, 'none'); assert.equal(r.cameras.length, 2);
});

test('passwords are only included locked with a file password', () => {
  assert.throws(() => buildExport(cams, layout, { passwords: true, filePassword: 'short' }), /at least 8/);
  const f = JSON.parse(JSON.stringify(buildExport(cams, layout, { passwords: true, filePassword: 'correct horse' })));
  assert.equal(f.passwords, 'locked');
  assert.ok(!JSON.stringify(f).includes('s3cret'), 'still no plain password in the file');
  assert.throws(() => readExport(f, 'wrong one!'), /Wrong file password/);
  const r = readExport(f, 'correct horse');
  assert.equal(r.passwords, 'unlocked');
  assert.equal(r.cameras[1].pass, 'pw-cam-0000000b'); assert.equal(r.cameras[1].recordUrl, cams[1].recordUrl);
  const skip = readExport(f, '');
  assert.equal(skip.passwords, 'skipped'); assert.equal(skip.cameras[0].pass, '');
});

test('a changed file is refused, not half-read', () => {
  const box = seal({ a: 1 }, 'file password');
  assert.deepEqual(open(box, 'file password'), { a: 1 });
  const bad = { ...box, data: Buffer.from('x' + Buffer.from(box.data, 'base64').toString('binary'), 'binary').toString('base64') };
  assert.equal(open(bad, 'file password'), null);
  assert.throws(() => readExport({ type: 'something-else', cameras: [] }), /isn't a Camera Console camera list/);
  assert.throws(() => readExport({ type: 'camera-console-cameras', fileVersion: 99, cameras: [] }), /newer version/);
});

test('import replaces a camera with the same name, keeps its password, and adds the rest', () => {
  const here = [{ ...cam('cam-11111111', 'front'), pass: 'local', detectUrl: 'rtsp://admin:local@192.168.1.a/sub' }];
  const inc = readExport(JSON.parse(JSON.stringify(buildExport(cams, layout)))).cameras;
  let n = 0; const newId = () => 'cam-ffffff0' + n++;
  const plan = planImport(inc, here, { replace: true, newId });
  assert.equal(plan[0].target.id, 'cam-11111111'); assert.equal(plan[0].id, 'cam-11111111');
  assert.equal(plan[0].incoming.pass, 'local'); assert.equal(plan[0].incoming.detectUrl, 'rtsp://admin:local@192.168.1.a/sub');
  assert.equal(plan[1].target, null); assert.equal(plan[1].id, 'cam-0000000b', 'id from the other computer kept when free');
  const all = planImport(inc, here, { replace: false, newId });
  assert.ok(all.every(p => !p.target)); assert.equal(new Set(all.map(p => p.id)).size, 2);
  const clash = planImport(inc, [cam('cam-0000000a', 'Garage')], { replace: true, newId });
  assert.notEqual(clash[0].id, 'cam-0000000a', 'an id in use gets a new one');
});

test('layout: tiles are kept inside the wall and only for cameras that exist', () => {
  const l = cleanLayout({ locked: true, tiles: { 'cam-1': { x: 46, y: -3, w: 10, h: 2 }, 'cam-gone': { x: 0, y: 0, w: 12, h: 8 }, '../x': {} } }, ['cam-1']);
  assert.deepEqual(l, { locked: true, tiles: { 'cam-1': { x: COLS - 10, y: 0, w: 10, h: 3 } } });
  assert.equal(cleanLayout({ locked: 'yes' }).locked, false);
  const a = arrange(['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(a.a, { x: 0, y: 0, w: 16, h: 10 }); assert.deepEqual(a.d, { x: 0, y: 10, w: 16, h: 10 });
});
