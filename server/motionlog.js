// Motion level for every second (CAM-110), so a recording can show where the most motion was.
// The camera notes the highest level it saw in each second; when a clip is saved, its seconds
// are written next to the video as <name>.json and drawn along the playback window's play line.
export class MotionLog {
  constructor(keepSec = 1200) { this.keepSec = keepSec; this.sec = new Map(); }
  add(t, level) {
    const s = Math.floor(t / 1000), v = Math.max(0, Math.min(100, Math.round(level) || 0));
    if (v > (this.sec.get(s) ?? -1)) this.sec.set(s, v);
    if (this.sec.size > this.keepSec + 60) { const cut = s - this.keepSec; for (const k of this.sec.keys()) { if (k >= cut) break; this.sec.delete(k); } }
  }
  // One level (0..100) per second of a clip that starts at startMs and lasts dur seconds. Seconds with no reading are 0.
  range(startMs, dur) {
    const s0 = Math.floor(startMs / 1000), n = Math.max(0, Math.min(3600, Math.round(dur) || 0));
    return Array.from({ length: n }, (_, i) => this.sec.get(s0 + i) ?? 0);
  }
}

// The file saved beside a clip. Read back by the page as { v: 1, levels: [...] }.
export const motionFile = levels => JSON.stringify({ v: 1, levels });
