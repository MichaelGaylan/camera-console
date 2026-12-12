// Secure connection (CAM-037): the console's own certificates, and one port for http and https.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { ensureCerts, makeCa, makeLeaf, leafFits, localIps, wantedNames, hostLabel, listenBoth, describe } from '../server/tls.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-tls-'));
const hasOpenssl = (() => { try { execFileSync('openssl', ['version']); return true; } catch { return false; } })();

test('only home-network addresses go in the certificate', () => {
  const ifaces = { a: [{ family: 'IPv4', address: '192.168.1.20' }, { family: 'IPv4', address: '8.8.8.8' }, { family: 'IPv6', address: 'fe80::1' }],
    b: [{ family: 4, address: '100.101.1.2' }, { family: 'IPv4', address: '127.0.0.1' }] };
  assert.deepEqual(localIps(ifaces), ['192.168.1.20', '100.101.1.2']);
  assert.deepEqual(wantedNames('camera-pc', ['192.168.1.20']), { dns: ['localhost', 'camera-pc', 'camera-pc.local'], ips: ['127.0.0.1', '192.168.1.20'] });
  assert.equal(hostLabel('Camera-PC.home'), 'camera-pc');
  assert.equal(hostLabel('bad name!'), '');
});

test('certificates are made once, kept, and the server one is remade when the address changes', () => {
  const dir = tmp();
  const a = ensureCerts(dir, { host: 'camera-pc', ips: ['192.168.1.20'] });
  assert.deepEqual(a.made, ['ca', 'server']);
  const b = ensureCerts(dir, { host: 'camera-pc', ips: ['192.168.1.20'] });
  assert.deepEqual(b.made, []);
  const c = ensureCerts(dir, { host: 'camera-pc', ips: ['192.168.1.33'] });
  assert.deepEqual(c.made, ['server']);
  assert.equal(c.ca, a.ca, 'the CA (what the iPhone trusts) stays the same');
  assert.deepEqual(describe(c.cert).ips, ['127.0.0.1', '192.168.1.33']);
  assert.ok(new crypto.X509Certificate(c.cert).verify(new crypto.X509Certificate(a.ca).publicKey));
  // Renamed computer: the CA only allows the old name, so the new one isn't added (use the address).
  fs.rmSync(path.join(dir, 'server.crt'));
  const d = ensureCerts(dir, { host: 'new-name', ips: ['192.168.1.33'] });
  assert.deepEqual(describe(d.cert).dns, ['localhost']);
});

test('the server certificate meets Apple\'s rules and is renewed before it runs out', () => {
  const now = Date.now(), ca = makeCa('pc', now), names = wantedNames('pc', ['10.0.0.5']), leaf = makeLeaf(ca, names, now);
  const x = new crypto.X509Certificate(leaf.cert);
  const days = (new Date(x.validTo) - new Date(x.validFrom)) / 86400000;
  assert.ok(days <= 825, `valid ${days} days`);
  assert.equal(x.publicKey.asymmetricKeyDetails.modulusLength, 2048);
  assert.equal(leafFits(leaf.cert, ca.cert, names, now), true);
  assert.equal(leafFits(leaf.cert, ca.cert, names, now + 790 * 86400000), false, 'renew 30 days before the end');
  assert.equal(leafFits(leaf.cert, makeCa('pc', now).cert, names, now), false, 'signed by another CA');
});

test('the CA refuses to vouch for real websites (name constraints)', { skip: !hasOpenssl && 'openssl not installed' }, () => {
  const dir = tmp(), ca = makeCa('camera-pc');
  fs.writeFileSync(path.join(dir, 'ca.crt'), ca.cert);
  const check = names => { fs.writeFileSync(path.join(dir, 'leaf.crt'), makeLeaf(ca, names).cert);
    try { execFileSync('openssl', ['verify', '-CAfile', path.join(dir, 'ca.crt'), path.join(dir, 'leaf.crt')], { stdio: 'pipe' }); return true; } catch { return false; } };
  assert.equal(check(wantedNames('camera-pc', ['192.168.1.20'])), true);
  assert.equal(check({ dns: ['www.example-bank.com'], ips: [] }), false);
  assert.equal(check({ dns: ['localhost'], ips: ['8.8.8.8'] }), false);
});

test('one port answers both http and https', async () => {
  const certs = ensureCerts(tmp(), { host: 'camera-pc', ips: [] });
  const handler = (req, res) => res.end(req.socket.encrypted ? 'secure' : 'plain');
  const srv = listenBoth({ http: http.createServer(handler), https: https.createServer({ key: certs.key, cert: certs.cert }, handler) }, 0, '127.0.0.1');
  await new Promise(r => srv.on('listening', r));
  const port = srv.address().port;
  const get = (mod, opts) => new Promise((res, rej) => mod.get({ host: '127.0.0.1', port, path: '/', ...opts }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res(b)); }).on('error', rej));
  assert.equal(await get(http, {}), 'plain');
  assert.equal(await get(https, { ca: certs.ca, servername: 'localhost' }), 'secure');
  await assert.rejects(get(https, { servername: 'localhost' }), 'untrusted without the CA');
  srv.close();
});
