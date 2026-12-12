// One place for the app's name and credit line.
// The brand is not legally cleared yet: change CREDIT_NAME (and APP_NAME) here only.
export const APP_NAME = 'Camera Console';
export const CREDIT_NAME = 'VYBEON';
// The small camera-finding app that comes with the console (server/finder.js).
export const FINDER_NAME = 'Camera Finder';
export const VERSION = '0.17.0';
export const BUILD = '2026.12.12-24';
// Where the console looks for updates: a public GitHub repository that holds only the setup
// files (the source code stays private). The build copies each release there.
export const UPDATE_REPO = 'MichaelGaylan/camera-console-releases';
export const NEWS = [
  ['0.17.0', 'New Camera Finder app (Start menu → Camera Console → Camera Finder): scans every network this computer is on, Wi-Fi and wired, plus other ranges you type, and lists each camera and recorder with its maker. Get its addresses with ONVIF or Find working address, see its picture, then Add to Camera Console. It also has the ONVIF search and Import from iSpy, and warns about a second router hiding cameras.'],
  ['0.15.0', 'Arrange the camera wall like iSpy: drag a camera to move it, drag its corner to resize it, then Save layout. Lock layout stops cameras moving by accident, and Arrange lines them up in even rows. New Settings → Export / Import: save your whole camera list (every setting, detection zones and the layout) to one file and import it on another computer. Camera passwords stay out of the file unless you choose to include them, locked with a file password.'],
  ['0.12.1', 'AI and people → People: each person is now a bar with their name on it. Click a name to open that person; opening another closes the one before, so the list stays short.'],
  ['0.12.0', 'Detection zones you can reshape: click a zone to show its grab handles, then drag a corner or edge to resize it, or drag inside to move it. New Shape option: click points around any area (a driveway, a path, a slab) to make an odd-shaped zone, then drag its points to adjust. Motion and AI only count inside the shape.'],
  ['0.11.3', 'Check for updates (About) and Check now (Settings → Updates) show the result right beside the button, for example "You have the newest version", instead of a note at the bottom of the screen.'],
  ['0.11.2', 'Sign-in fixes: the password box starts empty and has Show password and a Caps Lock warning, and a refused password says how many characters were in the box. Spaces copied along at the start or end of a password no longer matter. Changing the password in Settings now asks for the new one twice and saves nothing if anything is off. A page left open after Reset console password asks for a new password instead of saying Wrong password. Every refused sign-in and password change is noted in the Log.'],
  ['0.11.1', 'Cameras that kept saying Reconnecting: each tile and the camera\'s Camera tab now say why in plain words (wrong password, wrong address, camera busy, not answering). New User name, Password and Connection boxes on the Camera tab. Automatic connection tries TCP, then UDP, then the main stream. Cameras get 30 seconds for their first picture, still-picture (JPEG) addresses work, and Import from iSpy brings user names, passwords and RTSP mode.'],
  ['0.11.0', 'Updates by themselves: the console checks for a new version every few hours and shows an Update available button. Click it, then Install update, and the console upgrades and restarts in about a minute, keeping your cameras, settings and recordings. Or let it install updates overnight by itself (Settings → Updates; it waits if a camera is recording).'],
  ['0.10.0', 'Windows you can move and resize: drag the title bar, drag any edge or corner, or click ☐ (or double-click the title bar) to fill the screen. Each window opens where you left it. The Recordings panel can be made wider (more clips per row) or taller by dragging its edge, and the bar above All On / All Off drags up to give the buttons and Events more room. Clips recorded in H.265 (Night Owl and many others) no longer play as a black picture in Chrome or Edge: the player makes a viewing copy in a few seconds, and the recording itself is untouched.'],
  ['0.9.1', 'No more clash with iSpy: the console now uses its own web port (8765, or a free one setup picks) instead of 8080. Start menu → Reset console password, for when you forget it. The sign-in page and About show the address to use on your phone.'],
  ['0.9.0', 'AI add-ons, all on this computer: alerts only when a person, vehicle or animal is really there; face recognition and number plate reading from your own lists, like Family; alerts for anyone unknown; and a gate or relay that opens for people on a list. New AI and people window and an AI tab on each camera.'],
  ['0.8.0', 'Add camera by brand and model (40 brands, Night Owl in detail), with a button that tries each address pattern on the camera, an ONVIF search of your network, and Import from iSpy to bring in all your iSpy cameras at once. Each brand says whether its cameras can talk (two-way audio) and how.'],
  ['0.7.0', 'Settings window with tabs like iSpy\'s: recordings folder, size limit and archive folder; your own wording for alert emails and pushes; alerts when a camera goes offline or comes back; trusted devices that skip the password; event log limits and download; colors; console name; full screen.'],
  ['0.6.0', 'Recordings panel you can dock left, right or at the bottom, or hide (a slide-up panel on iPhone), with pages, search, select-and-delete, Keep (never auto-deleted), Newer and Older in the player, and All On / All Off for the cameras.'],
  ['0.5.0', 'Windows setup program: one download installs everything (Node.js and ffmpeg included), runs in the background from startup, opens the firewall for your home network, and keeps your settings and recordings when you upgrade.'],
  ['0.4.1', 'Security update for the web server part (Express 4.22.3). Clearer install steps.'],
  ['0.4.0', 'Email alerts and phone push notifications (through the free ntfy app), each with a camera snapshot, a test button and an hourly limit.'],
  ['0.3.0', 'First real version: connects to your cameras, reconnects on its own when a feed freezes, detects motion in your zones, sends alerts, and records clips with the buffer from before the trigger.'],
  ['0.2.0', 'Classic desktop look: grey surfaces, square tiles, tabbed settings dialog with Back, Next and Finish.'],
  ['0.1.0', 'First prototype with simulated cameras.'],
];
