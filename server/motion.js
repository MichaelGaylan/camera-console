// Motion detection on small grey frames (80 x 45). Same logic as the prototype page.
export const SW = 80, SH = 45;
const PIXEL_THRESHOLD = 26; // grey levels a pixel must change by to count as "changed"

// Zones are in 0..1 coordinates. A box is { x, y, w, h }. A shape (any outline) is
// { pts: [[u, v], ...], x, y, w, h } where x/y/w/h is the box around it. No zones = the whole picture counts.
export function inZone(z, u, v) {
  if (Array.isArray(z.pts) && z.pts.length >= 3) {
    if (u < z.x || u > z.x + z.w || v < z.y || v > z.y + z.h) return false;
    let inside = false; // ray casting
    for (let i = 0, j = z.pts.length - 1; i < z.pts.length; j = i++) {
      const [xi, yi] = z.pts[i], [xj, yj] = z.pts[j];
      if ((yi > v) !== (yj > v) && u < (xj - xi) * (v - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  return u >= z.x && u <= z.x + z.w && v >= z.y && v <= z.y + z.h;
}

// Tidy a zone sent by the page: numbers kept in 0..1, shapes get 3 to 40 points and their box.
export function cleanZone(z) {
  const n = v => { v = Number(v); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0; };
  if (Array.isArray(z?.pts) && z.pts.length >= 3) {
    const pts = z.pts.slice(0, 40).map(p => [n(p?.[0]), n(p?.[1])]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { pts, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { x: n(z?.x), y: n(z?.y), w: n(z?.w), h: n(z?.h) };
}

export function buildMask(zones = []) {
  const mask = new Uint8Array(SW * SH); let n = 0;
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    const u = (x + 0.5) / SW, v = (y + 0.5) / SH;
    const on = !zones.length || zones.some(z => inZone(z, u, v));
    if (on) { mask[y * SW + x] = 1; n++; }
  }
  return { mask, n: Math.max(1, n) };
}

function blur(g) {
  const b = new Float32Array(g.length);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    let s = 0, n = 0;
    for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
      const yy = y + j, xx = x + k;
      if (yy >= 0 && yy < SH && xx >= 0 && xx < SW) { s += g[yy * SW + xx]; n++; }
    }
    b[y * SW + x] = s / n;
  }
  return b;
}

// state: { prev, bg } kept per camera. gray: Uint8Array(SW*SH). m: motion settings.
// Returns { level 0..100, diff Uint8Array of changed pixels }.
export function detect(state, gray, m, maskInfo) {
  let g = Float32Array.from(gray);
  if (m.suppress) g = blur(g);
  if (!state.bg) state.bg = Float32Array.from(g);
  const ref = m.detector === 'bg' ? state.bg : (state.prev || g);
  const diff = new Uint8Array(g.length); let changed = 0;
  for (let i = 0; i < g.length; i++) {
    if (Math.abs(g[i] - ref[i]) > PIXEL_THRESHOLD) { diff[i] = 1; if (maskInfo.mask[i]) changed++; }
  }
  for (let i = 0; i < g.length; i++) state.bg[i] += (g[i] - state.bg[i]) * 0.06;
  state.prev = g;
  const level = m.detector === 'none' ? 0 : Math.min(100, changed / maskInfo.n * 100 * m.gain / 15);
  return { level, diff };
}

// Pack the changed-pixel map into base64 for the settings screen overlay.
export function packDiff(diff, mask) {
  const out = Buffer.alloc(Math.ceil(diff.length / 8));
  for (let i = 0; i < diff.length; i++) if (diff[i] && mask[i]) out[i >> 3] |= 1 << (i & 7);
  return out.toString('base64');
}
