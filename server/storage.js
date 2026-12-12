// Where recordings live (iSpy's Storage tab): the recordings folder, older folders that
// still hold clips, the size limit, and copying kept clips to the archive folder.
import fs from 'node:fs';
import path from 'node:path';
import { config, clips, saveClips, DATA, logEvent } from './store.js';

export const DEFAULT_MEDIA = path.join(DATA, 'clips');
export const mediaRoot = () => config.storage.mediaDir || DEFAULT_MEDIA;
const roots = () => [...new Set([mediaRoot(), ...config.storage.oldDirs, DEFAULT_MEDIA])];

// A clip's file is stored as "<camera id>/<name>.mp4" relative to whichever recordings folder was in use.
const SAFE = /^[\w-]+\/[\w-]+\.(mp4|jpg|json)$/; // .json = motion levels per second (CAM-110)
export function clipPath(rel) {
  if (!SAFE.test(String(rel || ''))) return null;
  for (const r of roots()) { const f = path.join(r, rel); if (fs.existsSync(f)) return f; }
  return null;
}
export function removeClipFiles(c) { for (const f of [c.file, c.thumb, c.motion]) { const p = f && clipPath(f); if (p) fs.rm(p, { force: true }, () => {}); } }

const sizeOf = c => { if (c.size == null) { try { c.size = fs.statSync(clipPath(c.file) || '').size; } catch { c.size = 0; } } return c.size; };

// Delete the oldest recordings (never kept ones) until the total is under the limit.
export function enforceLimit(log = logEvent) {
  const max = config.storage.maxGB * 1024 ** 3; if (!max) return 0;
  let total = clips.reduce((n, c) => n + sizeOf(c), 0), n = 0;
  for (let i = clips.length - 1; i >= 0 && total > max; i--) {
    const c = clips[i]; if (c.keep) continue;
    total -= sizeOf(c); removeClipFiles(c); clips.splice(i, 1); n++;
  }
  if (n) { saveClips(); log('', 'Storage', `Deleted ${n} oldest recording${n === 1 ? '' : 's'} to stay under ${config.storage.maxGB} GB`); }
  return n;
}

// Copy kept clips into the archive folder: <archive>\<camera>\<yyyy-mm-dd>\<time>.mp4
const safeName = s => String(s || 'Camera').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 60) || 'Camera';
export function archiveTarget(c, archiveDir = config.storage.archiveDir) {
  const d = new Date(c.start), p = n => String(n).padStart(2, '0');
  return path.join(archiveDir, safeName(c.name), `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, path.basename(c.file));
}
let busy = false;
export async function archiveKept(log = logEvent) {
  const dir = config.storage.archiveDir; if (!dir || busy) return 0;
  busy = true; let n = 0;
  try {
    for (const c of clips) {
      if (!c.keep || c.archived === dir) continue;
      const src = clipPath(c.file); if (!src) continue;
      const dst = archiveTarget(c, dir);
      try {
        await fs.promises.mkdir(path.dirname(dst), { recursive: true });
        await fs.promises.copyFile(src, dst);
        c.archived = dir; n++;
      } catch (e) { log('', 'Storage', `Could not copy a kept recording to the archive folder (${e.code || e.message})`); break; }
    }
    if (n) { saveClips(); log('', 'Storage', `Copied ${n} kept recording${n === 1 ? '' : 's'} to the archive folder`); }
  } finally { busy = false; }
  return n;
}

export function startStorageJobs() {
  const run = () => { try { enforceLimit(); } catch {} archiveKept().catch(() => {}); };
  setTimeout(run, 30000); return setInterval(run, 10 * 60000);
}
