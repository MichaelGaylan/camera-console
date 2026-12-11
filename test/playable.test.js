import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { videoCodec, playableCopy, ffprobeFor } from '../server/playable.js';

const ff = process.env.FFMPEG_TEST || 'ffmpeg';
const has = spawnSync(ff, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
const x265 = has.status === 0 && /\slibx265\s/.test(has.stdout);

test('ffprobe sits next to ffmpeg', () => {
  assert.equal(ffprobeFor('C:\\CameraConsole\\ffmpeg\\ffmpeg.exe'), 'C:\\CameraConsole\\ffmpeg\\ffprobe.exe');
  assert.equal(ffprobeFor('ffmpeg'), 'ffprobe');
});

test('an H.265 recording gets an H.264 viewing copy, and the recording is untouched', { skip: !x265 && 'needs ffmpeg with libx265' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-play-'));
  const clip = path.join(dir, 'clip.mp4');
  const r = spawnSync(ff, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-t', '2',
    '-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'log-level=error', clip]);
  assert.equal(r.status, 0);
  const before = fs.readFileSync(clip);
  assert.equal(await videoCodec(ff, clip), 'hevc');
  const [a, b] = await Promise.all([playableCopy(ff, clip), playableCopy(ff, clip)]); // one conversion for both
  assert.equal(a.file, b.file);
  assert.ok(['h264', 'vp8'].includes(await videoCodec(ff, a.file)));
  assert.deepEqual(fs.readFileSync(clip), before);
  assert.equal((await playableCopy(ff, clip)).file, a.file); // cached
});
