// Turn each model's raw numbers into boxes, faces and plate text. No model code here,
// so these can be tested without the models.

export const COCO = ['person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light',
  'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear',
  'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball',
  'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle', 'wine glass', 'cup', 'fork',
  'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake',
  'chair', 'couch', 'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone',
  'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush'];

// The groups people pick on a camera's AI tab.
export const KINDS = {
  person: ['person'],
  vehicle: ['car', 'truck', 'bus', 'motorcycle', 'bicycle'],
  animal: ['dog', 'cat', 'bird', 'horse', 'sheep', 'cow', 'bear'],
};
export const kindOf = label => Object.keys(KINDS).find(k => KINDS[k].includes(label));

export function iou(a, b) {
  const w = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), h = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const i = w * h, u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i;
  return u > 0 ? i / u : 0;
}
// Keep the best box where boxes of the same label overlap.
export function nms(dets, thr = 0.45) {
  dets.sort((p, q) => q.score - p.score);
  const keep = [];
  const group = l => kindOf(l) || l; // a car also scored as a truck is still one vehicle
  for (const d of dets) if (!keep.some(k => group(k.label) === group(d.label) && iou(k.box, d.box) > thr)) keep.push(d);
  return keep;
}

// YOLOX (official ONNX export): [1, 8400, 85] = per grid cell x, y, w, h, objectness, 80 class scores.
export function yolox(out, size, lb, imgW, imgH, minScore = 0.4) {
  const dets = [], N = 85;
  let i = 0;
  for (const s of [8, 16, 32]) {
    const g = size / s;
    for (let gy = 0; gy < g; gy++) for (let gx = 0; gx < g; gx++, i++) {
      const o = i * N, obj = out[o + 4];
      if (obj < minScore) continue;
      let best = 0, cls = 0;
      for (let c = 0; c < 80; c++) if (out[o + 5 + c] > best) { best = out[o + 5 + c]; cls = c; }
      const score = obj * best; if (score < minScore) continue;
      const cx = (out[o] + gx) * s, cy = (out[o + 1] + gy) * s, w = Math.exp(out[o + 2]) * s, h = Math.exp(out[o + 3]) * s;
      const box = [(cx - w / 2 - lb.dx) / lb.ratio, (cy - h / 2 - lb.dy) / lb.ratio, (cx + w / 2 - lb.dx) / lb.ratio, (cy + h / 2 - lb.dy) / lb.ratio];
      dets.push({ label: COCO[cls], score, box: clip(box, imgW, imgH) });
    }
  }
  return nms(dets);
}

// YuNet (OpenCV, 2023mar): cls/obj/bbox/kps per stride. Returns faces with box + 5 points.
export function yunet(outs, size, lb, imgW, imgH, minScore = 0.6) {
  const faces = [];
  for (const s of [8, 16, 32]) {
    const cls = outs['cls_' + s].data, obj = outs['obj_' + s].data, bb = outs['bbox_' + s].data, kp = outs['kps_' + s].data;
    const cols = size / s;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
      if (score < minScore) continue;
      const r = Math.floor(i / cols), c = i % cols;
      const cx = (c + bb[i * 4]) * s, cy = (r + bb[i * 4 + 1]) * s, w = Math.exp(bb[i * 4 + 2]) * s, h = Math.exp(bb[i * 4 + 3]) * s;
      const map = (x, y) => [(x - lb.dx) / lb.ratio, (y - lb.dy) / lb.ratio];
      const kps = []; for (let k = 0; k < 5; k++) kps.push(map((kp[i * 10 + 2 * k] + c) * s, (kp[i * 10 + 2 * k + 1] + r) * s));
      faces.push({ label: 'face', score, box: clip([...map(cx - w / 2, cy - h / 2), ...map(cx + w / 2, cy + h / 2)], imgW, imgH), kps });
    }
  }
  return nms(faces, 0.3);
}

// Plate finder (YOLOv9 end-to-end): rows of [batch, x1, y1, x2, y2, class, score].
export function plates(out, lb, imgW, imgH, minScore = 0.4) {
  const res = [];
  for (let i = 0; i + 6 < out.length; i += 7) {
    const score = out[i + 6]; if (score < minScore) continue;
    const box = [(out[i + 1] - lb.dx) / lb.ratio, (out[i + 2] - lb.dy) / lb.ratio, (out[i + 3] - lb.dx) / lb.ratio, (out[i + 4] - lb.dy) / lb.ratio];
    res.push({ label: 'plate', score, box: clip(box, imgW, imgH) });
  }
  return res;
}

// Plate reader: [slots, alphabet] scores -> text and the weakest character's confidence.
export function plateText(probs, slots, alphabet, pad = '_') {
  const A = alphabet.length; let text = '', low = 1;
  for (let s = 0; s < slots; s++) {
    let best = 0, k = 0;
    for (let a = 0; a < A; a++) if (probs[s * A + a] > best) { best = probs[s * A + a]; k = a; }
    if (alphabet[k] !== pad) { text += alphabet[k]; low = Math.min(low, best); }
  }
  return { text, score: text ? low : 0 };
}

// Face prints: cosine similarity of two 128-number prints.
export function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

// Plates as people type them: capitals and digits only.
export const plateKey = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Allow one wrong character (a smudged or misread letter) for plates of 5+ characters.
export function plateMatch(read, known) {
  const a = plateKey(read), b = plateKey(known);
  if (!a || !b) return false; if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length] <= 1;
}

function clip(b, w, h) { return [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(w, b[2]), Math.min(h, b[3])].map(v => Math.round(v)); }
