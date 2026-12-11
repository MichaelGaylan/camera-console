# Camera Console — Build list

## 🔴 Needs you
- [ ] CAM-007 · Pick the app's name ("Camera Console" is a working name) · Docs · S · added 2026-12-11
- [ ] CAM-014 · Install on the camera PC: download and run the setup file (docs/USER-GUIDE.md sections 1–2) · Infra · S · added 2026-12-11
- [ ] CAM-015 · Bring your cameras over from iSpy: Add camera → Import from iSpy → pick objects.xml (0.8.0 and later) · Data · S · added 2026-12-11 — steps in docs/USER-GUIDE.md section 3
- [ ] CAM-016 · Set up alert email: make a Gmail app password, enter it in Settings → Email, send a test · Infra · S · added 2026-12-11 — steps in docs/USER-GUIDE.md section 6
- [ ] CAM-017 · Set up phone push: install ntfy on iPhone, subscribe to the topic in Settings → Phone push, send a test · Infra · S · added 2026-12-11 — steps in docs/USER-GUIDE.md section 6
- [ ] CAM-038 · Tell Claude the model of each camera you want to talk through (Night Owl model numbers are on the label or in the Night Owl app), so we can check two-way audio support · Data · S · added 2026-12-11 — from 0.8.0, Add camera → Brand and model shows Talk support for each brand and Night Owl model

## 🔵 Build list
- [ ] CAM-035 · Plugins: drop-in add-ons that run on alerts (e.g. person/vehicle detection, custom scripts) · Infra · L · added 2026-12-11
- [ ] CAM-036 · Talk: speak through a camera's speaker from the console (only cameras with two-way audio; needs CAM-037 for iPhone) · UI · L · added 2026-12-11
- [ ] CAM-037 · HTTPS for the console on your home network (iPhone only allows the microphone on secure pages) · Safety · M · added 2026-12-11
- [ ] CAM-025 · Camera schedules and an Apply Schedule button (turn cameras or alerts on and off by time of day, like iSpy) · UI · L · added 2026-12-11
- [ ] CAM-021 · Code-sign the setup program so Windows stops showing "Windows protected your PC" (needs a signing certificate, paid) · Infra · M · added 2026-12-11

## 🟡 Hold

## 🟣 Done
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
