// Runs the AI models on one picture. Used inside the AI worker thread (worker.js),
// so a slow or crashing model never holds up live view, motion or recording.
import ort from 'onnxruntime-node';
import { decode, encode, letterbox, crop, alignFace } from './image.js';
import { yolox, yunet, plates, plateText, kindOf } from './decode.js';
import { MODELS, PLATE_OCR, modelPath, haveModel } from './models.js';
import { classify, colorOf } from './vehicle.js';

const sessions = {};
async function session(id) {
  if (!sessions[id]) {
    if (!haveModel(id)) throw new Error(`The "${MODELS[id].use}" model isn't downloaded yet (Settings → AI and people).`);
    sessions[id] = ort.InferenceSession.create(modelPath(id), { logSeverityLevel: 3, intraOpNumThreads: 2 });
  }
  return sessions[id];
}
const run = async (id, feeds) => (await session(id)).run(feeds);
const f32 = (t, n) => new ort.Tensor('float32', t, [1, 3, n, n]);

// A part of the picture as its own picture, so small faces and plates get the model's full size.
function region(img, box, maxSide = 960) {
  const w = box[2] - box[0], h = box[3] - box[1], s = Math.min(1, maxSide / Math.max(w, h));
  const W = Math.max(8, Math.round(w * s)), H = Math.max(8, Math.round(h * s));
  return { img: crop(img, box, W, H).img, map: b => [box[0] + b[0] / s, box[1] + b[1] / s, box[0] + b[2] / s, box[1] + b[3] / s], s };
}

export async function objects(img, minScore = 0.4) {
  const lb = letterbox(img, 640, { pad: 114, order: 'bgr' });
  const out = await run('objects', { images: f32(lb.tensor, 640) });
  return yolox(out.output.data, 640, lb, img.width, img.height, minScore).filter(d => kindOf(d.label));
}

// Faces inside box (or the whole picture), each with its 128-number print and a small picture.
export async function faces(img, box = [0, 0, img.width, img.height], minScore = 0.6) {
  const r = region(img, box);
  const lb = letterbox(r.img, 640, { pad: 0, order: 'bgr' });
  const out = await run('faceFind', { input: f32(lb.tensor, 640) });
  const found = yunet(out, 640, lb, r.img.width, r.img.height, minScore);
  const res = [];
  for (const f of found.slice(0, 5)) {
    if (f.box[2] - f.box[0] < 16) continue; // too small to tell apart
    const al = alignFace(r.img, f.kps);
    const e = await run('faceId', { data: f32(al.tensor, 112) });
    res.push({ score: f.score, box: r.map(f.box).map(Math.round), print: Array.from(e.fc1.data), thumb: encode(al.thumb, 85).toString('base64') });
  }
  return res;
}

// Plates inside box, each with the text read from it.
export async function platesIn(img, box = [0, 0, img.width, img.height], minScore = 0.4) {
  const r = region(img, box);
  const lb = letterbox(r.img, 384, { pad: 114, center: true, order: 'rgb', scale: 1 / 255 });
  const out = await run('plateFind', { images: f32(lb.tensor, 384) });
  const found = plates(out.output0.data, lb, r.img.width, r.img.height, minScore);
  const res = [];
  for (const p of found.slice(0, 3)) {
    const c = crop(r.img, p.box, PLATE_OCR.w, PLATE_OCR.h);
    const o = await run('plateRead', { input: new ort.Tensor('uint8', c.rgb, [1, PLATE_OCR.h, PLATE_OCR.w, 3]) });
    const t = plateText(o.plate.data, PLATE_OCR.slots, PLATE_OCR.alphabet, PLATE_OCR.pad);
    if (t.text.length >= 2) res.push({ text: t.text, score: +Math.min(p.score, t.score).toFixed(2), box: r.map(p.box).map(Math.round), thumb: encode(crop(r.img, p.box, 192, 96, 0.1).img, 85).toString('base64') });
  }
  return res;
}

// What one vehicle is: delivery truck, kind and color. box in picture pixels.
export async function vehicleIn(img, box, label) {
  const c = crop(img, box, 224, 224, 0.05), S = 224 * 224, t = new Float32Array(3 * S);
  for (let i = 0; i < S; i++) for (let ch = 0; ch < 3; ch++) t[ch * S + i] = c.rgb[i * 3 + ch] / 127.5 - 1;
  const out = await run('vehicleKind', { pixels: new ort.Tensor('float32', t, [1, 3, 224, 224]) });
  return { ...classify(out.embedding.data, label), color: colorOf(crop(img, box, 96, 64).img) };
}

// Look at one camera picture. small = the live (substream) JPEG; big = an optional main-stream JPEG
// used for faces, plates and vehicles. want = { objects, faces, plates, vehicles }.
export async function analyze({ small, big, want, minScore = 0.5 }) {
  const t0 = Date.now(), img = decode(small), res = { objects: [], faces: [], plates: [], w: img.width, h: img.height };
  res.objects = want.objects !== false ? await objects(img, minScore) : [];
  if (!want.faces && !want.plates && !want.vehicles) return { ...res, ms: Date.now() - t0 };
  let hi = img, k = 1;
  if (big) { try { hi = decode(big); k = hi.width / img.width; } catch { hi = img; } }
  const scale = b => b.map(v => Math.round(v * k));
  let vehicles = 0;
  for (const o of res.objects) {
    const kind = kindOf(o.label), b = scale(o.box);
    if (want.faces && kind === 'person' && res.faces.length < 5) {
      const top = [b[0], b[1], b[2], b[1] + Math.max(b[3] - b[1], (b[2] - b[0])) * 0.6]; // faces are in the upper part
      for (const f of await faces(hi, top.map((v, i) => Math.min(v, i % 2 ? hi.height : hi.width)))) res.faces.push({ ...f, box: f.box.map(v => Math.round(v / k)) });
    }
    if (want.plates && kind === 'vehicle' && res.plates.length < 5)
      for (const p of await platesIn(hi, b)) res.plates.push({ ...p, box: p.box.map(v => Math.round(v / k)) });
    // Bicycles are left out; at most 4 vehicles per look, so a full street doesn't hold up the alert.
    if (want.vehicles && kind === 'vehicle' && o.label !== 'bicycle' && vehicles < 4 && b[2] - b[0] >= 24 && b[3] - b[1] >= 24) {
      vehicles++; o.vehicle = await vehicleIn(hi, b, o.label);
    }
  }
  return { ...res, ms: Date.now() - t0 };
}

// A photo someone uploads for the face library: the largest face in it.
export async function enrollPhoto(jpeg) {
  const img = decode(jpeg);
  const list = await faces(img, undefined, 0.7);
  list.sort((a, b) => (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) - (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]));
  return list[0] || null;
}
