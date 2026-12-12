import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSchedule, due, current, withAction, scheduleDefaults } from '../server/schedule.js';

const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime(); // local time, like the camera PC
// 2026-12-14 is a Monday (day 1).

test('cleanSchedule keeps good lines and drops bad ones', () => {
  const s = cleanSchedule({ on: true, items: [
    { days: [1, 1, 9, 3], time: '7:05', act: 'off' },
    { time: '25:00', act: 'on' }, { time: '08:00', act: 'explode' }, { days: [0], time: '23:59', act: 'alerts-on' },
  ] });
  assert.deepEqual(s, { on: true, items: [{ days: [1, 3], time: '07:05', act: 'off' }, { days: [0], time: '23:59', act: 'alerts-on' }] });
  assert.deepEqual(cleanSchedule(undefined, s), s, 'nothing sent keeps what was there');
  assert.deepEqual(cleanSchedule({ on: false }, s).items, s.items);
  assert.equal(cleanSchedule({ items: new Array(80).fill({ time: '01:00', act: 'on' }) }).items.length, 50);
  assert.deepEqual(scheduleDefaults(), { on: false, items: [] });
});

test('due finds the lines whose time falls in the window, on the right days only', () => {
  const items = [{ days: [1], time: '22:00', act: 'alerts-on' }, { days: [2], time: '22:00', act: 'alerts-off' }, { days: [0, 1, 2, 3, 4, 5, 6], time: '07:00', act: 'rec-motion' }];
  assert.deepEqual(due(items, at(2026, 12, 14, 21, 59, 50), at(2026, 12, 14, 22, 0)).map(x => x.act), ['alerts-on']);
  assert.deepEqual(due(items, at(2026, 12, 14, 22, 0), at(2026, 12, 14, 22, 1)), [], 'a time already passed is not run twice');
  // Across midnight, oldest first.
  assert.deepEqual(due(items, at(2026, 12, 14, 21, 0), at(2026, 12, 15, 23, 0)).map(x => x.act), ['alerts-on', 'rec-motion', 'alerts-off']);
});

test('current gives the latest line for each setting', () => {
  const items = [
    { days: [0, 1, 2, 3, 4, 5, 6], time: '08:00', act: 'alerts-off' },
    { days: [0, 1, 2, 3, 4, 5, 6], time: '22:00', act: 'alerts-on' },
    { days: [1], time: '09:00', act: 'rec-continuous' },
    { days: [5], time: '09:00', act: 'rec-alert' },
  ];
  assert.deepEqual(current(items, at(2026, 12, 14, 12, 0)), ['alerts-off', 'rec-continuous']); // Monday noon
  assert.deepEqual(current(items, at(2026, 12, 14, 7, 0)), ['rec-alert', 'alerts-on']); // before Monday's lines: last Friday + Sunday night
  assert.deepEqual(current([], Date.now()), []);
});

test('withAction changes only what the line says, and nothing when already so', () => {
  const cfg = { active: true, rec: { mode: 'alert', max: 900 }, alerts: { enabled: true, interval: 180 } };
  assert.equal(withAction(cfg, 'on'), null);
  assert.equal(withAction(cfg, 'off').active, false);
  const r = withAction(cfg, 'rec-off'); assert.equal(r.rec.mode, 'none'); assert.equal(r.rec.max, 900); assert.equal(cfg.rec.mode, 'alert', 'original untouched');
  assert.equal(withAction(cfg, 'alerts-off').alerts.enabled, false);
  assert.equal(withAction(cfg, 'alerts-on'), null);
  assert.equal(withAction(cfg, 'nope'), null);
});
