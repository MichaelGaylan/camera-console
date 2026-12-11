import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queryClips, keepClips, removeClips, expiredClips, cleanIds } from '../server/clips.js';

const DAY = 86400000, NOW = Date.UTC(2026, 11, 11, 15);
// 130 clips, newest first, alternating between two cameras, one every 10 minutes.
const make = () => Array.from({ length: 130 }, (_, i) => ({
  id: 'c' + i, cam: i % 2 ? 'back' : 'front', name: i % 2 ? 'Back Yard' : 'Front Porch', start: NOW - i * 600000, dur: 30, why: i % 5 ? 'motion' : 'alert',
}));

test('pages hold the newest clips first and count the pages', () => {
  const r = queryClips(make(), { per: 60 });
  assert.equal(r.total, 130); assert.equal(r.pages, 3); assert.equal(r.page, 1); assert.equal(r.items[0].id, 'c0'); assert.equal(r.items.length, 60);
  const last = queryClips(make(), { per: 60, page: 3 });
  assert.equal(last.items.length, 10); assert.equal(last.items.at(-1).id, 'c129');
  assert.equal(queryClips(make(), { per: 60, page: 99 }).page, 3, 'a page past the end shows the last page');
  assert.equal(queryClips([], {}).pages, 1, 'an empty list is still page 1 of 1');
});

test('filters by camera, words, time range and kept', () => {
  const list = make();
  assert.equal(queryClips(list, { cam: 'back' }).total, 65);
  assert.equal(queryClips(list, { q: 'porch alert' }).total, 13, 'every word must match');
  assert.equal(queryClips(list, { q: 'BACK' }).total, 65, 'not case sensitive');
  assert.equal(queryClips(list, { from: NOW - 3600000 + 1, to: NOW + 1 }).total, 6, 'last hour');
  keepClips(list, ['c3', 'c4'], true);
  assert.equal(queryClips(list, { kept: '1' }).total, 2);
  assert.equal(queryClips(list, {}).all, 130);
});

test('keep, un-keep and delete several clips', () => {
  const list = make();
  assert.equal(keepClips(list, ['c1', 'nope'], true), 1); assert.equal(list[1].keep, true);
  keepClips(list, ['c1'], false); assert.equal('keep' in list[1], false);
  const gone = removeClips(list, ['c0', 'c5', 'nope']);
  assert.deepEqual(gone.map(c => c.id).sort(), ['c0', 'c5']); assert.equal(list.length, 128);
});

test('automatic cleanup skips clips marked Keep', () => {
  const list = [{ id: 'old', start: NOW - 40 * DAY }, { id: 'oldKept', start: NOW - 40 * DAY, keep: true }, { id: 'new', start: NOW - DAY }];
  assert.deepEqual(expiredClips(list, 30, NOW), ['old']);
});

test('ids from the page are limited and turned into text', () => {
  assert.deepEqual(cleanIds(['a', 2]), ['a', '2']); assert.deepEqual(cleanIds('a'), []); assert.equal(cleanIds(Array(5000).fill('x')).length, 1000);
});
