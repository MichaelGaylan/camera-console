// The AI model files. They are downloaded once, when AI is turned on in Settings → AI and people,
// into data/models, checked against the fingerprint below, and then work without internet.
// Licenses were checked for a paid app (see docs/ADDONS.md): Apache-2.0 / MIT only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA } from '../store.js';

export const MODEL_DIR = path.join(DATA, 'models');

export const MODELS = {
  objects: { file: 'yolox_s.onnx', bytes: 35858002, use: 'People, vehicles and animals',
    sha256: 'c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063', license: 'Apache-2.0 (Megvii YOLOX)',
    url: 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx' },
  faceFind: { file: 'face_detection_yunet_2023mar.onnx', bytes: 232589, use: 'Finding faces',
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4', license: 'MIT (OpenCV YuNet)',
    url: 'https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx' },
  faceId: { file: 'face_recognition_sface_2021dec.onnx', bytes: 38696353, use: 'Telling faces apart',
    sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79', license: 'Apache-2.0 (OpenCV SFace)',
    url: 'https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx' },
  plateFind: { file: 'yolo-v9-t-384-license-plates-end2end.onnx', bytes: 7771218, use: 'Finding plates',
    sha256: '888397b96d761c89db40bc9c305838e8652660f5e282c2cadebbe8d2951a77a8', license: 'MIT package (open-image-models); weights license to confirm',
    url: 'https://github.com/ankandrew/open-image-models/releases/download/assets/yolo-v9-t-384-license-plates-end2end.onnx' },
  plateRead: { file: 'cct_xs_v2_global.onnx', bytes: 3344292, use: 'Reading plates',
    sha256: '8031afb5fdc6b4d80462c9d542f1284ebd2cfddf5dbacd62609848d7e2855f44', license: 'MIT (fast-plate-ocr)',
    url: 'https://github.com/ankandrew/cnn-ocr-lp/releases/download/arg-plates/cct_xs_v2_global.onnx' },
  // Google SigLIP B/16-224 (big_vision webli_en_b16_224_63724782), picture half only, converted to ONNX
  // and made 8-bit by us; hosted in the public downloads repository (see docs/ADDONS.md).
  vehicleKind: { file: 'siglip_b16_vision_int8.onnx', bytes: 99003360, use: 'Vehicle kinds and delivery trucks',
    sha256: 'b1a8da5ee6591162bb8cdf6861c93ea81e37c057bf83741497445cf3da58280d', license: 'Apache-2.0 (Google SigLIP)',
    url: 'https://raw.githubusercontent.com/MichaelGaylan/camera-console-releases/ai-models/models/siglip_b16_vision_int8.onnx' },
};
// The plate reader's settings (from cct_xs_v2_global_plate_config.yaml).
export const PLATE_OCR = { slots: 10, alphabet: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_', pad: '_', h: 64, w: 128 };

// Which models each feature needs.
export const NEEDS = { objects: ['objects'], faces: ['faceFind', 'faceId'], plates: ['plateFind', 'plateRead'], vehicles: ['vehicleKind'] };

export const modelPath = id => path.join(MODEL_DIR, MODELS[id].file);
export const haveModel = id => { try { return fs.statSync(modelPath(id)).size === MODELS[id].bytes; } catch { return false; } };

export function modelStatus() {
  return Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { use: m.use, mb: Math.round(m.bytes / 1e6), license: m.license, ready: haveModel(id) }]));
}

// Download one model, check its fingerprint, then move it into place. progress(bytesSoFar).
export async function download(id, progress = () => {}) {
  const m = MODELS[id]; if (haveModel(id)) return;
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  const res = await fetch(m.url, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60000) });
  if (!res.ok) throw new Error(`${m.use}: download failed (HTTP ${res.status})`);
  const tmp = modelPath(id) + '.part', out = fs.createWriteStream(tmp), hash = crypto.createHash('sha256');
  let got = 0;
  try {
    for await (const chunk of res.body) { hash.update(chunk); got += chunk.length; progress(got); if (!out.write(chunk)) await new Promise(r => out.once('drain', r)); }
    await new Promise((r, j) => out.end(e => e ? j(e) : r()));
  } catch (e) { out.destroy(); fs.rmSync(tmp, { force: true }); throw e; }
  if (hash.digest('hex') !== m.sha256) { fs.rmSync(tmp, { force: true }); throw new Error(`${m.use}: the downloaded file didn't match. Try again.`); }
  fs.renameSync(tmp, modelPath(id));
}
