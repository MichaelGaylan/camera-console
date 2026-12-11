// Playable copies of recordings (CAM-068).
// Many cameras (Night Owl among them) record in H.265. Recordings keep the camera's own video
// untouched (stream copy), but Chrome and Edge on most Windows PCs can't show H.265: the clip
// plays its sound or time bar over a black picture. For those, the playback window asks for a
// viewing copy in H.264 (or VP8 if no H.264 encoder is present). The copy is made once, kept in
// a small cache in the temp folder, and never replaces or counts against the recording itself.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CACHE = path.join(os.tmpdir(), 'camera-console-playback');
const KEEP = 12; // newest viewing copies to keep

// Encoders to try, best first. The installer's ffmpeg (LGPL build) has no libx264, so it falls to
// OpenH264, then Windows' own Media Foundation encoder, then VP8.
export const ENCODERS = [
  { name: 'libx264', ext: 'mp4', type: 'video/mp4', args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p'] },
  { name: 'libopenh264', ext: 'mp4', type: 'video/mp4', args: ['-c:v', 'libopenh264', '-b:v', '2500k', '-pix_fmt', 'yuv420p'] },
  { name: 'h264_mf', ext: 'mp4', type: 'video/mp4', args: ['-c:v', 'h264_mf', '-b:v', '2500k', '-pix_fmt', 'nv12'] },
  { name: 'libvpx', ext: 'webm', type: 'video/webm', args: ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '2500k', '-pix_fmt', 'yuv420p'] },
];

const run = (bin, args) => new Promise(resolve => {
  let out = '', err = '';
  const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err = (err + d).slice(-600); });
  p.on('error', e => resolve({ code: -1, out, err: e.message }));
  p.on('close', code => resolve({ code, out, err }));
});

export const ffprobeFor = ffmpeg => ffmpeg.replace(/ffmpeg(\.exe)?$/i, m => m.replace(/ffmpeg/i, 'ffprobe'));

// The video codec of a file, e.g. 'h264' or 'hevc' ('' if unknown).
export async function videoCodec(ffmpeg, file) {
  const r = await run(ffprobeFor(ffmpeg), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file]);
  return r.code === 0 ? r.out.trim().split(/\s+/)[0] || '' : '';
}

let listed = null; // encoders this ffmpeg has, read once
async function available(ffmpeg) {
  if (!listed) listed = run(ffmpeg, ['-hide_banner', '-encoders']).then(r => ENCODERS.filter(e => new RegExp(`\\s${e.name}\\s`).test(r.out)));
  return listed;
}

// Pick the cache name from the clip's path, size and time, so a changed file gets a new copy.
function cacheName(file) {
  const s = fs.statSync(file);
  return (path.relative(path.parse(file).root, file).replace(/[^\w.-]+/g, '_') + '-' + s.size + '-' + Math.round(s.mtimeMs)).slice(-150);
}

function prune() {
  try {
    const all = fs.readdirSync(CACHE).map(f => ({ f, t: fs.statSync(path.join(CACHE, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of all.slice(KEEP)) fs.rmSync(path.join(CACHE, x.f), { force: true });
  } catch {}
}

const busy = new Map(); // one conversion per clip at a time
// Returns { file, type } of a viewing copy, making it first if needed. Throws if no encoder works.
export function playableCopy(ffmpeg, file) {
  fs.mkdirSync(CACHE, { recursive: true });
  const base = cacheName(file);
  for (const e of ENCODERS) {
    const f = path.join(CACHE, base + '.' + e.ext);
    if (fs.existsSync(f)) { fs.utimesSync(f, new Date(), new Date()); return Promise.resolve({ file: f, type: e.type }); }
  }
  if (busy.has(base)) return busy.get(base);
  const job = (async () => {
    const encs = await available(ffmpeg);
    let last = 'This ffmpeg has no H.264 or VP8 encoder.';
    for (const e of encs) {
      const out = path.join(CACHE, base + '.' + e.ext), part = out + '.part';
      const audio = e.ext === 'webm' ? ['-c:a', 'libopus', '-b:a', '64k'] : ['-c:a', 'aac', '-b:a', '96k'];
      const r = await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-map', '0:v:0', '-map', '0:a:0?',
        '-vf', "scale='min(1920,iw)':-2", ...e.args, ...audio,
        ...(e.ext === 'mp4' ? ['-movflags', '+faststart'] : []), '-f', e.ext === 'mp4' ? 'mp4' : 'webm', part]);
      if (r.code === 0 && fs.existsSync(part) && fs.statSync(part).size > 0) {
        fs.renameSync(part, out); prune();
        return { file: out, type: e.type };
      }
      fs.rmSync(part, { force: true });
      last = `${e.name}: ${r.err.trim().split('\n').pop() || 'failed'}`;
    }
    throw new Error('Could not make a playable copy. ' + last);
  })().finally(() => busy.delete(base));
  busy.set(base, job);
  return job;
}
