# AI add-ons: how they work and what they're built on

Plan and market research: https://claude.ai/artifact/2nzSKiM922G42xnwFmFRfx

## Flow

1. Motion trips in a camera's zones, and the alert would fire.
2. If the camera's AI tab is on, `Camera.aiLook()` asks `AddOns.check()` (server/addons.js) instead of alerting.
3. The AI worker thread (server/ai/worker.js → engine.js) finds people, vehicles and animals in the live picture,
   then faces inside each person and plates inside each vehicle (optionally from one main-stream frame).
4. Only things touching a motion zone count. `decide()` matches faces and plates to people on the camera's known lists:
   - nothing on the camera's list: no alert, look again in 2 s while motion goes on;
   - everyone and everything known: "When known (AI)" actions run (gate relay etc.), no alert in "unknown" mode;
   - anything unknown: the alert fires with a reason like "Gaylan, unknown person".
5. If the AI fails or takes too long (6 s, 10 s with a main-stream frame), the plain motion alert fires.

## Models (downloaded once into data/models, checked by SHA-256)

| Job | Model | License | Notes |
|---|---|---|---|
| People, vehicles, animals | YOLOX-S (Megvii), COCO | Apache-2.0 | Not Ultralytics YOLO (AGPL) |
| Finding faces | YuNet 2023mar (OpenCV Zoo) | MIT | |
| Telling faces apart | SFace 2021dec (OpenCV Zoo) | Apache-2.0 | Not InsightFace (non-commercial) |
| Finding plates | open-image-models yolo-v9-t-384 | MIT package; weights not stated | Confirm with the author before selling, or replace (CAM-061) |
| Reading plates | fast-plate-ocr cct-xs-v2-global | MIT | |
| Vehicle kinds, delivery trucks | Google SigLIP B/16-224 (big_vision `webli_en_b16_224_63724782`), picture half | Apache-2.0 | Converted and 8-bit quantized by us; see below |
| Running them | onnxruntime-node | MIT | Installer keeps only the win32-x64 binaries |
| JPEG decode/encode | jpeg-js | BSD-3-Clause | |

## Privacy defaults

- Face recognition is off until the owner ticks the notice (Illinois BIPA, Texas CUBI, Washington, Portland).
- Face prints, face pictures and plates live in `data/ai.json` and `data/faces` only, never in config.json and never sent out.
- Faces and plates that match nobody are deleted after "Keep sightings" days (30); **Delete all face data** wipes prints and pictures.
- The gate opens only when everything seen is known. Faces and plates can be fooled, so the guide calls it a convenience, not a lock.

## Vehicle recognition (CAM-100, 0.23.0)

- After YOLOX, each car, truck, bus or motorcycle (up to 4 per look, at least 24 px) is cropped to 224 x 224 and run
  through SigLIP's picture encoder (`server/ai/engine.js` → `vehicleIn`). About 0.2 s per vehicle on 2 CPU threads.
- No training: the picture embedding is compared with fixed text descriptions ("a USPS mail truck", "a photo of a pickup truck"…).
  Their text embeddings were worked out once and stored in `server/ai/vehicle-prompts.json`, so no text model or tokenizer ships.
  Each class scores as its best description; softmax per group (`server/ai/vehicle.js`). Delivery needs 60 %, kind 45 %.
- Color comes from the middle of the crop's pixels (`colorOf`), no model. A real color covering a quarter of the middle beats black (windows, tyres).
- `decide()` pairs plates with the vehicle they were found on. Known plate → "Gaylan's vehicle ABC1234"; delivery truck → "Mail truck arrived"
  (known where the camera ticks the built-in list id `delivery`); otherwise "unknown white pickup".
- The model: Google's big_vision SigLIP B/16-224 English checkpoint (from storage.googleapis.com/big_vision/siglip), converted with
  Hugging Face transformers' SigLIP conversion, vision half exported to ONNX (opset 17, output L2-normalized) and dynamically
  quantized to 8 bits (onnxruntime `quantize_dynamic`, QUInt8). Cosine to the 32-bit model ≥ 0.99.
  Hosted at `MichaelGaylan/camera-console-releases`, branch `ai-models`, `models/siglip_b16_vision_int8.onnx`, SHA-256 pinned in models.js.
  Apache-2.0 asks us to keep the license and say it was changed: the README beside the file and the guide's model list do that.
- Licensing: Apache-2.0 weights from Google, no AGPL/GPL code. Recognising company vans by their look is fine; the guide names the
  companies only to describe what is found. To change the descriptions, re-run the text side with the same checkpoint and
  replace `vehicle-prompts.json` (scale and bias are in it).
- Accuracy hasn't been measured on real camera footage yet (no test photos in the build sandbox); **Try a picture** in Setup is the quick check.
