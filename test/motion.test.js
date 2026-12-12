import test from 'node:test';
import assert from 'node:assert/strict';
import { SW, SH, buildMask, detect, inZone, cleanZone } from '../server/motion.js';

const frame = (box) => { const g = new Uint8Array(SW * SH).fill(100); if (box) for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) g[y * SW + x] = 0; return g; };
const m = { detector: 'two', min: 10, max: 45, gain: 37, suppress: false };

test('no change gives level 0', () => {
  const st = {}, mask = buildMask([]);
  detect(st, frame(), m, mask);
  assert.equal(detect(st, frame(), m, mask).level, 0);
});
test('motion outside the zones is ignored', () => {
  const st = {}, mask = buildMask([{ x: 0, y: 0, w: 0.3, h: 0.3 }]);
  detect(st, frame(), m, mask);
  assert.equal(detect(st, frame({ x: 60, y: 30, w: 10, h: 10 }), m, mask).level, 0);
});
test('motion inside a zone is counted', () => {
  const st = {}, mask = buildMask([{ x: 0, y: 0, w: 0.5, h: 0.5 }]);
  detect(st, frame(), m, mask);
  assert.ok(detect(st, frame({ x: 5, y: 5, w: 6, h: 10 }), m, mask).level > 10);
});
test('a whole-picture change reaches the top of the scale', () => {
  const st = {}, mask = buildMask([]);
  detect(st, frame(), m, mask);
  assert.equal(detect(st, new Uint8Array(SW * SH).fill(0), m, mask).level, 100);
});

// CAM-089: odd-shaped zones.
const tri = cleanZone({ pts: [[0, 0], [1, 0], [0, 1]] }); // top-left half of the picture
test('a shape zone keeps its points and gets the box around them', () => {
  assert.deepEqual(tri, { pts: [[0, 0], [1, 0], [0, 1]], x: 0, y: 0, w: 1, h: 1 });
  assert.ok(inZone(tri, 0.2, 0.2));
  assert.ok(!inZone(tri, 0.8, 0.8));
});
test('motion inside a shape counts, motion beside it in the same box does not', () => {
  const mask = buildMask([tri]);
  let st = {}; detect(st, frame(), m, mask);
  assert.ok(detect(st, frame({ x: 5, y: 5, w: 10, h: 8 }), m, mask).level > 0);
  st = {}; detect(st, frame(), m, mask);
  assert.equal(detect(st, frame({ x: 65, y: 35, w: 10, h: 8 }), m, mask).level, 0);
});
test('cleanZone tidies bad input', () => {
  assert.deepEqual(cleanZone({ x: -1, y: 2, w: 'a', h: 0.5 }), { x: 0, y: 1, w: 0, h: 0.5 });
  assert.deepEqual(cleanZone({ pts: [[0, 0], [1, 1]] , x: 0.1, y: 0.1, w: 0.2, h: 0.2 }), { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }); // 2 points is not a shape
  assert.equal(cleanZone({ pts: Array.from({ length: 60 }, (_, i) => [i / 60, (i % 2)]) }).pts.length, 40);
});
