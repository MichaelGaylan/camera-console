// Camera schedules (CAM-025), like iSpy's: at set times on set days, turn a camera on or off,
// change its recording mode, or turn its alerts on or off. Times are the camera computer's own clock.
// "Apply Schedule" puts each camera how its schedule says it should be right now.

// What each schedule line can do: [setting it changes, value].
export const ACTIONS = {
  'on': ['power', true], 'off': ['power', false],
  'rec-motion': ['rec', 'motion'], 'rec-alert': ['rec', 'alert'], 'rec-continuous': ['rec', 'continuous'], 'rec-off': ['rec', 'none'],
  'alerts-on': ['alerts', true], 'alerts-off': ['alerts', false],
};
export const ACTION_WORDS = {
  'on': 'Camera on', 'off': 'Camera off',
  'rec-motion': 'Record on motion', 'rec-alert': 'Record on alert', 'rec-continuous': 'Record continuously', 'rec-off': 'Recording off',
  'alerts-on': 'Alerts on', 'alerts-off': 'Alerts off',
};
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const MAX_ITEMS = 50;

export const scheduleDefaults = () => ({ on: false, items: [] });

function cleanItem(x) {
  if (!x || !ACTIONS[x.act]) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(x.time || '').trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  const days = Array.isArray(x.days) ? [...new Set(x.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : ALL_DAYS;
  return { days, time: m[1].padStart(2, '0') + ':' + m[2], act: x.act };
}
export function cleanSchedule(s, prev = scheduleDefaults()) {
  if (!s || typeof s !== 'object') return prev;
  return {
    on: typeof s.on === 'boolean' ? s.on : !!prev.on,
    items: Array.isArray(s.items) ? s.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean) : prev.items,
  };
}

// The moments (ms) an item happens between from (not included) and to (included), local time.
function times(item, from, to) {
  const [h, m] = item.time.split(':').map(Number), out = [];
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  for (; d.getTime() <= to; d.setDate(d.getDate() + 1)) {
    if (!item.days.includes(d.getDay())) continue;
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
    if (t > from && t <= to) out.push(t);
  }
  return out;
}

// Lines that come due between from and to, oldest first (several can be due after the PC sleeps).
export function due(items, from, to) {
  const out = [];
  for (const it of items) for (const t of times(it, from, to)) out.push({ t, act: it.act });
  return out.sort((a, b) => a.t - b.t);
}

// What the schedule says right now: for each setting, the line that came due most recently (last 7 days).
export function current(items, now) {
  const last = {};
  for (const { t, act } of due(items, now - 7 * 86400000, now)) last[ACTIONS[act][0]] = { t, act };
  return Object.values(last).sort((a, b) => a.t - b.t).map(x => x.act);
}

// A camera's settings after an action, or null when nothing would change.
export function withAction(cfg, act) {
  const [what, v] = ACTIONS[act] || [];
  if (what === 'power') return cfg.active === v ? null : { ...cfg, active: v };
  if (what === 'rec') return cfg.rec.mode === v ? null : { ...cfg, rec: { ...cfg.rec, mode: v } };
  if (what === 'alerts') return cfg.alerts.enabled === v ? null : { ...cfg, alerts: { ...cfg.alerts, enabled: v } };
  return null;
}
