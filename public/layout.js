// Camera wall layout (CAM-103-105): drag a camera tile to move it, drag its corner to resize
// it, then Save layout. Lock layout stops tiles moving by accident. Places are in grid units
// (the wall is 48 units wide on every screen), so a layout looks the same on any monitor.
// Phones show the cameras one under the other, in the saved order.
(() => {
const { $, $$, api, toast } = window.cc;
const COLS = 48, wide = matchMedia('(min-width:901px)');
let saved = { locked: false, tiles: {} }, draft = null, placed = {}, drag = null, noClick = false;
const grid = () => $('#grid');

const autoSize = n => { const per = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 6, w = COLS / per; return { w, h: Math.round(w * 9 / 16) + 1 }; };
const bottom = tiles => Object.values(tiles).reduce((m, t) => Math.max(m, t.y + t.h), 0);
// Every camera gets a place: its saved one, or the next free spot below the others.
function placeAll(ids, tiles) {
  const out = {}, missing = [];
  for (const id of ids) tiles[id] ? out[id] = { ...tiles[id] } : missing.push(id);
  if (missing.length) {
    const { w, h } = autoSize(ids.length), per = COLS / w, y0 = bottom(out);
    missing.forEach((id, i) => { out[id] = { x: (i % per) * w, y: y0 + Math.floor(i / per) * h, w, h }; });
  }
  return out;
}
const order = ids => [...ids].sort((a, b) => (placed[a].y - placed[b].y) || (placed[a].x - placed[b].x));
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// Tiles never sit on top of each other: any tile in the way of the one being moved or
// resized slides down below it (and that one pushes the next, and so on).
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function settle(tiles, firstId) {
  const out = { [firstId]: { ...tiles[firstId] } }, fixed = [out[firstId]];
  const rest = Object.keys(tiles).filter(id => id !== firstId).sort((a, b) => (tiles[a].y - tiles[b].y) || (tiles[a].x - tiles[b].x));
  for (const id of rest) {
    const t = { ...tiles[id] };
    for (let o = fixed.find(f => hit(f, t)); o; o = fixed.find(f => hit(f, t))) t.y = o.y + o.h;
    out[id] = t; fixed.push(t);
  }
  return out;
}
function put(tile, t) { for (const k of ['x', 'y', 'w', 'h']) tile.style.setProperty('--' + k, t[k]); }
function size() { const g = grid(); if (g.classList.contains('free')) g.style.setProperty('--u', (g.clientWidth / COLS) + 'px'); }
new ResizeObserver(size).observe(document.getElementById('grid'));

// Called after the wall is drawn (and when the layout changes).
function render() {
  const g = grid(), tiles = $$('#grid .tile'), ids = tiles.map(t => t.dataset.id);
  placed = placeAll(ids, draft || saved.tiles);
  // Keep the tiles in reading order, so Tab and phones follow the layout.
  order(ids).forEach(id => g.appendChild(tiles.find(t => t.dataset.id === id)));
  const free = wide.matches && tiles.length > 0;
  g.classList.toggle('free', free); g.classList.toggle('edit', free && !saved.locked);
  for (const t of tiles) {
    if (!t.querySelector('.rsz')) t.insertAdjacentHTML('beforeend', '<span class="rsz" title="Drag to resize" aria-hidden="true"></span>');
    put(t, placed[t.dataset.id]);
  }
  g.style.setProperty('--rows', bottom(placed)); size(); bar();
}

function bar() {
  const dirty = !!draft && !same(placeAll(Object.keys(placed), draft), placeAll(Object.keys(placed), saved.tiles)), locked = saved.locked;
  $('#lyBar').hidden = !wide.matches || !$('#grid .tile');
  $('#lySave').disabled = locked || !dirty; $('#lyArr').disabled = locked; $('#lyUndo').hidden = !dirty;
  $('#lyLock').textContent = locked ? 'Unlock layout' : 'Lock layout'; $('#lyLock').setAttribute('aria-pressed', locked);
  $('#lyState').textContent = locked ? '🔒 Layout locked' : dirty ? 'Layout changed, not saved' : 'Drag a camera to move it, or its corner to resize it';
  $('#lyState').classList.toggle('dirty', dirty && !locked);
}

async function save(locked, tiles) {
  try {
    saved = await api('/api/layout', { method: 'PUT', body: { locked, tiles } }); draft = null; render(); return true;
  } catch (e) { toast(e.message); return false; }
}
$('#lySave').onclick = async () => { if (await save(false, placed)) toast('Screen layout saved'); };
$('#lyLock').onclick = async () => {
  if (saved.locked) { if (await save(false, saved.tiles)) toast('Layout unlocked. Drag cameras to move them.'); }
  else if (await save(true, placed)) toast('Screen layout saved and locked');
};
$('#lyUndo').onclick = () => { draft = null; render(); toast('Back to the saved layout'); };
$('#lyArr').onclick = () => {
  const ids = order(Object.keys(placed)), { w, h } = autoSize(ids.length), per = COLS / w;
  draft = {}; ids.forEach((id, i) => { draft[id] = { x: (i % per) * w, y: Math.floor(i / per) * h, w, h }; });
  render();
};
wide.addEventListener('change', render);

// ---- Dragging ----
const g0 = document.getElementById('grid');
g0.addEventListener('pointerdown', e => {
  noClick = false;
  const tile = e.target.closest('.tile');
  if (!tile || saved.locked || !wide.matches || e.button !== 0) return;
  drag = { tile, id: tile.dataset.id, mode: e.target.closest('.rsz') ? 'size' : 'move', sx: e.clientX, sy: e.clientY, t0: { ...placed[tile.dataset.id] }, moved: false };
  tile.setPointerCapture(e.pointerId);
});
g0.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  if (!drag.moved) { drag.moved = true; drag.tile.classList.add('drag'); drag.base = { ...placed }; }
  const U = grid().clientWidth / COLS, ux = Math.round(dx / U), uy = Math.round(dy / U), t0 = drag.t0, t = { ...t0 };
  if (drag.mode === 'move') { t.x = Math.min(COLS - t0.w, Math.max(0, t0.x + ux)); t.y = Math.max(0, t0.y + uy); }
  else { t.w = Math.min(COLS - t0.x, Math.max(4, t0.w + ux)); t.h = Math.min(60, Math.max(3, t0.h + uy)); }
  // Work from the places before this drag, so tiles pushed aside come back if you move away.
  placed = draft = settle({ ...drag.base, [drag.id]: t }, drag.id);
  for (const el of $$('#grid .tile')) put(el, placed[el.dataset.id]);
  grid().style.setProperty('--rows', bottom(placed));
});
function end() {
  if (!drag) return;
  if (drag.moved) { noClick = true; drag.tile.classList.remove('drag'); bar(); }
  drag = null;
}
g0.addEventListener('pointerup', end); g0.addEventListener('pointercancel', end);
g0.addEventListener('dragstart', e => e.preventDefault()); // no picture ghost while moving a tile
// A drag is not a click: don't open the camera's settings after moving it.
g0.addEventListener('click', e => { if (noClick) { e.stopPropagation(); e.preventDefault(); noClick = false; } }, true);

window.ccLayout = {
  async load() { try { saved = await api('/api/layout'); } catch (e) { /* the wall still shows in a plain grid */ } },
  // From another open page, or after an import.
  set(l) { saved = l; if (!drag) { if (draft && !l.locked) { /* keep what this page is moving */ } else draft = null; render(); } },
  render,
};
})();
