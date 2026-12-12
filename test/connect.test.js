import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainFfmpeg } from '../server/explain.js';
import { inputArgs, withLogin, looksLikeSnapshot } from '../server/recorder.js';

test('common ffmpeg failures get a plain reason', () => {
  const cases = [
    ['Error opening input files: Server returned 401 Unauthorized (authorization failed)', /user name or password/],
    ['Error opening input files: Server returned 404 Not Found', /stream address/],
    ['method SETUP failed: 461 Unsupported transport', /connection type/],
    ['method DESCRIBE failed: 453 Not Enough Bandwidth', /busy/],
    ['Connection to tcp://10.0.0.5:554?timeout=10000000 failed: Connection refused', /port/],
    ['Connection to tcp://10.0.0.5:554 failed: Connection timed out', /didn't answer/],
    ['Invalid data found when processing input', /video ffmpeg can read/],
  ];
  for (const [err, re] of cases) assert.match(explainFfmpeg(err).text, re, err);
});

test('no error text: froze, no picture, or closed', () => {
  assert.match(explainFfmpeg('', { froze: true }).text, /stopped coming/);
  assert.match(explainFfmpeg('', { noPicture: true, transport: 'tcp' }).text, /no picture within 30 seconds/);
  assert.match(explainFfmpeg('', { noPicture: true, transport: 'udp' }).text, /over UDP/);
});

test('passwords never show in the ffmpeg detail', () => {
  const r = explainFfmpeg('rtsp://admin:hunter2@10.0.0.5:554/x: Server returned 401 Unauthorized');
  assert.doesNotMatch(r.detail, /hunter2/);
});

test('user name and password go into the address only when it has none', () => {
  assert.equal(withLogin('rtsp://10.0.0.5:554/ch01/0', 'admin', 'p@ss:1'), 'rtsp://admin:p%40ss%3A1@10.0.0.5:554/ch01/0');
  assert.equal(withLogin('rtsp://a:b@10.0.0.5/x', 'admin', 'pw'), 'rtsp://a:b@10.0.0.5/x');
  assert.equal(withLogin('rtsp://10.0.0.5/x', '', 'pw'), 'rtsp://10.0.0.5/x');
  assert.equal(withLogin('C:\\videos\\a.mp4', 'admin', 'pw'), 'C:\\videos\\a.mp4');
});

test('RTSP uses the chosen transport and a socket timeout; live reader uses PC-clock timestamps', () => {
  const a = inputArgs('rtsp://10.0.0.5/x', { transport: 'udp', live: true });
  assert.deepEqual(a.slice(a.indexOf('-rtsp_transport'), a.indexOf('-rtsp_transport') + 2), ['-rtsp_transport', 'udp']);
  assert.ok(a.includes('-timeout') && a.includes('-use_wallclock_as_timestamps'));
  assert.ok(!inputArgs('rtsp://10.0.0.5/x').includes('-use_wallclock_as_timestamps'), 'recorder keeps camera timestamps');
  assert.equal(inputArgs('rtsp://10.0.0.5/x')[inputArgs('rtsp://10.0.0.5/x').indexOf('-rtsp_transport') + 1], 'tcp');
});

test('still-picture addresses are spotted and read in picture mode', () => {
  for (const u of ['http://10.0.0.5/snapshot.jpg', 'http://10.0.0.5/cgi-bin/snapshot.cgi?chn=1', 'http://10.0.0.5/tmpfs/auto.jpg', 'http://10.0.0.5/ISAPI/Streaming/channels/101/picture'])
    assert.ok(looksLikeSnapshot(u), u);
  for (const u of ['http://10.0.0.5/video.cgi', 'http://10.0.0.5/mjpg/video.mjpg', 'rtsp://10.0.0.5/snapshot', 'http://10.0.0.5/videostream.cgi'])
    assert.ok(!looksLikeSnapshot(u), u);
  const a = inputArgs('http://10.0.0.5/snap.jpg', { snapshot: 2 });
  assert.deepEqual(a.slice(0, 7), ['-re', '-f', 'image2', '-loop', '1', '-framerate', '2']);
});
