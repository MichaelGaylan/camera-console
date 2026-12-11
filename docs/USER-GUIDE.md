# Camera Console — User guide

Version 0.3.0 · build 2026.12.11-3

Camera Console replaces iSpy. It runs on your camera computer and you use it from any web browser on your home network, including your iPhone.

## 1. Install (once, on the camera computer)

1. **Install Node.js.** Open PowerShell and run `winget install OpenJS.NodeJS.LTS`.
2. **Install ffmpeg.** In PowerShell, run `winget install Gyan.FFmpeg`. Close and reopen PowerShell afterwards.
3. **Get Camera Console.** On GitHub, open the `camera-console` repository, click **Code → Download ZIP**, and unzip it to `C:\CameraConsole`. Or use `git clone` if you have Git.
4. **Install its parts.** In PowerShell: `cd C:\CameraConsole`, then `npm install`.
5. **Start it.** Double-click `start-camera-console.bat`. A black window opens and stays open while the console runs.
6. If Windows Firewall asks, allow access on **Private networks** so your phone can connect.

## 2. First sign-in

Open `http://localhost:8080` on the camera computer. The first time, it asks you to choose a password. Use that same password on every device.

To open it on your iPhone, find the computer's address: in PowerShell run `ipconfig` and look for **IPv4 Address** (for example `192.168.1.20`). Then open `http://192.168.1.20:8080` in Safari. You can use **Share → Add to Home Screen** to get an app icon.

## 3. Add a camera

Click **Add camera** at the top.

- **Name:** what the tile shows.
- **Substream address:** the camera's small stream, used for live view and motion. It keeps CPU use low.
- **Main stream address:** the full-quality stream, used for recordings. If you leave it empty, the substream is recorded.

To copy an address from iSpy, open the camera's settings in iSpy, then the source **…** button. Addresses usually look like `rtsp://user:password@192.168.1.50:554/...`. To find the right ending for a brand, look the model up at ispyconnect.com/cameras.

After you add a camera, its settings window opens on the **Motion detection** tab.

## 4. The camera window

Tap a camera tile to open it. Use the tabs, or **Back** and **Next**, to move through them. Changes save as you go. **Finish** closes the window.

### Detection zones (left side)

- Drag on the picture to draw a box. Only motion inside the boxes counts. With no boxes, the whole picture counts.
- Tap a box to select it, then click **Delete selected zone**. **Clear all zones** removes every box.
- The bar under the picture is the **motion meter**. The green band is your trigger range, and the black line is the current motion level. The text under it says whether the current level counts.

### Camera tab

Name, on/off, the two stream addresses, and the **frame rate** for live view and motion (5 is a good start). Recordings always keep the camera's own frame rate. **Delete this camera** asks you to click twice. The camera's recordings are kept.

### Motion detection tab

| Setting | What it does |
|---|---|
| Detector | **Two frames** reacts to anything that moved since the last check. **Background model** learns the empty scene and also catches slow movement. **Off** turns motion detection off. |
| Trigger range | Motion counts only between the low and high numbers. Low ignores leaves and small changes. High ignores headlights and the lights going off. |
| Gain | Multiplies the motion level. Raise it if a person walking through a zone doesn't reach the low number. |
| Check every (ms) | How often frames are compared. |
| Suppress camera noise | Smooths out grainy night pictures. |
| Show | Paints the changed pixels or a motion grid on the picture, to help with tuning. |
| Hold motion (s) | Keeps motion "on" this long after the last movement. |

**How to tune:** have someone walk through a zone while you watch the meter. Adjust the gain until they land inside the green band. Then check that trees and passing headlights stay outside it.

### Alerts tab

| Setting | What it does |
|---|---|
| Alerts enabled | Turns alerts on or off for this camera. |
| Show banners | Lets banner actions appear on open console pages. |
| Alert when | **Movement is detected**, or **No movement for the interval** (to watch something that should be moving). |
| Alert interval (s) | After one alert, wait this long before alerting again. |
| Motion must last (s) | Ignore motion shorter than this. |
| Actions | What happens on an alert, or when it ends: show a banner, play a chime, flash the tile, write to the event log, or call a web address. |

Banners, chimes and flashes appear on any console page that's open. Chimes only play after you've tapped or clicked the page once, because browsers block sound until then. **Call a web address** sends the alert as JSON (camera, event, reason, level, time) to the address you enter.

### Recording tab

| Setting | What it does |
|---|---|
| Recording mode | **No recording**, **On motion**, **On alert**, or **Continuous**. |
| Buffer before (s) | Seconds kept from before the trigger. |
| Keep after motion (s) | The clip continues this long after the last movement. |
| Clip length Min / Max (s) | Every clip is at least Min and at most Max long. Continuous mode starts a new clip at each Max. |
| Calibration delay (s) | Motion is ignored this long after the camera connects or reconnects. |
| Record the camera's audio | Includes sound if the camera has a microphone. |

Video is copied straight from the camera and never re-encoded, so recording uses very little CPU. Clips are joined from 5-second pieces, so a clip can start up to 5 seconds before the buffer.

### Copy To…

Copies this camera's motion settings, zones, alerts and recording settings to the cameras you tick.

## 5. Recordings and events

The **Recordings** panel lists clips newest first, grouped by day. Use the drop-down to show one camera. Click a clip to play it. **Delete recording** asks you to click twice.

The **Events** panel shows connections, reconnections, alerts and saved recordings.

## 6. Settings

- **Keep recordings for (days):** older recordings are deleted automatically, once an hour.
- **ffmpeg program:** leave as `ffmpeg`, or give the full path to `ffmpeg.exe`. Restart the console after changing it.
- **Change password:** enter the current password and a new one.

## 7. Frozen feeds

If a camera stops sending pictures for 12 seconds, the console reconnects to it by itself. If it fails again, it waits a little longer each time, up to 30 seconds. The Events panel shows each reconnect. You no longer need a scheduled restart. If the console program itself ever stops, `start-camera-console.bat` starts it again after 5 seconds.

## 8. Start automatically

Use Task Scheduler with **Create Task…**:

- **General:** name it Camera Console, and choose **Run only when user is logged on**.
- **Triggers:** **At log on**.
- **Actions:** **Start a program**, and pick `C:\CameraConsole\start-camera-console.bat`.
- **Settings:** set "If the task is already running" to **Do not start a new instance**.

## 9. Where things are kept

Everything is in the `data` folder next to the program:

- `config.json`: your settings and camera addresses, including camera passwords.
- `clips`: your recordings.
- `segments`: the short rolling buffer.
- `events.jsonl`: the event log.

Keep this folder private, and don't upload it to GitHub (it's already excluded). To move to a new computer, copy the whole `data` folder.

## 10. Running alongside iSpy

Each camera now gets two connections, one for the substream and one for the main stream. Some cameras allow only a few connections at once. If a camera keeps reconnecting while iSpy is also open, close iSpy.
