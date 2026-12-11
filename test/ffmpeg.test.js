import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// store.js reads FFMPEG and CC_DATA when it loads, so set them first.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ff-'));
const bundled = path.join(tmp, 'ffmpeg.exe');
fs.writeFileSync(bundled, '');
process.env.FFMPEG = bundled;
process.env.CC_DATA = path.join(tmp, 'data');
const { ffmpegPath } = await import('../server/store.js');

test('plain "ffmpeg" in Settings uses the copy that came with the installer', () => {
  for (const s of ['ffmpeg', 'FFMPEG.exe', ' ffmpeg ', '', undefined]) assert.equal(ffmpegPath(s), bundled);
});

test('a full path typed in Settings wins', () => {
  assert.equal(ffmpegPath('C:\\ffmpeg\\bin\\ffmpeg.exe'), 'C:\\ffmpeg\\bin\\ffmpeg.exe');
});
