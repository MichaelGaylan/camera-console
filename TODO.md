# Camera Console — Build list

## 🔴 Needs you
- [ ] CAM-076 · Set up the public downloads repository for updates: create camera-console-releases, make a token, add it as the RELEASES_TOKEN secret · Infra · S · added 2026-12-12 — steps in docs/RELEASES.md
- [ ] CAM-060 · Attorney: check the face recognition notice, consent wording and data keeping before selling the face and plate add-ons (BIPA in Illinois, CUBI in Texas, Washington, Portland) · Safety · S · added 2026-12-11
- [ ] CAM-007 · Pick the app's name ("Camera Console" is a working name) · Docs · S · added 2026-12-11
- [ ] CAM-014 · Install on the camera PC: download and run the setup file (docs/USER-GUIDE.md sections 1–2) · Infra · S · added 2026-12-11
- [ ] CAM-015 · Bring your cameras over from iSpy: Add camera → Import from iSpy → pick objects.xml (0.8.0 and later) · Data · S · added 2026-12-11 — steps in docs/USER-GUIDE.md section 3
- [ ] CAM-016 · Set up alert email: make a Gmail app password, enter it in Settings → Email, send a test · Infra · S · added 2026-12-11 — steps in docs/USER-GUIDE.md section 6
- [ ] CAM-017 · Set up phone push: install ntfy on iPhone, subscribe to the topic in Settings → Phone push, send a test · Infra · S · added 2026-12-11 — steps in docs/USER-GUIDE.md section 6
- [ ] CAM-095 · Set up Remote access: install Tailscale on the camera PC and iPhone, sign in with the same account, Run unattended, Enable HTTPS, then Turn on remote access · Infra · S · added 2026-12-12 — six steps in the Remote access window and docs/USER-GUIDE.md section 8
- [ ] CAM-038 · Tell Claude the model of each camera you want to talk through (Night Owl model numbers are on the label or in the Night Owl app), so we can check two-way audio support · Data · S · added 2026-12-11 — from 0.8.0, Add camera → Brand and model shows Talk support for each brand and Night Owl model

## 🔵 Build list
- [ ] CAM-071 · More iSpy buttons in the panel's button box: Record on Detect, Record on Alert, Record Off, Record All, Stop Record, Alerts On, Alerts Off, Snapshot All (Apply Schedule comes with CAM-025) · UI · M · added 2026-12-11
- [ ] CAM-100 · Vehicle kinds add-on: recognize delivery vehicles (USPS mail truck, UPS, FedEx, Amazon, DHL), vehicle type (car, SUV, pickup, van, box truck) and color, so alerts and actions can say "Mail truck arrived" or "Unknown white pickup" and lists can treat delivery vehicles as known; own cars stay matched by plate (CAM-053). Needs a small classifier run on each vehicle YOLOX finds, trained by us on an Apache-2.0/MIT backbone with commercially usable pictures (no Ultralytics/GPL YOLO); color worked out from the picture, no model · Scan · L · added 2026-12-12
- [ ] CAM-055 · Connect outside AI servers (CodeProject.AI, Blue Onyx, Plate Recognizer with the customer's own key) · Infra · M · added 2026-12-11
- [ ] CAM-056 · Home Assistant, MQTT and webhooks for AI events · Infra · M · added 2026-12-11
- [ ] CAM-057 · AI alert descriptions and text search ("red truck in driveway") with the customer's own local or cloud AI · UI · M · added 2026-12-11
- [ ] CAM-058 · Sound alerts: glass break, smoke alarm, dog bark (YAMNet, Apache-2.0) · Scan · M · added 2026-12-11
- [ ] CAM-059 · Line crossing, loitering and package left · Scan · M · added 2026-12-11
- [ ] CAM-061 · Own plate-finder model trained on an Apache-2.0 detector, if the open-image-models weights license can't be confirmed · Safety · L · added 2026-12-11
- [ ] CAM-036 · Talk: speak through a camera's speaker from the console (only cameras with two-way audio; needs CAM-037 for iPhone) · UI · L · added 2026-12-11
- [ ] CAM-037 · HTTPS for the console on your home network without Tailscale (iPhone only allows the microphone on secure pages; the Remote access address from 0.13.0 is already https, at home too) · Safety · M · added 2026-12-11
- [ ] CAM-025 · Camera schedules and an Apply Schedule button (turn cameras or alerts on and off by time of day, like iSpy) · UI · L · added 2026-12-11
- [ ] CAM-021 · Code-sign the setup program so Windows stops showing "Windows protected your PC" (needs a signing certificate, paid) · Infra · M · added 2026-12-11

## 🟡 Hold

## 🟣 Done
### 0.19.0 · build 2026.12.12-26
- [x] CAM-082 · Safe remote access from anywhere (iPhone over cell data) without opening router ports · Safety · M
- [x] CAM-092 · Remote access add-on: private https address through Tailscale serve (never public Funnel), Remote access window with six self-ticking steps, Turn on / Turn off, Funnel warning · Safety · M
- [x] CAM-093 · Settings → Add-ons: every add-on with a fixed id (for licensing later), what it does, on or off, and where to turn it on · UI · S
- [x] CAM-094 · Remote sign-ins: never treated as trusted devices (even with localhost listed), Secure sign-in cookie over https, each remote sign-in noted in Events with the Tailscale account · Safety · S
### 0.18.0 · build 2026.12.12-25
- [x] CAM-110 · Motion graph along the recording player's play line: the motion level of every second is saved with each clip (<name>.json beside the .mp4) and drawn as one plain line, low to high and back; click or drag to jump; thin dotted mark at the trigger · UI · M
- [x] CAM-111 · Recording player's play bar always stays on screen (own play/pause, time, sound, full screen with the bar; space and arrow keys) instead of the browser's hiding controls · UI · S
### 0.15.1 · build 2026.12.12-22
- [x] CAM-109 · Orange Update available button in the Recordings panel title bar; on the top bar instead when the panel is hidden or closed; opens the same Update window · UI · S
### 0.15.0 · build 2026.12.12-21
- [x] CAM-103 · Move camera tiles on the live screen by dragging, and resize them from the corner; tiles snap to a grid and never cover each other; same layout on every screen size, phones follow its order · UI · M
- [x] CAM-104 · Save layout, Undo changes and Arrange buttons above the cameras; layout kept on the camera computer · UI · S
- [x] CAM-105 · Lock layout / Unlock layout (noted in the Log) · UI · S
- [x] CAM-106 · Settings → Export / Import: export the camera list with every setting, detection zones (boxes and shapes) and the screen layout to one file · Data · M
- [x] CAM-107 · Camera passwords left out of the export (also out of addresses) unless ticked; then locked with a file password (scrypt + AES-256-GCM); exports and imports noted in the Log · Safety · S
- [x] CAM-108 · Import camera list: pick cameras, update same-named ones or add new, use the file's layout, file password for camera passwords · Data · M
### 0.12.1 · build 2026.12.12-18
- [x] CAM-091 · People tab: each person is a name bar; clicking one opens it and closes the one open before (new person opens after Add person) · UI · S
### 0.12.0 · build 2026.12.12-17
- [x] CAM-088 · Grab handles on detection zones: select a zone to resize it from any corner or edge, or drag it to move it · UI · M
- [x] CAM-090 · Odd-shaped detection zones: Shape option, click points around any area, drag points to reshape, double-click to add or remove points; motion and AI follow the real outline · UI · M
### 0.11.3 · build 2026.12.12-16
- [x] CAM-089 · Update check result ("You have the newest version") shows right beside Check for updates / Check now instead of at the bottom of the screen · UI · S
### 0.11.2 · build 2026.12.12-15
- [x] CAM-083 · Right password refused after signing out: test that signs in again after sign-out, Settings save, restart, update and Reset · Bug · M
- [x] CAM-084 · Spaces at the start or end of a password are ignored (copied from a note) · Bug · S
- [x] CAM-085 · Settings → Change password asks for the new one twice, checks it before saving anything, and a wrong current password no longer jumps to Sign in · Bug · S
- [x] CAM-086 · Sign-in page: box starts empty, Show password, Caps Lock warning, character count when refused, Forgot it? tip; a page left open after Reset asks for a new password · UI · S
- [x] CAM-087 · Log notes every refused sign-in and every password chosen or changed, with the device's address (never the password) · Safety · S
### 0.11.1 · build 2026.12.12-14
- [x] CAM-077 · IP cameras stuck on Reconnecting forever: each tile and Camera status now show why in plain words, plus ffmpeg's own words (passwords hidden) · Bug · M
- [x] CAM-078 · Connection setting (Automatic / TCP / UDP): Automatic tries TCP, then UDP, then the main stream for live view if the substream never works · Bug · M
- [x] CAM-079 · User name and Password boxes on the Camera tab; Import from iSpy brings iSpy's separate login, password and RTSP mode · Bug · S
- [x] CAM-080 · First picture gets 30 s (not 12), live reader uses the PC clock for timestamps and drops damaged frames, 10 s network timeout · Bug · S
- [x] CAM-081 · Still-picture (JPEG snapshot) addresses work: picture mode, spotted from the address or learned when ffmpeg stops after one picture; recording skipped with a note · Bug · S

### 0.11.0 · build 2026.12.12-13
- [x] CAM-072 · Update available button and window (what's new, Install update), About → Updates with Check for updates; checks every 6 hours · UI · M
- [x] CAM-073 · One-click install: downloads the setup file, checks its SHA-256, and runs it through the Task Scheduler so the service can be upgraded; page reloads by itself; Events says if it worked · Infra · M
- [x] CAM-074 · Settings → Updates: check on/off, install by themselves in a chosen hour (3 AM standard), waits while a camera records · UI · S
- [x] CAM-075 · Releases also published (setup file + .sha256 only) to the public downloads repository camera-console-releases; install test covers updating from the console · Infra · S
### 0.10.0 · build 2026.12.11-12
- [x] CAM-067 · Pop-up windows move by the title bar, resize from any edge or corner, maximize (☐ or double-click), and reopen where you left them; phones unchanged · UI · M
- [x] CAM-068 · H.265 clips played as a black picture in Chrome/Edge: player makes an H.264 viewing copy (recording untouched); new H.265 recordings are tagged hvc1 for Safari/Edge · Bug · M
- [x] CAM-069 · Recordings panel resizes: drag its inner edge (wider = more clips per row; taller when docked at the bottom), remembered · UI · S
- [x] CAM-070 · Drag bar above All On / All Off: pull up for more room for the buttons and Events, double-click to reset, remembered · UI · S

### 0.9.1 · build 2026.12.11-11
- [x] CAM-063 · Web port off 8080 (iSpy's): default 8765, setup checks it's free and picks another, shows and remembers it; clear error if taken · Bug · M
- [x] CAM-064 · Start menu → Reset console password (keeps cameras and settings) · Safety · S
- [x] CAM-065 · Sign-in page and About show the phone address, no ipconfig needed · UI · S

### 0.9.0 · build 2026.12.11-10
- [x] CAM-035 · Add-on system: AI runs in its own worker thread, only on motion, falls back to a plain alert if it fails · Infra · L
- [x] CAM-052 · Person, vehicle and animal detection before alerting (YOLOX, Apache-2.0), only inside motion zones, Test now button · Scan · L
- [x] CAM-053 · Number plate reading with plates on each person; unknown vehicles alert · Scan · L
- [x] CAM-054 · Face recognition, opt-in with a notice: people, lists (Family etc.), face photos, Seen recently, delete all face data · Scan · L
- [x] CAM-062 · "When known (AI)" actions and a "Switch a relay or gate" action, to open a gate for people on a list · UI · M
### 0.8.0 · build 2026.12.11-9
- [x] CAM-039 · Camera model catalog: 40 brands, stream address patterns, ONVIF and Talk support per brand, sources cited (Night Owl in detail) · Data · M
- [x] CAM-040 · Add camera by brand and model: fills in addresses, or tries each pattern on the camera to find the one that works · UI · M
- [x] CAM-041 · Search my network (ONVIF): finds cameras and asks them for their own stream addresses · UI · M
- [x] CAM-042 · Import from iSpy: reads objects.xml, guesses each substream, adds the checked cameras · UI · S

### 0.7.0 · build 2026.12.11-8
- [x] CAM-026 · Settings window with classic tabs like iSpy's (General, Storage, Messaging, Email, Phone push, Connection alerts, IP access, Logging, Colors), usable on iPhone · UI · M
- [x] CAM-027 · Storage: choose the recordings folder (e.g. E:\Webserver\Media), size limit, archive folder for kept clips · Data · M
- [x] CAM-028 · Messaging: your own wording for alert emails and pushes, with tags ([CAMERA], [EVENT], [TIME]…) and a link to add · UI · S
- [x] CAM-029 · Connection alerts: email/push when a camera goes offline and when it's back; frozen-feed timeout setting · Infra · M
- [x] CAM-030 · IP access: trusted addresses that skip the password · Safety · S
- [x] CAM-031 · Logging: on/off, keep for N days, largest size, download the log · Infra · S
- [x] CAM-032 · Colors: motion, alert flash and zone colors · UI · S
- [x] CAM-033 · Console name (iSpy "Server Name") in the page title and alerts · UI · S
- [x] CAM-034 · Full screen button for the camera wall · UI · S

### 0.6.0 · build 2026.12.11-7
- [x] CAM-022 · Recordings panel docks left, right or bottom, or hides; slide-up panel on iPhone; remembered per device · UI · M
- [x] CAM-023 · Recordings toolbar: pages (1 / N), Find (name, trigger, camera, day, kept), Select with bulk Delete and Keep; Keep skips auto-delete; Newer / Older in the player · UI · M
- [x] CAM-024 · All On / All Off buttons for every camera · UI · S

### 0.5.0 · build 2026.12.11-6
- [x] CAM-020 · Windows setup program (.exe): Node.js and ffmpeg included, Windows service, firewall rule, Start menu, upgrade keeps data, uninstaller · Infra · L

### 0.4.1 · build 2026.12.11-5
- [x] CAM-018 · Security update: Express 4.21.2 → 4.22.3 (fixes 4 npm audit warnings: body-parser, path-to-regexp, qs) · Safety · S
- [x] CAM-019 · Install guide: unzip with PowerShell, use `npm.cmd install` · Docs · S

### 0.4.0 · build 2026.12.11-4
- [x] CAM-012 · Email alerts: SMTP from your own account, snapshot attached, test button, hourly limit · UI · M
- [x] CAM-013 · Phone push notifications through the ntfy app, snapshot included, test button, hourly limit · UI · M

### 0.3.0 · build 2026.12.11-3
- [x] CAM-009 · Real camera service: ffmpeg reader, motion in zones, alerts, auto-reconnect on frozen feeds · Infra · L
- [x] CAM-010 · Recording without re-encoding: rolling 5-second pieces, pre-record buffer, retention cleanup · Infra · L
- [x] CAM-011 · Console page on the real server: sign-in, add/delete cameras, live tiles, settings, playback · UI · L

### 0.2.0 · build 2026.12.11-2
- [x] CAM-008 · Classic desktop look (Windows-forms style, small rounded buttons, Back/Next/Finish) · UI · M

### 0.1.0 · build 2026.12.11-1
- [x] CAM-001 · Live camera wall with FPS, motion meter and REC badge per camera · UI · M
- [x] CAM-002 · Motion detection tab: drawn zones, trigger range, gain, detector, check interval, noise, live motion meter · UI · L
- [x] CAM-003 · Alerts tab: movement / no-movement, interval, minimum duration, actions list · UI · M
- [x] CAM-004 · Recording tab: modes, pre-record buffer, keep-after-motion, min/max length, calibration delay, encoder · UI · M
- [x] CAM-005 · Recordings rail with thumbnails, playback, and event log · UI · M
- [x] CAM-006 · Copy settings to other cameras; About and Info sections · UI · S

## ⚪ Dropped
