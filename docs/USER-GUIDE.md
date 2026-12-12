# Camera Console — User guide

Version 0.20.0 · build 2026.12.12-27

Camera Console replaces iSpy. It runs on your camera computer and you use it from any web browser on your home network, including your iPhone.

## 1. Install (once, on the camera computer)

You only download one file. It has everything inside, so there is nothing else to install and no PowerShell.

1. **Download.** On the camera computer, open [the latest release](https://github.com/MichaelGaylan/camera-console-releases/releases/latest) (no GitHub sign-in needed). Under **Assets**, click **CameraConsole-Setup-0.18.0.exe** (the number changes with each version).
2. **Run it.** Double-click the downloaded file. If Windows shows **Windows protected your PC**, click **More info**, then **Run anyway**. When Windows asks "Do you want to allow this app to make changes", click **Yes**.
3. **Click through.** Click **Next** on each page, then **Install**, then **Finish**. The console opens in your browser.

One page, **Web address**, shows the console's address, such as `http://localhost:8765`. Setup picks a number (the port) that no other program on the computer uses, so it never clashes with iSpy, which uses 8080. Leave it as it is. Upgrades keep the same address.

Setup does all of this for you:

- Installs to `C:\CameraConsole`, with Node.js and ffmpeg included.
- Runs the console in the background as a Windows service. It starts by itself when the computer starts, even before anyone signs in, and restarts by itself if it ever stops. There is no black window to keep open.
- Lets phones on your home network reach it (Windows Firewall, **Private** networks only).
- Adds a **Camera Console** folder to the Start menu: **Open**, **Restart**, **Reset console password**, **Settings and recordings folder**, **User guide**, **Camera Finder** and **Uninstall**, plus desktop shortcuts for the console and Camera Finder if you leave that box ticked.

**If you installed it by hand before** (ZIP download, `npm install`, `start-camera-console.bat`): just run setup. It installs into the same `C:\CameraConsole` folder, keeps your `data` folder (settings, cameras, recordings), removes the old program files, and closes the old black window. If you made a Task Scheduler task for the .bat file, delete it: open Task Scheduler, find the task under **Task Scheduler Library**, right-click it and choose **Delete**. Node.js and ffmpeg from winget can stay, or you can remove them in **Settings → Apps**.

## 2. First sign-in

On the camera computer, open Start menu → **Camera Console → Open Camera Console** (or the desktop shortcut). The first time, it asks you to choose a password. Use that same password on every device.

**Signing in.** Type the password and click **Sign in**. Tick **Show password** to see what is in the box: browsers sometimes fill in an old saved password by themselves, and typing after it adds to it. A red **Caps Lock is on** line shows when it is. If the password is refused, the message says how many characters were in the box, so you can spot an extra one. Spaces at the start or end of a password don't count (handy when you paste it from a note). Every refused sign-in is noted in the Log with the device's address.

To open it on your iPhone, look under the password box, or at **About**: the console shows its phone address there, for example `http://192.168.1.20:8765`. Type that into Safari on a phone that's on the same Wi-Fi. You can use **Share → Add to Home Screen** to get an app icon.

**Forgot the password?** On the camera computer, open Start menu → **Camera Console → Reset console password** and click **Yes**. A black window says "Password removed" and closes by itself. Open the console again and it asks you to choose a new password (a console page that was already open asks too, the next time you click **Sign in**). Your cameras and settings stay. If you installed by hand before, the password you chose then is still the one in use.

**Moving and resizing windows.** On a computer, every pop-up window (the player, Settings, a camera's settings, Add camera, AI and people, Copy To…) works like a normal Windows window:

- **Move it:** press on the title bar (the white strip at the top with the window's name) and drag.
- **Resize it:** point at any edge or corner until the mouse pointer turns into a double arrow, then drag. The bottom-right corner has the small striped grip.
- **Fill the screen:** click **☐** next to **✕**, or double-click the title bar. Click **❐** (or double-click again) to put it back. Dragging a full-screen window by its title bar also puts it back.
- Each window opens where you last left it, on that computer. In the player, the video grows and shrinks with the window.

On a phone, windows stay full width and can't be moved.

**Arranging the cameras on the screen.** On a computer, you can put each camera where you want it on the live screen and make it bigger or smaller, like in iSpy. The buttons for this sit above the cameras, on the right.

- **Move a camera:** press on its picture and drag it to a new place. A short click still opens the camera's settings; only a drag moves it.
- **Resize a camera:** drag the small striped corner at its bottom right. Tiles snap to an even grid, so they line up neatly.
- Cameras never cover each other: a camera in the way slides down to make room.
- **Arrange** lines all the cameras up in even rows (handy as a starting point).
- **Save layout** keeps the cameras where they are now. Until you save, the line beside the buttons reads **Layout changed, not saved**, and **Undo changes** puts everything back where it was last saved.
- **Lock layout** saves the layout and locks it, so cameras can't be moved or resized by accident; the line reads **🔒 Layout locked**. Click **Unlock layout** to change it again.

The saved layout is kept on the camera computer, so it looks the same on every computer you open the console on, at any screen size, and in **Full screen**. A new camera goes below the others until you move it. On a phone the cameras show one under the other, in the order of the saved layout (top row first, left to right), and can't be dragged.

## 3. Add a camera

Click **Add camera** at the top. The window has four tabs, one for each way to add a camera. To find cameras you don't know the address of, use **Camera Finder** (next section): it finds them, then fills in this window for you. The boxes at the bottom (**Name**, **Substream address**, **Main stream address**) are what gets saved; the tabs fill them in for you.

- **Substream address:** the camera's small stream, used for live view and motion. It keeps CPU use low.
- **Main stream address:** the full-quality stream, used for recordings. If you leave it empty, the substream is recorded.

### Camera Finder (find every camera on your network)

Camera Finder is a small app that comes with the console. It looks for cameras and recorders everywhere this computer can reach, wired and Wi-Fi, and on other address ranges you name, then gets each camera's addresses and sends it to the console. It puts every way of finding a camera in one window: the network scan, the ONVIF search, Brand and model with **Find working address**, and Import from iSpy.

**Open it:** Start menu → **Camera Console → Camera Finder** (or the **Camera Finder** shortcut on the desktop). It opens in its own window. It runs only on this computer, needs no password, and closes by itself a few minutes after you close its window.

**Scan the network** (left side):

1. Under **Networks this computer is on**, each network is ticked, with its kind (**Wi-Fi** or **Wired**) and the range it scans, for example `192.168.1.0/24`. Virtual adapters (Hyper-V, WSL, VPNs) start unticked.
2. **Extra ranges:** type more ranges if your cameras are on another network, separated by commas. Any of these work: `192.168.0.0/24`, `192.168.0.*`, `192.168.0.10-60`, `10.0.0.5`. Only home-network addresses (`192.168.x.x`, `10.x.x.x`, `172.16.x.x` to `172.31.x.x`) can be scanned, at most 1,024 addresses per range.
3. Tick **Also try common home ranges** to also scan the ranges routers usually hand out (`192.168.0.x`, `192.168.1.x`, `10.0.0.x` and others). It is slower, about a minute more.
4. **Network speed:** pick **Slow or weak Wi-Fi** if this computer is on weak Wi-Fi, so it waits longer for each device.
5. Click **Scan**. The bar shows progress; **Stop** ends it early and keeps what was found. A scan of one network takes about 10 to 30 seconds.

The list shows cameras and recorders first. **What** says **Camera**, **Recorder (DVR/NVR)**, **App-only camera** (Wyze, Ring, Arlo, Nest, Blink and similar, which usually work only in their maker's app), or **Router**. An **ONVIF** tag means the camera answered ONVIF. **Maker** says who made it and how that was found: from the device's network card ID (MAC address), its own web page or video service, ONVIF, or its ports. Tick **Show other devices too** to also list phones, TVs and printers.

Under the bar, notes in yellow help with what was found. If a second router shows up, the note says how to see the cameras plugged into it. If a range you typed had nothing in it, the note says why that can happen: this computer can only reach cameras behind a separate router when that router is set to **Access point** (or **Bridge**) mode, or when the camera recorder is plugged into the main router.

**Get a camera's addresses** (right side, **Camera**):

1. Click a camera in the list. The **Camera** box shows what is known about it, with a link to open the device's own web page.
2. Enter the camera's **User** and **Password**.
3. If the camera answered ONVIF, the **Ask the camera (ONVIF)** tab is open: click **Get addresses**, and the camera reports its own stream addresses. The first result, **best pair**, has the full-quality main stream and the small substream.
4. Otherwise, the **Brand and model** tab is open with the brand filled in when it was recognized. Check the **Brand** (pick **Other / not listed** if it isn't there) and the **Model**, then click **Find working address** to try each of that brand's address patterns on the camera (up to about 20 seconds). **Fill in addresses** just shows the patterns.
5. A picture from the camera appears at the top when an address works. Click **Show picture** on any address to see that one, so you can tell which camera it is.
6. Click **Add to Camera Console**. The console opens (sign in if it asks) with the **Add camera** window filled in on the **Paste addresses** tab. Check the **Name**, then click **Add**. **Copy** copies the addresses instead.

The top right of Camera Finder says whether the console is running on this computer, with a link to open it.

**ONVIF search** tab: the quick 3-second ONVIF search of this computer's own network. Click **Search**, then **Use this camera** on one. (**Scan network** does this search too, and also asks each address on other ranges directly, which the quick search can't.)

**Import from iSpy** tab: click **Choose File**, paste `%APPDATA%\iSpy\XML` into the file window's address bar, press Enter and pick **objects.xml**. Each iSpy camera shows its addresses with **Show picture**, **Copy** and **Add to Camera Console**. To bring in all iSpy cameras at once, use **Add camera → Import from iSpy** in the console instead (below).

### Import from iSpy (fastest if iSpy is on this computer)

1. Click **Import from iSpy**, then **Choose File**.
2. In the file window's address bar, paste `%APPDATA%\iSpy\XML` and press Enter. Pick **objects.xml**.
3. The list shows each iSpy camera with its addresses. The user name, password and RTSP mode from iSpy's camera settings come along too. iSpy keeps one address per camera, so the console guesses the substream from it when it knows the pattern (for example `subtype=0` becomes `subtype=1`). Untick any camera you don't want, then click **Add checked cameras**.

If a guessed substream turns out to be wrong, the console uses the main address for live view by itself (with **Connection** set to **Automatic**, the standard). The file holds your camera passwords. The console reads it once and doesn't keep it.

### Import a camera list from another Camera Console

When you set up the console on a new computer, bring all your cameras over at once with **Settings → Export / Import** (see section 6). This tab's **Import from iSpy** has a link to it.

### Brand and model

1. Pick the **Brand**, and the **Model** if the brand has a list (pick **Not sure** if you don't know).
2. Enter the camera's (or recorder's) **IP address**, **User** and **Password**. For a recorder, **Channel** is the camera's number on it. Leave **Port** empty unless you changed it in the camera.
3. Under the fields you'll see notes for that brand, including whether the camera can **Talk** (two-way audio) and how.
4. Click **Fill in addresses** to fill the boxes from the brand's usual pattern, or **Find working address** to have the console try every pattern for that brand on the camera (up to about 20 seconds). Patterns that work show **works** with the picture size. Click **Use these** on the one you want.

**Night Owl:** Night Owl says its recorders don't support other software, but many still answer. If iSpy shows your Night Owl cameras today, use **Import from iSpy**, or **Find working address** with Model **Not sure**. Night Owl cameras talk (two-way audio) only in the Night Owl app.

### Search my network

Click **Search**. Cameras that answer ONVIF show up after about 3 seconds. Pick one, enter its user and password, and click **Get addresses**: the camera reports its own stream addresses. Many cameras need ONVIF turned on first in their own settings, and Night Owl recorders usually don't answer. This search only reaches this computer's own network; **Camera Finder** (above) also finds cameras on other networks and ones without ONVIF.

### Paste addresses

Type or paste the addresses yourself. Addresses usually look like `rtsp://user:password@192.168.1.50:554/...`. To copy one from iSpy by hand: right-click the camera, choose **Edit**, click the **…** button next to **Video Source**, and copy the address from the selected tab (usually **FFMPEG** or **VLC**).

After you add a camera, its settings window opens on the **Motion detection** tab.

## 4. The camera window

Tap a camera tile to open it. Use the tabs, or **Back** and **Next**, to move through them. Changes save as you go. **Finish** closes the window.

### Detection zones (left side)

Only motion inside your zones counts. With no zones, the whole picture counts. Under the picture, **Box** and **Shape** pick what a new zone looks like.

- **Draw a box:** with **Box** picked, drag on the picture.
- **Draw an odd shape:** pick **Shape**, then click points around the area you want watched (for example just the driveway slab, leaving out the trees). Close it by clicking the first point (the big blue dot), double-clicking, pressing Enter, or clicking **Finish shape**. **Cancel** or Esc throws the unfinished shape away. A shape needs at least 3 points and can have up to 40.
- **Select a zone:** click inside it. Its grab handles appear: small squares on the corners and edge middles of a box, round dots on each point of a shape. The text under the picture says what you can do with the selected zone.
- **Resize a box:** drag a corner handle (width and height) or an edge handle (one side). The pointer changes to arrows over a handle.
- **Reshape a shape:** drag any of its dots. On a computer, double-click an edge to add a point there, or double-click a dot to remove it.
- **Move a zone:** drag from inside it.
- **Delete:** select a zone, then click **Delete selected zone** (or press Delete). **Clear all zones** removes every zone.
- To draw a new box that starts on top of an existing zone, hold Shift while you drag.
- AI checks (AI tab) also follow the real outline of a shape: something beside the shape but inside the rectangle around it doesn't count.
- The bar under the picture is the **motion meter**. The green band is your trigger range, and the black line is the current motion level. The text under it says whether the current level counts.

### Camera tab

Name, on/off, the two stream addresses, the camera's **User name** and **Password** (only needed when the addresses don't already include them, like `rtsp://user:pass@…`), **Connection**, and the **frame rate** for live view and motion (5 is a good start). Recordings always keep the camera's own frame rate.

**Connection** is how the console talks to the camera. **Automatic** (the standard) tries TCP first, then UDP, and if the substream never gives a picture it uses the main stream for live view instead. Pick **TCP** or **UDP** only if you know the camera needs one of them.

**Camera status** at the bottom says what the camera is doing. When it can't connect, it says **why** in plain words, when it last tried, and what ffmpeg (the video reader) said. The same reason shows on the camera's tile on the main screen.

Addresses that give a single still picture per visit (iSpy's "JPEG" cameras, like `http://…/snapshot.jpg`) work too: the console asks for a new picture up to 5 times a second. They can't be recorded as video, so add the camera's RTSP address as the main stream if you want recordings.

**Delete this camera** asks you to click twice. The camera's recordings are kept.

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
| Actions | What happens on an alert, when it ends, or (with AI) when someone known is seen: show a banner, play a chime, flash the tile, write to the event log, send an email, send a phone push, call a web address, or switch a relay or gate. |

Banners, chimes and flashes appear on any console page that's open. Chimes only play after you've tapped or clicked the page once, because browsers block sound until then. **Send an email** and **Send a phone push** use the accounts you set up in **Settings** (see section 6), and include a snapshot from the camera. If one isn't set up yet, or the hourly limit is reached, the Events panel says why it wasn't sent. **Call a web address** sends the alert as JSON (camera, event, reason, level, time, and with AI the known names, plates read and what was unknown) to the address you enter. **Switch a relay or gate** simply visits the address you enter, which is how most smart relays and gate openers are switched (for example a Shelly relay: `http://192.168.1.60/relay/0?turn=on&timer=3`). Use it with **When known (AI)** to open a gate for family (see section 7).

To get a push on your phone for every camera, add **Send a phone push** to one camera, then use **Copy To…** with **Alerts** ticked.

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

### AI tab

Lets the AI look at the picture before an alert goes out. Turn AI on first in **AI and people** (section 7).

| Setting | What it does |
|---|---|
| Let AI look before alerting | When motion is detected in a zone, the AI checks the picture first. |
| Look for | **People**, **Vehicles** and **Animals**. Motion with none of these in a zone (shadows, rain, swaying trees) gives no alert; the Events panel notes it at most once a minute. Things outside every zone are ignored, so a car parked outside the zones doesn't count. |
| Alert when | **Any of these is seen**, or **Someone not on the lists below is seen**. With the second, family arriving gives no alert, only the **When known (AI)** actions. |
| Known here | Which lists count as known on this camera, like **Family** for the front door or **Gate access** for the gate. |
| Recognise | **Faces** and **Number plates**, if they're turned on in **AI and people**. |
| Use the main stream for faces and plates | Takes one sharp picture from the main stream for faces and plates. Reads them from further away, but each check takes 1 to 3 seconds longer. |
| Minimum sureness | How sure the AI must be (0.2 to 0.95). 0.5 is a good start. |
| Test now | Checks the current picture and says what would happen. |

How it decides: each person whose face matches someone on a known list is known; any other person (including a person whose face can't be seen) is unknown. Each vehicle whose plate matches someone's plate is known; any other vehicle is unknown. Animals always count as unknown. If everyone and everything seen is known, the **When known (AI)** actions run (for example opening the gate); if anything is unknown, the alert goes out, saying who was recognised and what wasn't, like "Gaylan, unknown person".

### Copy To…

Copies this camera's motion settings, zones, alerts (including the AI tab) and recording settings to the cameras you tick.

## 5. Recordings and events

The **Recordings** panel holds every saved clip as a picture with its start time, length and camera, newest first, grouped by day. Tap a clip to play it.

**Where the panel sits.** On a computer, the three small buttons at the top of the panel dock it **left**, at the **bottom** or **right**. **✕** hides it, and the **Recordings** button at the top of the page brings it back. The console remembers your choice on each computer. On an iPhone, the panel slides up from the bottom: tap **Recordings** at the top of the page to open it, and **✕** (or tap the dimmed live view) to close it.

**Make it bigger.** On a computer, drag the panel's inner edge (the one next to the cameras; it turns blue under the mouse). Docked left or right, a wider panel shows more clips in each row, like iSpy. Docked at the bottom, drag its top edge to make it taller. The small striped bar just above **All On / All Off** drags too: pull it up to give the buttons and the **Events** list more room, or down to see more clips. Double-click that bar to put it back to normal. Each size is remembered on that computer.

**Toolbar:**

- **◀ 1 / 3 ▶** pages through the clips, 60 at a time. ◀ goes to newer clips, ▶ to older ones.
- **Find** opens the search row: type part of a camera name or a trigger (`motion` or `alert`), pick a camera, pick a day, or tick **Kept only**. **Clear** shows everything again. While a search is on, the button reads **Find (on)** and the count at the top shows, for example, "50 of 150".
- **Select** lets you tick several clips (or **Select this page**). Then **Delete** removes them (click twice to confirm), and **Keep** marks them so they are never deleted automatically. Kept clips have a blue **KEEP** label. Selecting only kept clips turns the button into **Don't keep**. Tap **Done** to go back to playing clips.

**Play bar.** The bar under the video always stays on screen (it doesn't hide like a normal video player's). From left to right:

- **▶ / ❚❚** plays or pauses. Clicking the picture or pressing the space bar does the same.
- The time, for example **0:38 / 0:56**.
- **The play line.** The line graph along it shows how much motion the camera saw in each second of the clip: low where nothing moved, rising to its highest point where the most movement was, and back down. Click or drag anywhere on it to jump there. The part already played is brighter, and the white upright line is where you are now. A thin dotted mark shows the trigger, the moment the alert or motion started the recording (everything before it is from the buffer). The **←** and **→** keys jump back or forward 5 seconds.
- **🔊** turns the sound on or off, and **⛶** fills the screen with the video and its play bar (on an iPhone, the phone's own full-screen player opens instead).

The motion graph is saved with each recording made from version 0.18.0 on. Older recordings show a plain play line with the trigger mark.

**Player.** **◀ Newer** and **Older ▶** step through the clips, across pages. **Keep** marks this clip (it changes to **Kept ✓**; tap again to stop keeping it). **Delete recording** asks you to click twice.

**Clips that show a black picture.** Many cameras (Night Owl among them) record in H.265. iPhone Safari plays those as they are, but Chrome and Edge on most Windows PCs can't. When that happens, the player says "This clip is H.265, which this browser can't show. Making a viewing copy…" and a few seconds later the picture appears. The line under the video then ends with "Showing a viewing copy". The copy is only for watching: your recording is never changed, and only the newest 12 copies are kept, in a temporary folder that doesn't count toward the recordings size limit. **Keep** and **Delete recording** still act on the original.

**All On / All Off** turn every camera on or off at once, like the **Camera active** box in each camera's settings. **All Off** asks you to click twice. Recording and alerts stop while a camera is off.

The **Events** list under the clips shows connections, reconnections, alerts and saved recordings.

## 6. Settings

Click **Settings** at the top. Its tabs match iSpy's Settings window: **General**, **Storage**, **Messaging**, **Email**, **Phone push**, **Connection alerts**, **IP access**, **Logging** and **Colors**, plus **Updates** and **Export / Import**. On a phone the tabs wrap onto several rows. **Save** keeps the changes on every tab. If something can't be saved (for example a folder the console can't write to), a red line under the tabs says why, and nothing is changed.

### General

- **Console name:** shown at the top left, in the browser tab, and at the end of alert emails (iSpy calls it Server Name). Leave it empty to show "Camera Console".
- **Keep recordings for (days):** older recordings are deleted automatically, once an hour. Clips marked **Keep** in the Recordings panel are never deleted automatically.
- **ffmpeg program:** leave as `ffmpeg` to use the copy that came with setup, or give the full path to another `ffmpeg.exe`. Restart the console after changing it (Start menu → **Camera Console → Restart**).
- **Change password:** enter the current password, then the new one twice, and click **Save**. Leave all three boxes empty to keep the password you have. If the current password is wrong or the two new ones differ, a red line says so and nothing is saved. After a change, a note at the bottom right says to use the new password, and the Log notes the change.

### Storage

| Setting | What it does |
|---|---|
| Recordings folder | Where new recordings are saved, for example `E:\Webserver\Media\Camera Console`. Leave it empty to use `C:\CameraConsole\data\clips`. Each camera gets its own folder inside. Recordings saved before a change stay where they are and still play. |
| Size limit (GB) | When all recordings together take more than this, the oldest are deleted, every 10 minutes. Kept clips are never deleted. 0 means no limit. Recordings are still deleted after the days in General. |
| Archive folder | Optional. Recordings you mark **Keep** are also copied here, as `<archive>\<camera>\<yyyy-mm-dd>\<time>.mp4`, as soon as you mark them (and every 10 minutes, in case a copy failed). The console never deletes archive copies. It must be outside the recordings folder. |

When you click **Save**, the console checks that it can create and write to each folder. Use a drive on the camera computer. The console runs as a Windows service, which usually can't reach network drives or mapped drive letters.

### Messaging

Your own wording for alert emails and pushes. Click a tag to add it where the cursor is in the last box you typed in.

| Tag | Becomes |
|---|---|
| [EVENT] | Alert, Alert ended, Camera offline, Camera back online, or Test alert |
| [CAMERA] | The camera's name (iSpy's [OBJECTNAME] works too) |
| [REASON] | Why, for example "motion level 23" or "no picture for 60 s" |
| [TIME], [DATE] | When it happened, in the camera computer's format |
| [SERVER] | The console name from General |

**Link to add** is optional: it's added to the end of each email, and tapping a push in the ntfy app opens it. The console's own address on your network, such as `http://192.168.1.10:8765`, is a good choice. **Reset to the standard wording** puts the original text back. The test buttons on the Email and Phone push tabs use this wording too.

### Email

Alert emails are sent from a mail account you own. For Gmail:

1. Turn on 2-Step Verification for the Google account, if it isn't on already.
2. Open myaccount.google.com/apppasswords, create an app password named Camera Console, and copy the 16 letters.
3. In **Settings → Email**, enter mail server `smtp.gmail.com`, port `587` (SSL unticked), your Gmail address as the user name, and the app password as the password.
4. In **Send to**, enter the address or addresses to email, separated by commas.
5. Click **Save and send a test email**. Check the inbox, and the spam folder the first time.

| Setting | What it does |
|---|---|
| Mail server, Port, SSL | Your mail provider's outgoing (SMTP) server. Port 587 with SSL unticked works for most. Tick SSL only for port 465. |
| User name, Password | The account to send from. The password is kept only on the camera computer. The box shows "Saved" instead of the password. Leave it empty to keep the saved one. |
| From | The sender address. If empty, the user name is used. |
| Send to | Who gets the emails. Separate several addresses with commas. |
| Most per hour | After this many emails in an hour, more are skipped and the Events panel says so. |
| Attach a snapshot | Adds a picture from the camera at the moment of the alert. |

### Phone push

Pushes go through **ntfy**, a free app for iPhone and Android, with no account needed.

1. On your iPhone, install **ntfy** from the App Store and allow notifications.
2. In the app, tap **+**, type the **Topic** shown in **Settings → Phone push**, and tap **Subscribe**. Leave the server as ntfy.sh.
3. In the console, click **Save and send a test push**. It should appear on your phone within a few seconds.

| Setting | What it does |
|---|---|
| Topic | Your private channel name. A long random one is made for you. Anyone who knows it can read your alerts, so don't share it. If you change it, subscribe again in the app. |
| Server | Leave as `https://ntfy.sh`, unless you run your own ntfy server. |
| Access token | Only for a private ntfy server that requires sign-in. Kept only on the camera computer. |
| Priority | **Urgent** and **High** make a sound. **Urgent** can break through Focus modes if you allow it in the ntfy app. Alert-ended pushes use Normal at most. |
| Most per hour | After this many pushes in an hour, more are skipped and the Events panel says so. |
| Include a snapshot | Adds a picture from the camera. With ntfy.sh, the picture passes through ntfy.sh's servers and is deleted from them after a few hours. Untick it if you'd rather not. |

### Connection alerts

| Setting | What it does |
|---|---|
| Camera offline after (s) | When an active camera has sent no picture for this long, the console tells you once: a banner, an Events line, and the email and/or phone push you tick. |
| Also tell me when it's back online | Sends a second message when the picture comes back. |
| Frozen feed after (s) | If no picture arrives for this long, the console reconnects to the camera. 12 is the standard. Raise it for slow Wi-Fi cameras. |

### IP access

Devices listed here can use the console without the password, like iSpy's IP Access list. Separate entries with commas:

- an exact address: `192.168.1.20`
- a wildcard: `192.168.1.*`
- a range: `192.168.1.0/24`
- `localhost`: the camera computer itself.

Anyone using a listed device gets full access, so list only your own devices, and give your phone a fixed address in your router first (otherwise its address can change). Lists that are too broad, like `*` or `10.0.0.0/8`, are refused. The tab shows the address of the device you're using. On a trusted device, **Sign out** is hidden.

### Logging

- **Save the event log to a file:** writes the Events panel to `events.jsonl` in the data folder.
- **Keep logs for (days)** and **Largest log size (KB):** older lines are removed first, at start-up and every 6 hours.
- **Download the event log** saves it as a text file.

### Colors

Pick the colors for **Motion** (changed pixels and the motion grid in the camera window), **Alert** (the flashing border on a camera tile) and **Detection zones**. The page previews them as you pick. **Reset colors** puts the originals back.

### Updates

![Settings, Updates tab](images/settings-updates.png)

| Setting | What it does |
|---|---|
| Check for updates (every 6 hours) | The console asks for a newer version a minute after it starts and then every 6 hours. When there is one, an orange **Update available** button appears in the Recordings panel, or on the top bar when that panel is hidden (see section 12). On as standard. |
| Install updates by themselves | Installs a new version without asking, in the hour you pick. On as standard. |
| Install between | The hour for automatic installs, 3 AM to 4 AM as standard (the camera computer's own clock). If a camera is recording, the console waits and tries again every 5 minutes within that hour; if the hour passes, it tries the next night. |

The line under the settings says which version you have and when the console last checked. **Check now** asks straight away, and the answer appears right beside the button: **You have the newest version**, **Version x.y.z is available**, or why the check failed.

While an update installs, the console is offline for about a minute: no live view, motion detection or recording. Your cameras, settings and recordings are kept.

### Export / Import

Use this to set up another computer the same way, or to keep a copy of your camera setup.

**Export camera list** saves one file, named like `camera-list-2026-12-12.json`, to your Downloads folder. It holds every camera with all its settings: name, addresses, user name, connection, motion settings, **detection zones (boxes and shapes)**, alerts and their actions, recording, the AI tab, and the screen layout (including whether it's locked). It does not hold console-wide settings (email, push, storage folders and the rest of Settings), the people and face lists from **AI and people**, or recordings.

**Camera passwords.** As standard the file has **no camera passwords**: they are taken out of every address too, so the file is safe to keep anywhere, and after importing you type each camera's password again on its **Camera** tab. To bring them along, tick **Include camera passwords** and choose a **file password** (at least 8 characters, typed twice). The camera passwords are then locked inside the file with that file password (strong AES-256 encryption), and you need it to import them. It can't be recovered if you forget it; you can still import the cameras without their passwords. Keep a file with passwords somewhere private anyway. Every export and import is noted in the Log.

**Import camera list:**

1. On the new computer, open **Settings → Export / Import** and click **Choose File** under **Import camera list**. Pick the exported file.
2. The list shows each camera in the file, how many detection zones it has, and whether it will be a **new camera** or **update the camera with this name**. Untick any you don't want.
3. **Update cameras with the same name instead of adding a second one** (ticked as standard) changes a camera that already has that name, so its recordings stay with it. Untick it to add every camera as a new one.
4. **Use the screen layout from the file** (ticked as standard) puts the cameras where they were on the other computer.
5. If the file holds camera passwords, type its **file password**, or leave the box empty to import without them. A wrong file password imports nothing and says so.
6. Click **Import checked cameras**. The line beside the button says how many were added and updated, and the cameras start straight away.

When an updated camera's file entry has no password, the password already on this computer is kept.

### Full screen

On a computer, **Full screen** at the top shows the camera wall on the whole screen. Press **Esc** to leave. iPhone Safari doesn't allow full screen for web pages, so the button isn't shown there.

## 7. AI and people (add-ons)

Click **AI and people** in the top bar. Everything runs on the camera computer: no pictures, faces or plates are sent anywhere.

### Setup tab

1. Tick **Turn on AI**, and also **Read number plates** and **Recognise faces** if you want them, then click **Save**.
2. The first time, the console downloads the AI models (about 85 MB in all, once). The list shows each model and **Ready** when it's done. If a download fails, click **Download now** to try again.
3. Open each camera's **AI** tab (section 4) and tick **Let AI look before alerting**.

**Recognise faces** shows a notice first. Some places require notice or written consent before face prints are recorded (for example Illinois, Texas and Washington, and Portland, Oregon limits it). Put up a sign that cameras with face recognition are in use, only add people who agreed, and don't aim cameras at neighbours' property or public footpaths. Tick the box to confirm, then **Save**.

| Setting | What it does |
|---|---|
| Keep sightings (days) | Faces and plates that matched nobody are deleted after this many days (30 to start). |
| Face match strictness | How close a face must be to count as a match (0.3 to 0.8). 0.45 is a good start. Higher means fewer wrong matches, but family is called "unknown" more often. |
| Delete all face data… | Deletes every face picture and face print and turns face recognition off. People and their plates stay. |

The AI only runs when motion is detected, and a check usually takes well under a second, so it adds little load even with many cameras. If the AI ever fails or takes too long, the alert goes out as a plain motion alert, so you never miss one.

### People tab

Each person shows as a bar with their name, the lists they're on, their plates and how many face pictures they have. Click a name to open that person; clicking another name closes the one that was open, and clicking the open name closes it. Change the name, lists or plates there and click **Save**, or **Delete person**.

Add someone with **Add someone** at the bottom: their name, the lists they're on, and their number plates (separate several with commas), then **Add person**. The new person opens straight away. Then click **Add face photo** on the person and pick 3 to 5 clear photos of their face, looking at the camera, from your phone or computer. The console keeps the clearest face in each photo. Remove a face picture with its **✕**.

### Lists tab

Lists are groups like **Family**, **Neighbours** or **Gate access**. Each camera's AI tab chooses which lists count as known there. So the front door can know Family and Neighbours, while the gate only opens for Gate access. Click **Save lists** after changes.

### Seen recently tab

Faces and plates the cameras saw that matched nobody. Pick a person and click **Add** to teach the AI that this is them (a face picture taken by your own camera helps the most), or **Forget** to delete it.

### Opening a gate for family

1. In **AI and people → Lists**, make a list like **Gate access** and put family on it, with face photos and plates.
2. On the gate camera's **AI** tab: tick **Let AI look before alerting**, **Alert when: Someone not on the lists below is seen**, and tick **Gate access** under **Known here**.
3. On its **Alerts** tab: choose **When known (AI)** and **Switch a relay or gate (web address)**, enter the relay's address, and click **Add**.

The gate opens only when everyone seen is on the list; if a stranger is there too, you get an alert instead. Treat face and plate recognition as a convenience, not as a lock: a good photo or a copied plate can fool it.

## 8. Frozen feeds and cameras that won't connect

If a camera stops sending pictures for the time set in **Settings → Connection alerts** (12 seconds unless you change it), the console reconnects to it by itself. If it fails again, it waits a little longer each time, up to 30 seconds. When a camera first connects it gets up to 30 seconds for its first picture, since some cameras are slow to start. The Events panel shows each reconnect and why. You no longer need a scheduled restart.

If a tile keeps saying **Reconnecting…**, read the line under it (or open the camera: **Camera status** on the Camera tab):

| It says | What to do |
|---|---|
| refused the user name or password | Fix **User name** and **Password** on the Camera tab, or in the address. |
| doesn't have this stream address | The part of the address after the port is wrong. Use Add camera → Brand and model → **Find working address**. |
| camera is busy | Too many programs are watching it. Close iSpy or the camera's own viewer on this PC. |
| Nothing answered on that port | The port number is wrong, or RTSP is off in the camera or recorder. |
| didn't answer / can't reach that IP address | The camera is off, or its IP address changed (check your router's list of devices). |
| picture stopped coming | Weak Wi-Fi or a busy camera. Raise the time in **Settings → Connection alerts** for slow Wi-Fi cameras. |

The message also shows ffmpeg's own words; send them along if you ask for help. If the console program itself ever stops, Windows starts it again after 5 seconds.

## 9. Start, stop and restart

Nothing to set up: the console starts with Windows by itself.

- **Restart:** Start menu → **Camera Console → Restart**, then click **Yes**. Use this after changing the ffmpeg setting, or if something seems stuck.
- **Forgot the password:** Start menu → **Camera Console → Reset console password**, then click **Yes**. See section 2.
- **Camera Finder:** Start menu → **Camera Console → Camera Finder**. It closes by itself a few minutes after you close its window. See section 3.
- **Stop for a while:** press Windows+R, type `services.msc`, find **Camera Console**, right-click it and choose **Stop**. It starts again with the next restart of the computer, or choose **Start** there.

## 10. Where things are kept

Everything is in `C:\CameraConsole\data` (Start menu → **Camera Console → Settings and recordings folder**):

- `config.json`: your settings and camera addresses, including camera passwords, the mail password and the push topic.
- `clips`: your recordings, unless you chose another recordings folder in **Settings → Storage** Each recording is an `.mp4` with a `.jpg` picture and, from 0.18.0, a small `.json` file holding its motion graph.
- `segments`: the short rolling buffer.
- `events.jsonl`: the event log.
- `updates`: the newest downloaded setup file and its install log (`setup.log`).
- `ai.json` and `faces`: people, lists, plates, face prints and face pictures (AI and people). `models`: the AI models.

Keep this folder private, and don't upload it to GitHub. To move your cameras to a new computer, use **Settings → Export / Import** (section 6). To move everything (settings, people lists and recordings too), install there, then copy the whole `data` folder over (restart the console afterwards). Only administrators can change files in `C:\CameraConsole`, so Windows may ask for permission when you delete something there by hand.

What the console prints is in `C:\CameraConsole\logs`, which helps when something goes wrong.

## 11. Running alongside iSpy

Each camera now gets two connections, one for the substream and one for the main stream. Some cameras allow only a few connections at once. If a camera keeps reconnecting while iSpy is also open, close iSpy; the tile then says the camera is busy.

iSpy's own web page uses port 8080 (`http://localhost:8080` shows "iSpy is running"). The console uses a different port, 8765 unless setup had to pick another, so both can run at once.

## 12. Upgrading and uninstalling

From version 0.11.0 the console updates itself. You never need to download anything again.

- **Update available:** when a new version is out, an orange **Update available** button appears in the title bar of the **Recordings** panel (next to "Recordings" and the clip count), and a line in **Events** says so. If the Recordings panel is hidden (or closed, on a phone), the orange button shows on the top bar instead. While the update installs, it says **Updating…**.

  ![The Update available button at the top](images/update-button.png)

  1. Click **Update available**. A window shows the new version and what's new in it.
  2. Click **Install update**. The console downloads the setup file, checks that it arrived exactly as published (its checksum), and installs it.
  3. Wait about a minute. The page reloads by itself on the new version, and **Events** says "Updated from version … to …".

  ![The Update available window](images/update-window.png)

  Click **Later** to close the window; the button stays until you install. You can also install from **About → Updates**, which has a **Check for updates** button too. Its answer appears right beside the button.
- **Overnight, by itself:** with **Install updates by themselves** ticked in **Settings → Updates** (the standard), a new version installs in the hour you chose, after any recording in progress has finished.
- **If an update fails,** the console keeps running the version you had, and **Events** says why. Details are in `C:\CameraConsole\data\updates\setup.log`.
- **By hand (versions before 0.11.0, or a console not installed with the setup program):** download the newest setup file from [the latest release](https://github.com/MichaelGaylan/camera-console-releases/releases/latest) and run it, the same way as the first time. Your settings, cameras and recordings are kept. The console is offline for about a minute while it upgrades.
- **Uninstall:** Windows **Settings → Apps → Installed apps → Camera Console → Uninstall**, or Start menu → **Camera Console → Uninstall**. At the end it asks whether to delete your settings and recordings too. The answer **No** is the default and keeps them in `C:\CameraConsole\data`.
