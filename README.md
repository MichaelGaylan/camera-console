# Camera Console

Home camera software for IP cameras, built to replace iSpy. It runs on the camera computer, and you use it from any browser on your home network, including your iPhone.

- Reconnects to a camera by itself when the feed freezes or drops.
- Motion detection only inside the zones you draw, with a live motion meter for tuning.
- Alerts with actions: banner, chime, tile flash, event log, email, phone push (through the free ntfy app), and calling a web address. Email and push include a camera snapshot.
- Recording copies the camera's own video with no re-encoding, so CPU use stays low. Each clip includes a buffer from before the trigger.
- Copy settings between cameras, automatic deletion of old recordings, and password sign-in.

## Quick start (Windows 11)

```powershell
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
cd C:\CameraConsole
npm.cmd install   # plain `npm` is blocked by PowerShell's script policy
```

Then double-click `start-camera-console.bat` and open http://localhost:8080. The full walkthrough is in [docs/USER-GUIDE.md](docs/USER-GUIDE.md), also available as a PDF in `docs/`.

## Layout

| Path | What it is |
|---|---|
| `server/index.js` | Web server, API, sign-in, live status stream |
| `server/camera.js` | One camera: ffmpeg reader, motion, alerts, reconnect watchdog |
| `server/recorder.js` | Rolling 5-second pieces and clip assembly, without re-encoding |
| `server/notify.js` | Email (SMTP) and phone push (ntfy) for alerts, with an hourly limit |
| `server/motion.js` | Motion detection on 80 x 45 grey frames |
| `server/store.js` | Settings, clip list and event log, saved in `data/` |
| `server/brand.js` | App name, credit line, version, build. Change the brand here only. |
| `public/index.html` | The console page |
| `prototype/index.html` | The original look-and-feel prototype, with simulated cameras |
| `test/` | `npm test` |

## Settings files

Everything lives in `data/`, which git ignores. `config.json` holds camera addresses, which can include camera passwords, plus the mail password and push topic. The web page never receives the mail password or push token. The console password is stored only as a salted hash. Set `PORT` or `CC_DATA` in the environment to change the port or the data folder.

## Testing without cameras

A video file path works as a camera address. It loops, so you can try the whole chain, from motion through alert to recording, with any `.mp4`.

© 2026 VYBEON. All rights reserved. Private repository, not for distribution.
