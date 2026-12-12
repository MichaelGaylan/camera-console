// Camera Finder's network scan. Looks at every network this computer is on (Wi-Fi and wired),
// plus any ranges you type and, if asked, the ranges home routers usually hand out.
// For each device that answers it checks the usual camera ports, asks ONVIF directly (this
// works across subnets, unlike the multicast search), reads the maker from the network card
// ID (MAC) and from the device's own web page or video service, and says what it probably is.
// Only home-network (private) addresses are ever scanned.
import os from 'node:os';
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import dgram from 'node:dgram';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isLocalHost } from './catalog.js';
import { probeXml, parseProbe, discover } from './onvif.js';

// ---- Maker from the network card ID (first 3 bytes of the MAC address) ----
const OUI_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'camera-oui.json');
const OUI = new Map();
for (const m of JSON.parse(fs.readFileSync(OUI_FILE, 'utf8')).makers) for (const p of m.oui) OUI.set(p, { brand: m.brand, label: m.label, kind: m.kind });
export const normMac = mac => { const h = String(mac || '').replace(/[^0-9a-f]/gi, '').toUpperCase(); return h.length === 12 ? h.match(/../g).join(':') : ''; };
export function makerFromMac(mac) { const h = normMac(mac).replace(/:/g, ''); return h ? OUI.get(h.slice(0, 6)) || null : null; }

// ---- Ports cameras and recorders use ----
export const PORTS = [
  [80, 'web page'], [443, 'secure web page'], [554, 'RTSP video'], [8554, 'RTSP video'], [10554, 'RTSP video (Night Owl THD style)'],
  [552, 'RTSP video (older Night Owl DVR style)'], [8000, 'Hikvision-style service port'], [8080, 'web page'], [88, 'web page (Foscam style)'],
  [8899, 'ONVIF (Xiongmai style)'], [2020, 'ONVIF (TP-Link Tapo style)'], [9000, 'Reolink-style service port'],
  [37777, 'Dahua-style service port'], [34567, 'XMeye (Xiongmai) service port'],
];
const RTSP = [554, 8554, 10554, 552], WEB = [80, 8080, 88];
const FIRST = [80, 554, 443]; // enough to tell whether something lives at an address
export const portName = p => (PORTS.find(x => x[0] === p) || [p, ''])[1];

// ---- Address ranges ----
export const ip2n = ip => ip.split('.').reduce((a, b) => a * 256 + Number(b), 0);
export const n2ip = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const isIp = s => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s) && s.split('.').every(x => +x <= 255);
export const MAX_RANGE = 1024, MAX_HOSTS = 4096;
// Ranges home routers usually hand out. Used only when "Also try common home ranges" is ticked.
export const COMMON = ['192.168.0.0/24', '192.168.1.0/24', '192.168.2.0/24', '192.168.10.0/24', '192.168.50.0/24', '192.168.68.0/24', '192.168.86.0/24',
  '192.168.88.0/24', '192.168.100.0/24', '10.0.0.0/24', '10.0.1.0/24', '10.1.1.0/24'];

// One range as typed: 192.168.1.0/24, 192.168.1.*, 192.168.1 (whole), 192.168.1.10-60,
// 192.168.1.10-192.168.1.60, or one address. Returns { label, from, to } or { error }.
export function parseRange(s) {
  s = String(s).trim(); if (!s) return null;
  let from, to, m;
  if ((m = /^([\d.]+)\/(\d{1,2})$/.exec(s))) {
    if (!isIp(m[1])) return { error: `${s}: not an address` };
    const bits = +m[2]; if (bits < 22 || bits > 32) return { error: `${s}: use /22 to /32 (a /24 is one normal home network)` };
    const size = 2 ** (32 - bits), base = ip2n(m[1]) - (ip2n(m[1]) % size);
    [from, to] = bits >= 31 ? [base, base + size - 1] : [base + 1, base + size - 2];
  } else if ((m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})(?:\.\*|\.0?)?$/.exec(s)) && isIp(m[1] + '.0')) {
    [from, to] = [ip2n(m[1] + '.1'), ip2n(m[1] + '.254')];
  } else if ((m = /^([\d.]+)\s*-\s*([\d.]+)$/.exec(s))) {
    const end = /^\d{1,3}$/.test(m[2]) ? m[1].replace(/\d+$/, m[2]) : m[2];
    if (!isIp(m[1]) || !isIp(end)) return { error: `${s}: not a range` };
    [from, to] = [ip2n(m[1]), ip2n(end)]; if (to < from) [from, to] = [to, from];
  } else if (isIp(s)) [from, to] = [ip2n(s), ip2n(s)];
  else return { error: `${s}: not an address or range` };
  if (!isLocalHost(n2ip(from)) || !isLocalHost(n2ip(to))) return { error: `${s}: only home-network addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x) can be scanned` };
  if (to - from + 1 > MAX_RANGE) return { error: `${s}: too big (most ${MAX_RANGE} addresses per range)` };
  return { label: s, from, to };
}
// Many ranges (comma, space or line separated) -> { ranges, hosts, errors }.
export function parseRanges(list) {
  const items = (Array.isArray(list) ? list : String(list || '').split(/[\s,;]+/)).flatMap(x => String(x).split(/[\s,;]+/));
  const ranges = [], errors = [], hosts = new Set();
  for (const it of items) {
    const r = parseRange(it); if (!r) continue; if (r.error) { errors.push(r.error); continue; }
    if (hosts.size + (r.to - r.from + 1) > MAX_HOSTS) { errors.push(`${r.label}: skipped, a scan can cover at most ${MAX_HOSTS} addresses`); continue; }
    ranges.push(r); for (let n = r.from; n <= r.to; n++) hosts.add(n);
  }
  return { ranges, errors, hosts: [...hosts].sort((a, b) => a - b).map(n2ip) };
}

// ---- This computer's networks ----
const maskBits = m => m.split('.').reduce((a, o) => a + ((+o).toString(2).match(/1/g) || []).length, 0);
export function localNetworks(ifaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(ifaces)) for (const a of list || []) {
    if (!a || a.internal || !(a.family === 'IPv4' || a.family === 4) || !isLocalHost(a.address) || /^(127|169\.254)\./.test(a.address)) continue;
    const bits = a.cidr ? +a.cidr.split('/')[1] : maskBits(a.netmask || '255.255.255.0');
    const use = Math.max(bits, 24), size = 2 ** (32 - use), base = ip2n(a.address) - (ip2n(a.address) % size);
    const virtual = /vethernet|virtualbox|vmware|hyper-v|wsl|docker|vbox|loopback|tailscale|zerotier|hamachi|vpn|tap|tun/i.test(name);
    out.push({
      name, address: a.address, mac: normMac(a.mac), range: `${n2ip(base)}/${use}`, wide: bits < 24, virtual,
      kind: virtual ? 'Virtual' : /wi-?fi|wlan|wireless|802\.11/i.test(name) ? 'Wi-Fi' : /ethernet|^eth|^en|^lan/i.test(name) ? 'Wired' : '',
    });
  }
  return out;
}

// ---- What the computer already knows: neighbours (ARP) and routers (default gateway) ----
export function parseArp(text) {
  const out = new Map();
  for (const m of String(text).matchAll(/(\d{1,3}(?:\.\d{1,3}){3})[^\n]*?\s([0-9a-f]{1,2}(?:[:-][0-9a-f]{1,2}){5})(?![0-9a-f:-])/gi)) {
    const mac = normMac(m[2].split(/[:-]/).map(x => x.padStart(2, '0')).join(''));
    if (!mac || /^(FF:FF:FF:FF:FF:FF|00:00:00:00:00:00)$/.test(mac) || /^01:00:5E/.test(mac)) continue;
    out.set(m[1], mac);
  }
  return out;
}
export function parseGateways(text) {
  const out = new Set(); let inGw = false;
  for (const line of String(text).split(/\r?\n/)) {
    if (/Default Gateway|Passerelle par d|Standardgateway|Puerta de enlace/i.test(line)) inGw = true;
    else if (inGw && !/^\s+\S+\s*$/.test(line)) inGw = false;
    if (inGw) for (const m of line.matchAll(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g)) if (m[1] !== '0.0.0.0') out.add(m[1]);
  }
  return [...out];
}
export function parseProcRoute(text) { // Linux /proc/net/route: gateway is little-endian hex
  return String(text).split('\n').slice(1).map(l => l.trim().split(/\s+/)).filter(f => f[1] === '00000000' && f[2] && f[2] !== '00000000')
    .map(f => n2ip(parseInt(f[2].match(/../g).reverse().join(''), 16)));
}
const run = (cmd, args) => new Promise(res => execFile(cmd, args, { windowsHide: true, timeout: 8000 }, (e, out) => res(e ? '' : String(out))));
export async function readArp() {
  if (process.platform === 'win32') return parseArp(await run('arp', ['-a']));
  try { return parseArp(fs.readFileSync('/proc/net/arp', 'utf8')); } catch { return parseArp(await run('arp', ['-an'])); }
}
export async function readGateways() {
  if (process.platform === 'win32') return parseGateways(await run('ipconfig', []));
  try { return parseProcRoute(fs.readFileSync('/proc/net/route', 'utf8')); } catch { return []; }
}

// ---- Talking to one address ----
// 'open', 'closed' (something is there but the port is shut) or 'none' (nothing answered).
export function knock(host, port, ms) {
  return new Promise(res => {
    const s = net.connect({ host, port }); let done = false;
    const end = v => { if (done) return; done = true; s.destroy(); res(v); };
    s.setTimeout(ms, () => end('none')); s.once('connect', () => end('open'));
    s.once('error', e => end(e.code === 'ECONNREFUSED' || e.code === 'ECONNRESET' ? 'closed' : 'none'));
  });
}
// The device's own web page: server name, login realm and page title (it often names the maker).
export function webBanner(host, port, ms = 3000) {
  return new Promise(res => {
    const req = http.get({ host, port, path: '/', timeout: ms, headers: { 'User-Agent': 'Mozilla/5.0 CameraFinder', Connection: 'close' } }, r => {
      let body = ''; r.setEncoding('latin1');
      r.on('data', d => { body += d; if (body.length > 16000) r.destroy(); });
      const fin = () => res({ status: r.statusCode, server: String(r.headers.server || ''), realm: String(r.headers['www-authenticate'] || ''),
        location: String(r.headers.location || ''), title: ((/<title[^>]*>([^<]{0,120})/i.exec(body) || [])[1] || '').trim(), body: body.slice(0, 16000) });
      r.on('end', fin); r.on('close', fin);
    });
    req.on('timeout', () => req.destroy()); req.on('error', () => res(null));
  });
}
// The video service's own name (RTSP OPTIONS answer), e.g. "Dahua Rtsp Server" or "Hikvision".
export function rtspBanner(host, port, ms = 3000) {
  return new Promise(res => {
    const s = net.connect({ host, port }); let got = ''; let done = false;
    const end = () => { if (done) return; done = true; s.destroy(); res(got ? { server: (/^Server:\s*(.+)$/im.exec(got) || [])[1]?.trim() || '', status: got.split('\r\n')[0], realm: (/^WWW-Authenticate:\s*(.+)$/im.exec(got) || [])[1]?.trim() || '' } : null); };
    s.setTimeout(ms, end); s.on('error', end);
    s.on('connect', () => s.write(`OPTIONS rtsp://${host}:${port}/ RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: CameraFinder\r\n\r\n`));
    s.on('data', d => { got += d.toString('latin1'); if (got.includes('\r\n\r\n') || got.length > 4000) end(); });
    s.on('close', end);
  });
}

// ---- Who made it, from what the device says about itself ----
const SAYS = [
  [/hikvision|App-webs|DNVRS-Webs|Hikvision-Webs|\bDS-\d|\bDS-[27]\w/i, 'hikvision', 'Hikvision'],
  [/hilook/i, 'hilook', 'HiLook'], [/annke/i, 'annke', 'Annke'], [/ezviz/i, 'ezviz', 'EZVIZ'],
  [/night ?owl|nightowl/i, 'nightowl', 'Night Owl'],
  [/amcrest/i, 'amcrest', 'Amcrest'], [/lorex/i, 'lorex', 'Lorex'], [/imou/i, 'imou', 'Imou'],
  [/dahua|\bDH-\w|Dahua Rtsp Server/i, 'dahua', 'Dahua'],
  [/reolink/i, 'reolink', 'Reolink'], [/\bVIGI\b/i, 'vigi', 'TP-Link VIGI'], [/tapo/i, 'tapo', 'TP-Link Tapo'],
  [/foscam|IPCam Client|Netwave/i, 'foscam', 'Foscam'], [/uniview|\bUNV\b/i, 'uniview', 'Uniview'],
  [/\baxis\b/i, 'axis', 'Axis'], [/wisenet|hanwha|samsung techwin/i, 'hanwha', 'Hanwha Vision (Wisenet)'],
  [/vivotek/i, 'vivotek', 'Vivotek'], [/milesight/i, 'milesight', 'Milesight'], [/swann/i, 'swann', 'Swann'],
  [/zosi/i, 'zosi', 'ZOSI'], [/q-?see/i, 'qsee', 'Q-See'], [/grandstream/i, 'grandstream', 'Grandstream'],
  [/\bDCS-\d|d-link/i, 'dlink', 'D-Link'], [/\bbosch\b/i, 'bosch', 'Bosch'], [/i-pro|panasonic/i, 'panasonic', 'Panasonic / i-PRO'],
  [/unifi protect|unifi video/i, 'unifi', 'Ubiquiti UniFi Protect'],
  [/xmeye|NETSurveillance|xiongmai|uc-httpd/i, 'xmeye', 'XMeye / Xiongmai'],
];
const ROUTER = /router|gateway|RouterOS|mikrotik|\bASUS\b|NETGEAR|Nighthawk|Orbi|Linksys|Velop|Archer|\bDeco\b|Xfinity|\bFios\b|eero|OpenWrt|LuCI|DD-WRT|pfSense|OPNsense|Synology Router|Google Wifi|Nest Wifi|Arris|Technicolor|Sagemcom|Huawei HG|ZTE|Ubiquiti|UniFi Network|EdgeOS|AmpliFi|TP-?LINK.*(Wireless|router)|Wireless Router/i;
const RECORDER = /\b(DVR|NVR|XVR|HVR)\b/i;
export function whoSays(text) { for (const [re, brand, label] of SAYS) if (re.test(text)) return { brand, label }; return null; }

// Put everything known about one address together into a short verdict.
export function judge(d, gateways = []) {
  const said = [d.web?.server, d.web?.realm, d.web?.title, d.web?.location, d.web?.body?.slice(0, 4000), d.rtsp?.server, d.rtsp?.realm, d.onvif?.name, d.onvif?.hardware].filter(Boolean).join(' \n ');
  const open = new Set(d.ports || []);
  const mac = d.mac ? makerFromMac(d.mac) : null;
  const says = whoSays([d.onvif?.name, d.onvif?.hardware].filter(Boolean).join(' ')) || whoSays(said);
  const hints = [];
  if (open.has(37777)) hints.push('Dahua-style service port 37777 (Dahua, Amcrest, Lorex and some Night Owl recorders)');
  if (open.has(34567)) hints.push('XMeye service port 34567 (Xiongmai-made cameras and recorders, sold under many names)');
  if (open.has(8000) && open.has(554)) hints.push('Hikvision-style ports 8000 and 554');
  if (open.has(10554)) hints.push('RTSP on 10554: Night Owl THD recorders use this');
  if (open.has(552)) hints.push('RTSP on 552: older Night Owl DVRs use this');
  if (open.has(9000) && open.has(554)) hints.push('Reolink-style ports 9000 and 554');
  if (open.has(2020)) hints.push('ONVIF on 2020: TP-Link Tapo cameras use this');
  let guess = says || null, how = says ? (d.onvif && whoSays([d.onvif.name, d.onvif.hardware].join(' ')) ? 'ONVIF' : 'its own web page or video service') : '';
  if (!guess && mac && mac.kind === 'camera') { guess = { brand: mac.brand, label: mac.label }; how = 'network card ID (MAC)'; }
  if (!guess && open.has(37777)) { guess = { brand: 'dahua', label: 'Dahua-style' }; how = 'its ports'; }
  if (!guess && open.has(34567)) { guess = { brand: 'xmeye', label: 'XMeye / Xiongmai-style' }; how = 'its ports'; }
  if (!guess && open.has(10554)) { guess = { brand: 'nightowl', label: 'Night Owl (THD style)' }; how = 'its ports'; }
  if (!guess && open.has(552)) { guess = { brand: 'nightowl', label: 'Night Owl (older DVR style)' }; how = 'its ports'; }
  if (!guess && open.has(8000) && open.has(554)) { guess = { brand: 'hikvision', label: 'Hikvision-style' }; how = 'its ports'; }
  if (!guess && open.has(2020)) { guess = { brand: 'tapo', label: 'TP-Link Tapo' }; how = 'its ports'; }
  const rtspPort = RTSP.find(p => open.has(p)) || 0;
  const cloud = ['wyze', 'ring', 'arlo', 'nest', 'blink', 'simplisafe'].includes(guess?.brand) && !rtspPort;
  const camera = !!(rtspPort || d.onvif || (mac && mac.kind === 'camera') || (says && !ROUTER.test(said)) || open.has(37777) || open.has(34567) || open.has(8899) || open.has(2020));
  const router = gateways.includes(d.ip) || (!rtspPort && !d.onvif && ROUTER.test(said)) || (!camera && mac?.kind === 'mixed' && WEB.some(p => open.has(p)) && ROUTER.test(said));
  const kind = router ? 'router' : cloud ? 'cloud' : camera ? (RECORDER.test(said) ? 'recorder' : 'camera') : 'device';
  return {
    ip: d.ip, kind, maker: guess, how, mac: d.mac || '', macMaker: mac ? mac.label : '', gateway: gateways.includes(d.ip),
    ports: [...open].sort((a, b) => a - b), rtspPort, webPort: WEB.find(p => open.has(p)) || (open.has(443) ? 443 : 0),
    onvif: d.onvif || null, title: d.web?.title || '', server: [d.web?.server, d.rtsp?.server].filter(Boolean).join(' · '), hints,
    name: d.onvif?.name || (/^(login|log in|sign in|web ?client|web ?service|index|untitled|document|home|welcome)?$/i.test(d.web?.title || '') ? '' : d.web.title),
  };
}

// Run fn over items, n at a time, until done or stopped.
async function pool(items, n, fn, stopped) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length && !stopped()) await fn(items[i++]); }));
}

// ---- The scan itself (one at a time) ----
export class Scanner {
  constructor(deps = {}) {
    this.deps = { readArp, readGateways, localNetworks, knock, webBanner, rtspBanner, discover, udp: () => dgram.createSocket('udp4'), ...deps };
    this.state = null;
  }
  view() {
    const s = this.state; if (!s) return { running: false };
    const order = { camera: 0, recorder: 0, cloud: 1, router: 2, device: 3 };
    const results = [...s.results.values()].sort((a, b) => order[a.kind] - order[b.kind] || ip2n(a.ip) - ip2n(b.ip));
    return { running: s.running, stopped: s.stopped, phase: s.phase, done: s.done, total: s.total, started: s.started, finished: s.finished,
      ranges: s.ranges.map(r => r.label), errors: s.errors, results, notes: s.finished ? this.notes(results) : [] };
  }
  // Plain-words advice after a scan: second routers, empty ranges.
  notes(results) {
    const s = this.state, out = [];
    const routers = results.filter(r => r.kind === 'router' && !r.gateway);
    for (const r of routers) out.push(`${r.ip} looks like a second router${r.title ? ` ("${r.title}")` : ''}. If cameras are plugged into it, they may be on its own network behind it, which this computer can't see into. Open http://${r.ip} in a browser and look at its list of connected devices (often called DHCP clients or Attached devices) to see the camera addresses, then type that range in Extra ranges.`);
    for (const r of s.ranges.filter(r => r.typed)) {
      if (!results.some(x => ip2n(x.ip) >= r.from && ip2n(x.ip) <= r.to)) out.push(`Nothing answered in ${r.label}. If your cameras are on a separate router, this computer can only reach them when that router is set to Access point (or Bridge) mode, or when the camera recorder is plugged into the main router.`);
    }
    if (!results.some(r => r.kind === 'camera' || r.kind === 'recorder')) out.push('No cameras found. Check that the cameras or recorder are powered and plugged in, then try again with "Also try common home ranges" ticked.');
    return out;
  }
  stop() { if (this.state?.running) this.state.stopped = true; }
  start({ ranges = [], extra = '', common = false, timeout = 900 } = {}) {
    if (this.state?.running) throw new Error('A scan is already running. Wait for it, or click Stop.');
    const typed = parseRanges(extra), picked = parseRanges(ranges), wide = common ? parseRanges(COMMON) : { ranges: [], hosts: [], errors: [] };
    typed.ranges.forEach(r => r.typed = true);
    const own = new Set(this.deps.localNetworks().map(n => n.address));
    const all = [...new Set([...picked.hosts, ...typed.hosts, ...wide.hosts])].filter(ip => !own.has(ip)).slice(0, MAX_HOSTS);
    const errors = [...picked.errors, ...typed.errors];
    if (!all.length) throw new Error(errors[0] || 'Tick a network or type a range to scan.');
    this.state = { running: true, stopped: false, phase: 'Looking for devices', done: 0, total: all.length, started: Date.now(), finished: 0,
      ranges: [...picked.ranges, ...typed.ranges, ...wide.ranges], errors, results: new Map(), hosts: all };
    this.run(Math.max(300, Math.min(3000, +timeout || 900))).catch(e => { this.state.errors.push(e.message); }).finally(() => { this.state.running = false; this.state.finished = Date.now(); this.state.phase = this.state.stopped ? 'Stopped' : 'Done'; });
    return this.view();
  }
  async run(ms) {
    const s = this.state, D = this.deps, stopped = () => s.stopped;
    const inScan = new Set(s.hosts), found = new Map(); // ip -> { ip, ports:Set, onvif }
    const seen = ip => { if (!found.has(ip)) found.set(ip, { ip, ports: new Set(), onvif: null }); return found.get(ip); };
    const gateways = await D.readGateways().catch(() => []);
    // ONVIF: the usual multicast search (this network only) plus a probe sent straight to every
    // address, which also reaches cameras on other subnets.
    const sock = D.udp(); const probe = Buffer.from(probeXml());
    sock.on('message', (msg, r) => { if (!inScan.has(r.address) && !isLocalHost(r.address)) return; const c = parseProbe(msg, r.address); if (c) seen(r.address).onvif = c; });
    sock.on('error', () => {});
    await new Promise(r => { try { sock.bind(0, r); } catch { r(); } });
    const multicast = D.discover(3000).then(list => { for (const c of list) if (isLocalHost(c.ip)) seen(c.ip).onvif ||= c; }).catch(() => {});
    // 1. Who is there? Knock on a few ports at every address.
    await pool(s.hosts, 200, async ip => {
      try { sock.send(probe, 3702, ip); } catch {}
      const r = await Promise.all(FIRST.map(p => D.knock(ip, p, ms)));
      r.forEach((v, i) => { if (v === 'open') seen(ip).ports.add(FIRST[i]); else if (v === 'closed') seen(ip); });
      s.done++;
    }, stopped);
    await multicast;
    await new Promise(r => setTimeout(r, stopped() ? 0 : 800)); // late ONVIF answers
    try { sock.close(); } catch {}
    // Devices the computer has heard from on its own networks (finds cameras that block every port).
    const arp = await D.readArp().catch(() => new Map());
    for (const [ip, mac] of arp) if (inScan.has(ip)) seen(ip).mac = mac;
    if (stopped()) { this.fill(found, gateways); return; }
    // 2. A closer look at each device: the other camera ports, then what it says about itself.
    const devs = [...found.values()];
    s.phase = 'Checking each device'; s.done = 0; s.total = devs.length;
    await pool(devs, 24, async d => {
      const rest = PORTS.map(p => p[0]).filter(p => !d.ports.has(p) && !FIRST.includes(p));
      const r = await Promise.all(rest.map(p => D.knock(d.ip, p, Math.max(ms, 1500))));
      r.forEach((v, i) => { if (v === 'open') d.ports.add(rest[i]); });
      const wp = WEB.find(p => d.ports.has(p)), rp = RTSP.find(p => d.ports.has(p));
      [d.web, d.rtsp] = await Promise.all([wp ? D.webBanner(d.ip, wp) : null, rp ? D.rtspBanner(d.ip, rp) : null]);
      d.ports = [...d.ports];
      s.results.set(d.ip, judge(d, gateways)); s.done++;
    }, stopped);
    this.fill(found, gateways);
  }
  fill(found, gateways) { for (const d of found.values()) if (!this.state.results.has(d.ip)) this.state.results.set(d.ip, judge({ ...d, ports: [...d.ports] }, gateways)); }
}
