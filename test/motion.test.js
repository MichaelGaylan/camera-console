import test from 'node:test';
import assert from 'node:assert/strict';
import { SW, SH, buildMask, detect } from '../server/motion.js';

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
