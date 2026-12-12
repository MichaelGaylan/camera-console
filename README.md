# Camera Console

Home camera software for IP cameras, built to replace iSpy. It runs on the camera computer, and you use it from any browser on your home network, including your iPhone.

- Reconnects to a camera by itself when the feed freezes or drops.
- Motion detection only inside the zones you draw, with a live motion meter for tuning.
- Alerts with actions: banner, chime, tile flash, event log, email, phone push (through the free ntfy app), and calling a web address. Email and push include a camera snapshot.
- Recording copies the camera's own video with no re-encoding, so CPU use stays low. Each clip includes a buffer from before the trigger.
- A recordings panel you can dock left, right or at the bottom, or hide (slides up on iPhone), with pages, search, bulk delete and Keep.
- Camera Finder, a small app that comes with it: scans every network the computer is on (Wi-Fi and wired) and other ranges for cameras and recorders, names the maker, finds the stream addresses, shows a picture and sends the camera to the console.
- Copy settings between cameras, All On / All Off, automatic deletion of old recordings (except clips marked Keep), and password sign-in.

## Install (Windows 11)

Download `CameraConsole-Setup-<version>.exe` from the [latest release](https://github.com/MichaelGaylan/camera-console-releases/releases/latest) (a public downloads-only repository; this source repository stays private) and double-click it. It includes Node.js and ffmpeg, runs the console as a Windows service that starts with Windows, adds the firewall rule for Private networks, and keeps `data\` on upgrades. Then open it from the Start menu (default http://localhost:8765; setup picks another port if that one is taken, and avoids iSpy's 8080). The full walkthrough is in [docs/USER-GUIDE.md](docs/USER-GUIDE.md), also available as a PDF in `docs/`.

For development: `npm.cmd install` (plain `npm` is blocked by PowerShell's script policy), then `npm start` (needs Node.js 20+ and ffmpeg on the PATH), or double-click `start-camera-console.bat`.

## Building the setup program

GitHub Actions (`.github/workflows/windows-installer.yml`) builds it on every push and pull request, then installs, upgrades and uninstalls it on a clean Windows machine to check it. On `main`, it publishes a release named after the version in `server/brand.js`, once per version, so bump the version to publish. To build by hand on Windows: `pwsh installer/build.ps1` (output in `build/out/`).

## Layout

| Path | What it is |
|---|---|
| `server/index.js` | Web server, API, sign-in, live status stream |
| `server/camera.js` | One camera: ffmpeg reader, motion, alerts, reconnect watchdog |
| `server/clips.js` | Clip search, pages, Keep and bulk delete |
| `server/recorder.js` | Rolling 5-second pieces and clip assembly, without re-encoding |
| `server/finder.js`, `public/finder.html`, `public/finder.js` | Camera Finder: its own small server on 127.0.0.1 (port 8770 and up) and window (`npm run finder`) |
| `server/scan.js`, `server/camera-oui.json` | Network scan: ranges, ports, ONVIF asked at each address, maker from MAC (IEEE list), web/RTSP answers |
| `server/notify.js` | Email (SMTP) and phone push (ntfy) for alerts, with an hourly limit |
| `server/motion.js` | Motion detection on 80 x 45 grey frames |
| `server/store.js` | Settings, clip list and event log, saved in `data/` |
| `server/brand.js` | App name, credit line, version, build. Change the brand here only. |
| `public/index.html` | The console page |
| `prototype/index.html` | The original look-and-feel prototype, with simulated cameras |
| `installer/` | Windows setup program: build script, Inno Setup script, service settings, install test |
| `test/` | `npm test` |

## Settings files

Everything lives in `data/`, which git ignores. `config.json` holds camera addresses, which can include camera passwords, plus the mail password and push topic. The web page never receives the mail password or push token. The console password is stored only as a salted hash. Set `PORT` or `CC_DATA` in the environment to change the port or the data folder.

## Testing without cameras

A video file path works as a camera address. It loops, so you can try the whole chain, from motion through alert to recording, with any `.mp4`.

© 2026 VYBEON. All rights reserved. Private repository, not for distribution.

From 0.11.0 the console updates itself from that downloads repository (Settings → Updates, `server/updates.js`). How releases get there: [docs/RELEASES.md](docs/RELEASES.md).
