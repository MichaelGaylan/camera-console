// Small picture helpers for the AI add-ons: decode a JPEG, scale it into a model's input,
// cut out a box, and straighten a face. Pure JavaScript so nothing extra has to be installed.
import jpeg from 'jpeg-js';

// Returns { width, height, data } with 4 bytes per pixel (RGBA).
export function decode(buf) {
  return jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 512 });
}
export function encode(img, quality = 85) { return Buffer.from(jpeg.encode(img, quality).data); }

// Bilinear sample of channel ch at (x, y).
function sample(img, x, y, ch) {
  const { width: w, height: h, data } = img;
  x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = data[(y0 * w + x0) * 4 + ch], b = data[(y0 * w + x1) * 4 + ch];
  const c = data[(y1 * w + x0) * 4 + ch], d = data[(y1 * w + x1) * 4 + ch];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

// Fit the picture into size x size, keeping its shape, padded with `pad`.
// center: pad both sides equally (YOLOv9) or only right/bottom (YOLOX, YuNet).
// order: 'bgr' or 'rgb'; scale multiplies each value (1 or 1/255). Returns a CHW Float32Array.
export function letterbox(img, size, { pad = 114, center = false, order = 'bgr', scale = 1 } = {}) {
  const r = Math.min(size / img.width, size / img.height);
  const nw = Math.round(img.width * r), nh = Math.round(img.height * r);
  const dx = center ? (size - nw) / 2 : 0, dy = center ? (size - nh) / 2 : 0;
  const left = Math.round(dx - 0.1), top = Math.round(dy - 0.1);
  const out = new Float32Array(3 * size * size).fill(pad * scale);
  const chans = order === 'bgr' ? [2, 1, 0] : [0, 1, 2], plane = size * size;
  for (let y = 0; y < nh; y++) {
    const sy = (y + 0.5) / r - 0.5;
    for (let x = 0; x < nw; x++) {
      const sx = (x + 0.5) / r - 0.5, o = (y + top) * size + (x + left);
      for (let c = 0; c < 3; c++) out[c * plane + o] = sample(img, sx, sy, chans[c]) * scale;
    }
  }
  return { tensor: out, ratio: r, dx: left, dy: top };
}

// Cut out box [x1, y1, x2, y2] (picture pixels), grown by `grow` on each side, scaled to w x h.
// Returns HWC RGB bytes (for the plate reader) and the crop as an RGBA picture (for thumbnails).
export function crop(img, box, w, h, grow = 0) {
  const bw = box[2] - box[0], bh = box[3] - box[1];
  const x1 = box[0] - bw * grow, y1 = box[1] - bh * grow, x2 = box[2] + bw * grow, y2 = box[3] + bh * grow;
  const sx = (x2 - x1) / w, sy = (y2 - y1) / h;
  const rgb = new Uint8Array(w * h * 3), rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x1 + (x + 0.5) * sx - 0.5, py = y1 + (y + 0.5) * sy - 0.5, o = y * w + x;
    for (let c = 0; c < 3; c++) { const v = Math.round(sample(img, px, py, c)); rgb[o * 3 + c] = v; rgba[o * 4 + c] = v; }
    rgba[o * 4 + 3] = 255;
  }
  return { rgb, img: { width: w, height: h, data: rgba } };
}

// Where the eyes, nose and mouth corners sit in a straightened 112 x 112 face (the standard ArcFace layout).
const FACE_REF = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];

// Best rotation + scale + shift that moves the 5 face points onto FACE_REF (least squares).
export function similarity(src, dst = FACE_REF) {
  const n = src.length;
  let mx = 0, my = 0, nx = 0, ny = 0;
  for (let i = 0; i < n; i++) { mx += src[i][0]; my += src[i][1]; nx += dst[i][0]; ny += dst[i][1]; }
  mx /= n; my /= n; nx /= n; ny /= n;
  let sxx = 0, a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const x = src[i][0] - mx, y = src[i][1] - my, u = dst[i][0] - nx, v = dst[i][1] - ny;
    sxx += x * x + y * y; a += x * u + y * v; b += x * v - y * u;
  }
  a /= sxx; b /= sxx; // [a -b; b a] maps src to dst
  return { a, b, tx: nx - (a * mx - b * my), ty: ny - (b * mx + a * my) };
}

// Straightened 112 x 112 face as CHW RGB floats (0-255), plus an RGBA thumbnail of the same face.
export function alignFace(img, kps) {
  const { a, b, tx, ty } = similarity(kps), d = a * a + b * b, S = 112;
  const t = new Float32Array(3 * S * S), rgba = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x - tx, v = y - ty; // invert the similarity
    const sx = (a * u + b * v) / d, sy = (-b * u + a * v) / d, o = y * S + x;
    for (let c = 0; c < 3; c++) { const val = sample(img, sx, sy, c); t[c * S * S + o] = val; rgba[o * 4 + c] = Math.round(val); }
    rgba[o * 4 + 3] = 255;
  }
  return { tensor: t, thumb: { width: S, height: S, data: rgba } };
}
