import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionLog, motionFile } from '../server/motionlog.js';

test('keeps the highest level of each second (CAM-110)', () => {
  const m = new MotionLog(), t0 = 1_700_000_000_000;
  m.add(t0, 5); m.add(t0 + 300, 40.4); m.add(t0 + 900, 12);
  m.add(t0 + 2000, 77);
  assert.deepEqual(m.range(t0, 4), [40, 0, 77, 0], 'seconds with no reading are 0');
});
test('levels stay within 0..100', () => {
  const m = new MotionLog(), t0 = 1_700_000_000_000;
  m.add(t0, 250); m.add(t0 + 1000, -3); m.add(t0 + 2000, NaN);
  assert.deepEqual(m.range(t0, 3), [100, 0, 0]);
});
test('old seconds are dropped', () => {
  const m = new MotionLog(10), t0 = 1_700_000_000_000;
  for (let i = 0; i < 200; i++) m.add(t0 + i * 1000, 50);
  assert.ok(m.sec.size <= 71);
  assert.equal(m.range(t0, 1)[0], 0, 'too old');
  assert.equal(m.range(t0 + 199000, 1)[0], 50, 'recent kept');
});
test('saved file has the levels', () => {
  assert.deepEqual(JSON.parse(motionFile([1, 2, 3])), { v: 1, levels: [1, 2, 3] });
});
