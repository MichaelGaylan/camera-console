import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { parseRange, parseRanges, localNetworks, parseArp, parseGateways, parseProcRoute, makerFromMac, normMac, judge, whoSays, Scanner, webBanner, rtspBanner, knock, MAX_HOSTS } from '../server/scan.js';
import { parseProbe, probeXml } from '../server/onvif.js';
import { makeApp, localUrl } from '../server/finder.js';
import { catalog } from '../server/catalog.js';

test('ranges: every way of typing one, and only home-network addresses', () => {
  const r = s => { const x = parseRange(s); return x.error ? x.error : [x.from, x.to].map(n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')); };
  assert.deepEqual(r('192.168.1.0/24'), ['192.168.1.1', '192.168.1.254']);
  assert.deepEqual(r('192.168.1.77/24'), ['192.168.1.1', '192.168.1.254']);
  assert.deepEqual(r('192.168.1.*'), ['192.168.1.1', '192.168.1.254']);
  assert.deepEqual(r('192.168.5'), ['192.168.5.1', '192.168.5.254']);
  assert.deepEqual(r('10.0.0.10-60'), ['10.0.0.10', '10.0.0.60']);
  assert.deepEqual(r('10.0.0.60 - 10.0.1.5'), ['10.0.0.60', '10.0.1.5']);
  assert.deepEqual(r('172.16.4.9'), ['172.16.4.9', '172.16.4.9']);
  assert.deepEqual(r('192.168.4.0/22'), ['192.168.4.1', '192.168.7.254']);
  assert.match(r('8.8.8.0/24'), /only home-network/);
  assert.match(r('192.168.0.0/16'), /\/22 to \/32/);
  assert.match(r('10.0.0.1-10.0.9.1'), /too big/);
  assert.match(r('cameras'), /not an address/);
  assert.equal(parseRange(''), null);
  const all = parseRanges('192.168.1.0/24, 192.168.1.10-20\n10.0.0.5 nonsense');
  assert.equal(all.hosts.length, 255); // overlap counted once
  assert.equal(all.errors.length, 1);
  assert.ok(parseRanges(Array.from({ length: 20 }, (_, i) => `10.0.${i}.0/24`)).hosts.length <= MAX_HOSTS);
});

test("this computer's networks: Wi-Fi and wired found, virtual adapters marked, big networks cut to a /24", () => {
  const nets = localNetworks({
    'Wi-Fi': [{ address: '192.168.1.23', netmask: '255.255.255.0', family: 'IPv4', mac: 'aa:bb:cc:dd:ee:ff', internal: false, cidr: '192.168.1.23/24' }, { address: 'fe80::1', family: 'IPv6', internal: false }],
    Ethernet: [{ address: '10.0.5.9', netmask: '255.255.0.0', family: 'IPv4', mac: '11:22:33:44:55:66', internal: false }],
    'vEthernet (WSL)': [{ address: '172.20.32.1', netmask: '255.255.240.0', family: 'IPv4', internal: false }],
    'Loopback Pseudo-Interface 1': [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
    'Ethernet 3': [{ address: '169.254.10.2', netmask: '255.255.0.0', family: 'IPv4', internal: false }],
  });
  assert.deepEqual(nets.map(n => [n.kind, n.range, n.wide, n.virtual]), [
    ['Wi-Fi', '192.168.1.0/24', false, false], ['Wired', '10.0.5.0/24', true, false], ['Virtual', '172.20.32.0/24', true, true]]);
});

test('reads the neighbour list (Windows arp -a and Linux) and the default gateway', () => {
  const win = `
Interface: 192.168.1.23 --- 0xb
  Internet Address      Physical Address      Type
  192.168.1.1           a0-63-91-11-22-33     dynamic
  192.168.1.64          00-bc-99-aa-bb-cc     dynamic
  192.168.1.255         ff-ff-ff-ff-ff-ff     static
  224.0.0.22            01-00-5e-00-00-16     static`;
  const a = parseArp(win);
  assert.deepEqual([...a], [['192.168.1.1', 'A0:63:91:11:22:33'], ['192.168.1.64', '00:BC:99:AA:BB:CC']]);
  const lin = 'IP address       HW type     Flags       HW address            Mask     Device\n192.168.1.50     0x1         0x2         54:2b:57:01:02:03     *        eth0\n192.168.1.51     0x1         0x0         00:00:00:00:00:00     *        eth0';
  assert.deepEqual([...parseArp(lin)], [['192.168.1.50', '54:2B:57:01:02:03']]);
  const ipconfig = `Wireless LAN adapter Wi-Fi:

   Connection-specific DNS Suffix  . : home
   IPv4 Address. . . . . . . . . . . : 192.168.1.23
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : fe80::1%12
                                       192.168.1.1

Ethernet adapter Ethernet:

   Default Gateway . . . . . . . . . : 10.0.0.1
   DHCP Server . . . . . . . . . . . : 10.0.0.1`;
  assert.deepEqual(parseGateways(ipconfig), ['192.168.1.1', '10.0.0.1']);
  assert.deepEqual(parseProcRoute('Iface\tDestination\tGateway \tFlags\neth0\t00000000\t0101A8C0\t0003\neth0\t0001A8C0\t00000000\t0001'), ['192.168.1.1']);
});

test('maker from the network card ID, and every maker in the list is a real brand', () => {
  assert.equal(normMac('00-bc-99-aa-bb-cc'), '00:BC:99:AA:BB:CC');
  assert.equal(makerFromMac('00:bc:99:01:02:03').brand, 'hikvision');
  assert.equal(makerFromMac('54-2B-57-01-02-03').brand, 'nightowl');
  assert.equal(makerFromMac('2c:aa:8e:00:00:01').label, 'Wyze');
  assert.equal(makerFromMac('00:0a:eb:00:00:01').kind, 'mixed'); // TP-Link: routers too
  assert.equal(makerFromMac('12:34:56:78:9a:bc'), null);
  const ids = new Set(catalog.brands.map(b => b.id));
  for (const m of JSON.parse(fs.readFileSync(new URL('../server/camera-oui.json', import.meta.url), 'utf8')).makers) assert.ok(ids.has(m.brand), `${m.label}: ${m.brand} is not a catalog brand`);
});

test('says what a device is from its ports, its pages and its network card', () => {
  const hik = judge({ ip: '192.168.1.64', ports: [80, 554, 8000], web: { server: 'App-webs/', title: '' }, rtsp: { server: '' } });
  assert.deepEqual([hik.kind, hik.maker.brand, hik.rtspPort, hik.webPort], ['camera', 'hikvision', 554, 80]);
  const dvr = judge({ ip: '192.168.1.108', ports: [80, 554, 37777], web: { title: 'WEB SERVICE' } });
  assert.equal(dvr.maker.brand, 'dahua'); assert.equal(dvr.how, 'its ports'); assert.match(dvr.hints[0], /37777/);
  const no = judge({ ip: '192.168.1.90', ports: [80, 10554], web: { title: 'NVR Login' } });
  assert.deepEqual([no.kind, no.maker.brand], ['recorder', 'nightowl']);
  const xm = judge({ ip: '192.168.1.10', ports: [80, 34567], web: { server: 'uc-httpd 1.0.0' } });
  assert.equal(xm.maker.brand, 'xmeye');
  const onv = judge({ ip: '10.0.0.20', ports: [80], onvif: { xaddr: 'http://10.0.0.20/onvif/device_service', name: 'IPC', hardware: 'DS-2CD2143G2-I' } });
  assert.deepEqual([onv.kind, onv.maker.brand, onv.how], ['camera', 'hikvision', 'ONVIF']);
  const wyze = judge({ ip: '192.168.1.40', ports: [], mac: '2C:AA:8E:00:00:01' });
  assert.deepEqual([wyze.kind, wyze.maker.brand, wyze.how], ['cloud', 'wyze', 'network card ID (MAC)']);
  const gw = judge({ ip: '192.168.1.1', ports: [80, 443], web: { title: 'NETGEAR Router' } }, ['192.168.1.1']);
  assert.deepEqual([gw.kind, gw.gateway], ['router', true]);
  const second = judge({ ip: '192.168.1.2', ports: [80], web: { title: 'Archer AX21' }, mac: '00:0A:EB:00:00:01' });
  assert.equal(second.kind, 'router');
  const tv = judge({ ip: '192.168.1.30', ports: [8080], web: { title: 'Roku' } });
  assert.equal(tv.kind, 'device');
  assert.equal(judge({ ip: '1.1.1.1', ports: [80], web: { title: 'Login' } }).name, '');
  assert.equal(whoSays('Dahua Rtsp Server').brand, 'dahua');
});

test('reads web page and RTSP answers from a real socket', async () => {
  const web = http.createServer((q, r) => { r.writeHead(401, { Server: 'Webs', 'WWW-Authenticate': 'Digest realm="Login to 5J0ABC"' }); r.end('<html><title>WEB SERVICE</title></html>'); });
  const rtsp = net.createServer(s => s.on('data', () => s.write('RTSP/1.0 401 Unauthorized\r\nCSeq: 1\r\nServer: Dahua Rtsp Server\r\nWWW-Authenticate: Digest realm="Login to 5J0ABC"\r\n\r\n')));
  await Promise.all([new Promise(r => web.listen(0, '127.0.0.1', r)), new Promise(r => rtsp.listen(0, '127.0.0.1', r))]);
  const wp = web.address().port;
  const w = await webBanner('127.0.0.1', wp);
  assert.deepEqual([w.status, w.title], [401, 'WEB SERVICE']); assert.match(w.realm, /Login to/);
  const r = await rtspBanner('127.0.0.1', rtsp.address().port);
  assert.equal(r.server, 'Dahua Rtsp Server');
  assert.equal(await knock('127.0.0.1', wp, 1000), 'open');
  web.closeAllConnections(); web.close(); rtsp.close();
  assert.equal(await knock('127.0.0.1', wp, 1000), 'closed');
});

test('ONVIF answer is read, sent straight to an address', () => {
  const xml = '<s:Envelope><s:Body><d:ProbeMatches><d:ProbeMatch><d:Scopes>onvif://www.onvif.org/name/Front_Door onvif://www.onvif.org/hardware/IPC-HDW2431T</d:Scopes><d:XAddrs>http://10.0.0.20/onvif/device_service http://[fe80::1]/onvif</d:XAddrs></d:ProbeMatch></d:ProbeMatches></s:Body></s:Envelope>';
  assert.deepEqual(parseProbe(xml, '10.0.0.20'), { ip: '10.0.0.20', xaddr: 'http://10.0.0.20/onvif/device_service', name: 'Front Door', hardware: 'IPC-HDW2431T' });
  assert.equal(parseProbe('<x/>', '10.0.0.20'), null);
  assert.match(probeXml(), /NetworkVideoTransmitter/);
});

test('a scan finds cameras on another subnet, Wi-Fi cameras by network card, and a second router', async () => {
  const sent = [];
  const sock = Object.assign(new EventEmitter(), { bind: (p, cb) => cb(), close() {}, send(buf, port, ip) { sent.push(ip); if (ip === '10.0.0.20') setImmediate(() => sock.emit('message', Buffer.from('<d:XAddrs>http://10.0.0.20/onvif/device_service</d:XAddrs>'), { address: ip })); } });
  const devices = { // ip -> open ports
    '192.168.1.1': [80, 443], '192.168.1.2': [80], '192.168.1.64': [80, 554, 8000], '10.0.0.20': [80, 554],
  };
  const sc = new Scanner({
    udp: () => sock, discover: async () => [], readGateways: async () => ['192.168.1.1'],
    readArp: async () => new Map([['192.168.1.40', '2C:AA:8E:00:00:01'], ['192.168.1.64', '00:BC:99:01:02:03']]),
    localNetworks: () => [{ address: '192.168.1.23', range: '192.168.1.0/24' }],
    knock: async (ip, port) => devices[ip] ? (devices[ip].includes(port) ? 'open' : 'closed') : 'none',
    webBanner: async ip => ({ title: ip === '192.168.1.2' ? 'TP-Link Wireless Router' : ip === '192.168.1.1' ? 'Xfinity' : '', server: ip === '192.168.1.64' ? 'App-webs/' : '' }),
    rtspBanner: async () => ({ server: '' }),
  });
  const v0 = sc.start({ ranges: ['192.168.1.0/24'], extra: '10.0.0.0/24, 10.9.9.0/24' });
  assert.equal(v0.running, true); assert.equal(v0.total, 253 + 254 + 254); // own address left out
  assert.throws(() => sc.start({ ranges: ['192.168.1.0/24'] }), /already running/);
  while (sc.view().running) await new Promise(r => setTimeout(r, 20));
  const v = sc.view(), by = Object.fromEntries(v.results.map(r => [r.ip, r]));
  assert.ok(sent.includes('10.0.0.20') && !sent.includes('192.168.1.23'));
  assert.deepEqual([by['192.168.1.64'].kind, by['192.168.1.64'].maker.brand, by['192.168.1.64'].mac], ['camera', 'hikvision', '00:BC:99:01:02:03']);
  assert.deepEqual([by['10.0.0.20'].kind, !!by['10.0.0.20'].onvif], ['camera', true]);
  assert.deepEqual([by['192.168.1.40'].kind, by['192.168.1.40'].maker.label], ['cloud', 'Wyze']);
  assert.deepEqual([by['192.168.1.1'].kind, by['192.168.1.1'].gateway], ['router', true]);
  assert.equal(by['192.168.1.2'].kind, 'router');
  assert.equal(v.results[0].kind, 'camera'); // cameras first
  assert.ok(v.notes.some(n => /192\.168\.1\.2 looks like a second router/.test(n)));
  assert.ok(v.notes.some(n => /Nothing answered in 10\.9\.9\.0\/24/.test(n)));
  assert.ok(!v.notes.some(n => /Nothing answered in 10\.0\.0\.0\/24/.test(n)));
  assert.throws(() => sc.start({ extra: '8.8.8.8' }), /only home-network/);
});

test('Camera Finder app: this computer only, with its token, home-network addresses only', async () => {
  const app = makeApp({ scanner: new Scanner({ localNetworks: () => [] }), consoleUrl: 'http://localhost:1' });
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = (p, h = {}) => fetch(base + p, { headers: h });
  const other = await new Promise(r => http.get({ host: '127.0.0.1', port: srv.address().port, path: '/api/token', headers: { Host: 'evil.example' } }, res => { res.resume(); r(res.statusCode); }));
  assert.equal(other, 403); // a web site reached through a renamed address (DNS rebinding) is refused
  const { token } = await (await get('/api/token')).json();
  assert.equal((await get('/api/info')).status, 403);
  const info = await (await get('/api/info', { 'X-Finder': token })).json();
  assert.equal(info.name, 'Camera Finder'); assert.equal(info.consoleOk, false);
  assert.match(await (await get('/')).text(), /Camera Finder/);
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'X-Finder': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post('/api/picture', { url: 'rtsp://8.8.8.8/x' })).status, 400);
  assert.equal((await post('/api/scan', { extra: '8.8.8.0/24' })).status, 400);
  assert.equal((await post('/api/onvif/streams', { xaddr: 'http://example.com/onvif' })).status, 400);
  srv.closeAllConnections(); srv.close();
  assert.equal(localUrl('rtsp://admin:x@192.168.1.64:554/Streaming/Channels/101'), 'rtsp://admin:x@192.168.1.64:554/Streaming/Channels/101');
  assert.equal(localUrl('file:///etc/passwd'), '');
  assert.equal(localUrl('rtsp://cam.example.com/live'), '');
});
