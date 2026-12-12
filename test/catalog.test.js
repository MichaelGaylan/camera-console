import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { catalog, fill, addressesFor, isLocalHost, guessSub, parseIspy, tryAddress, readTry, portOpen } from '../server/catalog.js';
import { security, streams, withAuth } from '../server/onvif.js';

test('every brand points at patterns and sources that exist, and every pattern fills in', () => {
  const ids = new Set();
  for (const b of catalog.brands) {
    assert.ok(!ids.has(b.id), `duplicate brand ${b.id}`); ids.add(b.id);
    assert.ok(catalog.talkLevels[b.talk], `${b.name}: talk level ${b.talk}`);
    for (const f of [...b.families, ...(b.models || []).map(m => m.family)]) assert.ok(catalog.families[f], `${b.name}: family ${f}`);
    for (const s of [...(b.sources || []), ...(b.models || []).flatMap(m => m.sources || [])]) assert.ok(catalog.sources[s], `${b.name}: source ${s}`);
  }
  for (const [id, f] of Object.entries(catalog.families)) {
    for (const s of f.sources || []) assert.ok(catalog.sources[s], `${id}: source ${s}`);
    for (const k of ['main', 'sub', 'snapshot']) if (f[k]) assert.doesNotMatch(fill(f[k], { ip: '10.0.0.2', port: 554, user: 'u', pass: 'p', ch: 3 }), /[{}]/, `${id}.${k}`);
  }
  assert.ok(catalog.brands.length >= 30);
});

test('addresses: user and password are encoded, channels fill in', () => {
  const [a] = addressesFor({ brand: 'hikvision', ip: '192.168.1.50', user: 'admin', pass: 'p@ss/1', ch: 2 });
  assert.equal(a.main, 'rtsp://admin:p%40ss%2F1@192.168.1.50:554/Streaming/Channels/201');
  assert.equal(a.sub, 'rtsp://admin:p%40ss%2F1@192.168.1.50:554/Streaming/Channels/202');
  const [r] = addressesFor({ brand: 'reolink', ip: '192.168.1.5', user: 'admin', pass: 'x', ch: 1 });
  assert.equal(r.main, 'rtsp://admin:x@192.168.1.5:554/h264Preview_01_main');
  const noUser = addressesFor({ brand: 'tapo', ip: '192.168.1.7' })[0];
  assert.equal(noUser.sub, 'rtsp://192.168.1.7:554/stream2');
});

test('addresses: a picked model uses only its own pattern; "not sure" tries all', () => {
  const all = addressesFor({ brand: 'nightowl', model: '', ip: '192.168.1.9', user: 'admin', pass: 'x' });
  assert.ok(all.length >= 4);
  const one = addressesFor({ brand: 'nightowl', model: 0, ip: '192.168.1.9', user: 'admin', pass: 'x', ch: 3 });
  assert.equal(one.length, 1);
  assert.equal(one[0].main, 'rtsp://admin:x@192.168.1.9:554/cam/realmonitor?channel=3&subtype=0');
  assert.equal(addressesFor({ brand: 'ring', ip: '192.168.1.9' })[0].main, undefined);
  assert.equal(addressesFor({ brand: 'foscam', ip: '192.168.1.9', port: 554 })[0].port, 554);
});

test('only home-network addresses are tried', () => {
  for (const h of ['192.168.1.50', '10.0.0.8', '172.16.4.4', '172.31.0.1', '169.254.3.3', '127.0.0.1', 'cam.local']) assert.ok(isLocalHost(h), h);
  for (const h of ['8.8.8.8', '172.32.0.1', 'example.com', '192.168.1.300', '', 'http://192.168.1.5']) assert.ok(!isLocalHost(h), h);
});

test('guess the substream from a main-stream address', () => {
  const cases = {
    'rtsp://a:b@h/cam/realmonitor?channel=1&subtype=0': 'rtsp://a:b@h/cam/realmonitor?channel=1&subtype=1',
    'rtsp://a:b@h:554/Streaming/Channels/401': 'rtsp://a:b@h:554/Streaming/Channels/402',
    'rtsp://a:b@h/h264Preview_01_main': 'rtsp://a:b@h/h264Preview_01_sub',
    'rtsp://a:b@h/stream1': 'rtsp://a:b@h/stream2',
    'rtsp://h:554/ch0_0.264': 'rtsp://h:554/ch0_1.264',
    'rtsp://h:552/ch01/0': 'rtsp://h:552/ch01/1',
    'rtsp://h/live1s1.sdp': 'rtsp://h/live1s2.sdp',
  };
  for (const [main, sub] of Object.entries(cases)) assert.equal(guessSub(main).sub, sub, main);
  assert.equal(guessSub('rtsp://h/some/other').sub, '');
});

test('iSpy camera list: names, addresses, skipped sources', () => {
  const xml = `<?xml version="1.0"?><objects><cameras>
    <camera id="1" name="B z" ptz="-1"><settings><sourceindex>2</sourceindex><videosourcestring>rtsp://admin:pa&amp;ss@192.168.1.20:554/cam/realmonitor?channel=1&amp;subtype=0</videosourcestring></settings></camera>
    <camera id="2" name="Garage &amp; Yard"><settings><videosourcestring>rtsp://192.168.1.31:554/ch0_1.264</videosourcestring></settings></camera>
    <camera id="3" name="Webcam"><settings><videosourcestring>0</videosourcestring></settings></camera>
  </cameras></objects>`;
  const r = parseIspy(xml);
  assert.equal(r.length, 3);
  assert.equal(r[0].name, 'B z');
  assert.equal(r[0].url, 'rtsp://admin:pa&ss@192.168.1.20:554/cam/realmonitor?channel=1&subtype=0');
  assert.equal(r[0].sub, 'rtsp://admin:pa&ss@192.168.1.20:554/cam/realmonitor?channel=1&subtype=1');
  assert.equal(r[1].name, 'Garage & Yard');
  assert.equal(r[1].sub, undefined); // already a substream: nothing to guess
  assert.equal(r[2].url, ''); assert.ok(r[2].skipped);
  assert.equal(r[0].transport, 'auto'); assert.equal(r[0].user, undefined);
});

test('iSpy import brings the separate user name, password and RTSP mode', () => {
  const xml = `<objects><cameras><camera id="4" name="Gate"><settings><videosourcestring>rtsp://192.168.1.40:554/stream1</videosourcestring>
    <login>admin</login><password>p&amp;w</password><rtspmode>2</rtspmode></settings></camera></cameras></objects>`;
  const [c] = parseIspy(xml);
  assert.equal(c.user, 'admin'); assert.equal(c.pass, 'p&w'); assert.equal(c.transport, 'udp');
});

test('ONVIF password digest matches the standard formula', () => {
  const nonce = Buffer.from('0123456789abcdef'), created = '2026-12-11T10:00:00.000Z';
  const h = security('admin', 'secret', nonce, created);
  const want = (await_crypto => await_crypto.createHash('sha1').update(Buffer.concat([nonce, Buffer.from(created), Buffer.from('secret')])).digest('base64'));
  return import('node:crypto').then(c => { assert.ok(h.includes(want(c))); assert.ok(h.includes('<Username>admin</Username>')); });
});

test('ONVIF: ask a camera for its stream addresses (fake camera)', async () => {
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', d => b += d); req.on('end', () => {
      if (!/PasswordDigest/.test(b)) { res.statusCode = 401; return res.end('NotAuthorized'); }
      const xml = body => `<?xml version="1.0"?><s:Envelope xmlns:s="x" xmlns:tt="y" xmlns:trt="z" xmlns:tds="w"><s:Body>${body}</s:Body></s:Envelope>`;
      if (/GetDeviceInformation/.test(b)) return res.end(xml('<tds:GetDeviceInformationResponse><tds:Manufacturer>Acme</tds:Manufacturer><tds:Model>X1</tds:Model></tds:GetDeviceInformationResponse>'));
      if (/GetCapabilities/.test(b)) return res.end(xml(`<tt:Media><tt:XAddr>http://127.0.0.1:${srv.address().port}/onvif/media</tt:XAddr></tt:Media>`));
      if (/GetProfiles/.test(b)) return res.end(xml('<trt:Profiles token="sub"><tt:Name>Sub</tt:Name><tt:VideoEncoderConfiguration><tt:Encoding>H264</tt:Encoding><tt:Resolution><tt:Width>640</tt:Width><tt:Height>360</tt:Height></tt:Resolution></tt:VideoEncoderConfiguration></trt:Profiles><trt:Profiles token="main"><tt:Name>Main</tt:Name><tt:VideoEncoderConfiguration><tt:Encoding>H264</tt:Encoding><tt:Resolution><tt:Width>1920</tt:Width><tt:Height>1080</tt:Height></tt:Resolution></tt:VideoEncoderConfiguration><tt:AudioOutputConfiguration token="ao"/></trt:Profiles>'));
      if (/GetStreamUri/.test(b)) { const t = /<trt:ProfileToken>(\w+)</.exec(b)[1]; return res.end(xml(`<trt:MediaUri><tt:Uri>rtsp://192.168.1.60:554/${t}?a=1&amp;b=2</tt:Uri></trt:MediaUri>`)); }
      res.statusCode = 500; res.end();
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const r = await streams(`http://127.0.0.1:${srv.address().port}/onvif/device_service`, 'admin', 'pw');
    assert.equal(r.manufacturer, 'Acme'); assert.equal(r.model, 'X1'); assert.equal(r.talk, true);
    assert.deepEqual(r.profiles.map(p => p.uri), ['rtsp://192.168.1.60:554/main?a=1&b=2', 'rtsp://192.168.1.60:554/sub?a=1&b=2']);
    await assert.rejects(streams(`http://127.0.0.1:${srv.address().port}/onvif/device_service`, '', ''), /refused the user/);
  } finally { srv.close(); }
  assert.equal(withAuth('rtsp://1.2.3.4/x', 'a b', 'p@'), 'rtsp://a%20b:p%40@1.2.3.4/x');
  assert.equal(withAuth('rtsp://u:p@1.2.3.4/x', 'a', 'b'), 'rtsp://u:p@1.2.3.4/x');
});

test('reading the answer from ffmpeg when trying an address', () => {
  assert.deepEqual(readTry(0, '  Stream #0:0: Video: h264 (High), yuv420p(progressive), 2560x1440, 15 fps'), { ok: true, codec: 'h264', width: 2560, height: 1440 });
  assert.equal(readTry(1, '[rtsp @ 0x1] method DESCRIBE failed: 401 Unauthorized').error, 'wrong user or password');
  assert.equal(readTry(1, '[rtsp @ 0x1] method DESCRIBE failed: 404 Not Found').error, 'no such stream');
  assert.equal(readTry(1, 'Connection to tcp://x:554 failed: Connection refused').error, 'connection refused');
  assert.equal(readTry(null, '').error, 'no answer');
});

test('a closed port is reported', async () => assert.equal(await portOpen('127.0.0.1', 9), false));

// Needs ffmpeg on the PATH. The Windows build runs tests before it downloads ffmpeg, so there this one is skipped;
// the test above covers how the answer is read.
let hasFfmpeg = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { hasFfmpeg = false; }
test('trying addresses with ffmpeg: a real stream works, a missing one is reported', { skip: !hasFfmpeg && 'ffmpeg is not installed here' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-cat-')), clip = path.join(tmp, 'c.ts');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-t', '1', '-c:v', 'mpeg2video', clip]);
  const srv = http.createServer((req, res) => req.url === '/c.ts' ? fs.createReadStream(clip).pipe(res) : (res.statusCode = 404, res.end()));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const ok = await tryAddress('ffmpeg', `http://127.0.0.1:${srv.address().port}/c.ts`);
    assert.equal(ok.ok, true); assert.equal(ok.width, 320); assert.equal(ok.height, 180);
    const bad = await tryAddress('ffmpeg', `http://127.0.0.1:${srv.address().port}/none.ts`);
    assert.equal(bad.ok, false); assert.equal(bad.error, 'no such stream');
  } finally { srv.close(); }
});
