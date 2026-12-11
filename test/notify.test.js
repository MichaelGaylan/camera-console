import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { Notifier, notifyDefaults, withNotifyDefaults, cleanNotify, publicNotify, hdr } from '../server/notify.js';

test('the page never sees the mail password or push token', () => {
  const n = withNotifyDefaults({ email: { pass: 'secret' }, push: { token: 'tk_abc' } });
  const p = publicNotify(n);
  assert.equal(p.email.pass, undefined); assert.equal(p.email.passSet, true);
  assert.equal(p.push.token, undefined); assert.equal(p.push.tokenSet, true);
  assert.ok(!JSON.stringify(p).includes('secret') && !JSON.stringify(p).includes('tk_abc'));
});

test('a blank password box keeps the saved one; the remove box clears it', () => {
  const prev = withNotifyDefaults({ email: { pass: 'secret' }, push: { token: 'tk' } });
  assert.equal(cleanNotify({ email: { pass: '' }, push: {} }, prev).email.pass, 'secret');
  assert.equal(cleanNotify({ email: { pass: 'new' } }, prev).email.pass, 'new');
  assert.equal(cleanNotify({ email: { clearPass: true } }, prev).email.pass, '');
  assert.equal(cleanNotify({ push: { clearToken: true } }, prev).push.token, '');
});

test('bad values fall back to safe ones', () => {
  const prev = withNotifyDefaults();
  const n = cleanNotify({ email: { port: 'x' }, push: { server: 'not a url', topic: 'a b/c!', priority: 9 } }, prev);
  assert.equal(n.email.port, 587); assert.equal(n.push.server, 'https://ntfy.sh'); assert.equal(n.push.topic, 'abc'); assert.equal(n.push.priority, 5);
});

test('each install gets its own long random push topic', () => {
  const a = notifyDefaults().push.topic, b = notifyDefaults().push.topic;
  assert.notEqual(a, b); assert.ok(a.length >= 20);
});

test('non-ASCII header text is encoded', () => {
  assert.equal(hdr('Front Porch'), 'Front Porch');
  assert.equal(hdr('Café'), '=?UTF-8?B?' + Buffer.from('Café').toString('base64') + '?=');
});

test('not set up: send reports why instead of throwing', async () => {
  const n = new Notifier(() => withNotifyDefaults({ push: { topic: '' } }));
  assert.match(await n.send('email', { title: 't', text: 'x' }), /not set up/);
});

test('push goes to the topic with title, priority and snapshot', async () => {
  let got;
  const srv = http.createServer((req, res) => { const b = []; req.on('data', d => b.push(d)); req.on('end', () => { got = { method: req.method, url: req.url, h: req.headers, body: Buffer.concat(b) }; res.end('{}'); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const cfg = withNotifyDefaults({ push: { server: `http://127.0.0.1:${srv.address().port}`, topic: 'cc-test', token: 'tk_1', perHour: 2 } });
  const n = new Notifier(() => cfg);
  const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]);
  assert.equal(await n.send('push', { title: 'Garage: alert', text: 'Alert: motion level 30', when: 'alert', jpeg }), null);
  assert.equal(got.method, 'PUT'); assert.equal(got.url, '/cc-test');
  assert.equal(got.h.title, 'Garage: alert'); assert.equal(got.h.priority, '4'); assert.equal(got.h.filename, 'snapshot.jpg');
  assert.equal(got.h.message, 'Alert: motion level 30'); assert.equal(got.h.authorization, 'Bearer tk_1');
  assert.deepEqual(got.body, jpeg);
  // hourly cap
  assert.equal(await n.send('push', { title: 't', text: 'x', when: 'end' }), null);
  assert.match(await n.send('push', { title: 't', text: 'x' }), /hourly limit/);
  srv.close();
});

test('email is sent over SMTP with the snapshot attached', async () => {
  let data = '';
  const srv = net.createServer(s => {
    let inData = false; s.write('220 test\r\n');
    s.on('data', d => {
      for (const line of d.toString().split('\r\n')) {
        if (inData) { data += line + '\n'; if (line === '.') { inData = false; s.write('250 ok\r\n'); } continue; }
        if (/^EHLO/i.test(line)) s.write('250-test\r\n250 8BITMIME\r\n');
        else if (/^(MAIL|RCPT)/i.test(line)) s.write('250 ok\r\n');
        else if (/^DATA/i.test(line)) { inData = true; s.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) { s.write('221 bye\r\n'); s.end(); }
      }
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const cfg = withNotifyDefaults({ email: { host: '127.0.0.1', port: srv.address().port, from: 'cam@example.com', to: 'me@example.com' } });
  const n = new Notifier(() => cfg);
  const err = await n.send('email', { title: 'Garage: alert', text: 'Alert: motion level 30', when: 'alert', jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  assert.equal(err, null);
  assert.match(data, /Subject: Garage: alert/); assert.match(data, /snapshot\.jpg/); assert.match(data, /To: me@example\.com/);
  n.mailer.close(); srv.close();
});
