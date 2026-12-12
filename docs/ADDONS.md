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
| Running them | onnxruntime-node | MIT | Installer keeps only the win32-x64 binaries |
| JPEG decode/encode | jpeg-js | BSD-3-Clause | |

## Privacy defaults

- Face recognition is off until the owner ticks the notice (Illinois BIPA, Texas CUBI, Washington, Portland).
- Face prints, face pictures and plates live in `data/ai.json` and `data/faces` only, never in config.json and never sent out.
- Faces and plates that match nobody are deleted after "Keep sightings" days (30); **Delete all face data** wipes prints and pictures.
- The gate opens only when everything seen is known. Faces and plates can be fooled, so the guide calls it a convenience, not a lock.

## The add-ons list (Settings → Add-ons)

`server/addon-list.js` holds every add-on with a fixed id: `ai`, `plates`, `faces`, `gate`, `remote`.
Licensing (CAM-043-051) will switch add-ons on by these ids; never rename one. All are included for now.

## Remote access (CAM-092-094)

`server/remote.js`. The console reaches itself from anywhere through Tailscale, the owner's own private network:

- The owner installs Tailscale and signs in (the console never does that for them). The window reads
  `tailscale status --json`, `tailscale serve status --json` and `tailscale debug prefs` (Run unattended).
- **Turn on remote access** runs `tailscale serve --bg --yes --https=443 http://127.0.0.1:<port>`: a private
  `https://<computer>.<tailnet>.ts.net/` address with a real certificate. If HTTPS or Serve isn't allowed on the
  account yet, Tailscale prints a login.tailscale.com page and waits; after 15 s the window shows that link.
- **Funnel (public sharing) is never used.** If it is on, the window shows a red warning; Turn off clears Funnel and Serve.
- Requests passed on by Serve come from 127.0.0.1 with `X-Forwarded-For` / `Tailscale-User-Login`. They never
  count as trusted devices (settings.js `isTrusted`), get a `Secure` cookie, and each sign-in is logged with the account.
- The Windows service runs as LocalSystem, which Tailscale lets change settings (the same rights `psexec -s` has).
- Why Tailscale: no router ports, nothing public, free for personal use, WireGuard encryption, and an https address
  that also lets the iPhone microphone work later (CAM-036 Talk). Cloudflare Tunnel or port forwarding would put the
  console on the public internet behind only its password.

## Planned: vehicle kinds (CAM-100, Build list)

- Second step after YOLOX: crop each car/truck/bus it finds and run a small classifier for
  delivery vehicles (USPS, UPS, FedEx, Amazon, DHL) and body type (car, SUV, pickup, van, box truck).
- Color comes from the crop's pixels (main color by hue), no model needed.
- Results join `decide()`: lists can mark "Delivery vehicles" as known, and alert text says e.g. "Mail truck arrived".
- License rules: train our own weights on an Apache-2.0 or MIT backbone, with pictures we may use commercially
  (our own, or datasets whose terms allow selling). Not Ultralytics YOLO (AGPL), not YOLOv7/v9 (GPL), not YOLO-NAS weights.
  Recognizing company vans by their look is fine; the guide names the companies only to describe what is found.
