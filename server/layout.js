// Camera wall layout (CAM-103-105): where each camera tile sits on the console, how big it
// is, and whether the layout is locked. Positions are in grid units: the wall is COLS units
// wide on any screen, so a saved layout looks the same on a big monitor and a laptop.
export const COLS = 48;
const MAX_ROWS = 600;
const ID = /^[\w-]{1,40}$/;

const int = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

export function cleanTile(t) {
  const w = int(t?.w, 4, COLS, 12), h = int(t?.h, 3, 60, 8);
  return { x: int(t?.x, 0, COLS - w, 0), y: int(t?.y, 0, MAX_ROWS, 0), w, h };
}

// Only tiles for cameras that exist are kept (pass the camera ids), so a deleted camera
// leaves nothing behind.
export function cleanLayout(b, camIds) {
  const keep = camIds ? new Set(camIds) : null, tiles = {};
  const src = b && typeof b.tiles === 'object' && b.tiles ? b.tiles : {};
  for (const [id, t] of Object.entries(src).slice(0, 300)) {
    if (!ID.test(id) || (keep && !keep.has(id))) continue;
    tiles[id] = cleanTile(t);
  }
  return { locked: b?.locked === true, tiles };
}

// Tiles side by side, as many per row as suits the number of cameras (Arrange button, and
// where a camera without a saved place goes).
export function autoSize(n) {
  const per = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 6;
  const w = COLS / per;
  return { w, h: Math.round(w * 9 / 16) + 1 };
}
export function arrange(ids) {
  const { w, h } = autoSize(ids.length), per = COLS / w, tiles = {};
  ids.forEach((id, i) => { tiles[id] = { x: (i % per) * w, y: Math.floor(i / per) * h, w, h }; });
  return tiles;
}
