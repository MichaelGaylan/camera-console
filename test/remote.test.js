import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CC_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-remote-'));
const { summarize, enableUrl, forwarded, remoteWho, findTailscale, RemoteAccess } = await import('../server/remote.js');
const { isTrusted, fromText } = await import('../server/settings.js');
const { addonList, ADDONS } = await import('../server/addon-list.js');

const ST = {
  BackendState: 'Running', CertDomains: ['camera-pc.tail1234.ts.net'], CurrentTailnet: { Name: 'gaylan@example.com', MagicDNSEnabled: true },
  Self: { DNSName: 'camera-pc.tail1234.ts.net.', TailscaleIPs: ['100.101.102.103', 'fd7a:115c::1'], UserID: 7 },
  User: { 7: { LoginName: 'gaylan@example.com' } },
  Peer: { a: { HostName: 'iPhone', OS: 'iOS', Online: true }, b: { HostName: 'laptop', OS: 'windows', Online: true } },
};
const SERVE = { TCP: { 443: { HTTPS: true } }, Web: { 'camera-pc.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:8765' } } } } };

test('summarize: running, https ready, serving this console', () => {
  const s = summarize(ST, SERVE, 8765);
  assert.equal(s.state, 'running'); assert.equal(s.https, true); assert.equal(s.serving, true); assert.equal(s.funnel, false);
  assert.equal(s.url, 'https://camera-pc.tail1234.ts.net/'); assert.equal(s.login, 'gaylan@example.com'); assert.equal(s.ip, '100.101.102.103');
  assert.deepEqual(s.phones, [{ name: 'iPhone', online: true }]);
});
test('summarize: not serving, other port, funnel, https off, signed out', () => {
  assert.equal(summarize(ST, {}, 8765).serving, false);
  const other = summarize(ST, { Web: { 'x:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } }, 8765);
  assert.equal(other.serving, false); assert.equal(other.otherServe, true); assert.equal(other.url, null);
  assert.equal(summarize(ST, { ...SERVE, AllowFunnel: { 'camera-pc.tail1234.ts.net:443': true } }, 8765).funnel, true);
  assert.equal(summarize({ ...ST, CertDomains: null }, {}, 8765).https, false);
  assert.equal(summarize({ BackendState: 'NeedsLogin' }, {}, 8765).state, 'signed-out');
  assert.equal(summarize({ BackendState: 'Stopped' }, {}, 8765).state, 'stopped');
  assert.equal(summarize({ BackendState: 'NeedsMachineAuth' }, {}, 8765).state, 'needs-approval');
});
test('enableUrl finds the Tailscale page to open', () => {
  assert.equal(enableUrl('Serve is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=nABC123.\n'), 'https://login.tailscale.com/f/serve?node=nABC123');
  assert.equal(enableUrl('error: something else'), null);
});
test('findTailscale on Windows looks in Program Files', () => {
  const env = { ProgramFiles: 'C:\\Program Files' };
  assert.equal(findTailscale(env, p => p === 'C:\\Program Files\\Tailscale\\tailscale.exe', 'win32'), 'C:\\Program Files\\Tailscale\\tailscale.exe');
  assert.equal(findTailscale(env, () => false, 'win32'), null);
  assert.equal(findTailscale({ TAILSCALE_EXE: 'x' }, () => false, 'win32'), 'x');
});

const req = (ip, headers = {}) => ({ socket: { remoteAddress: ip }, headers });
test('remote requests never count as trusted, even with localhost on the list', () => {
  assert.ok(isTrusted(req('127.0.0.1'), 'localhost'));
  const viaTs = req('127.0.0.1', { 'x-forwarded-for': '100.64.1.2', 'tailscale-user-login': 'gaylan@example.com', 'x-forwarded-proto': 'https' });
  assert.ok(forwarded(viaTs)); assert.ok(!isTrusted(viaTs, 'localhost'));
  assert.ok(!isTrusted(req('::1', { forwarded: 'for=1.2.3.4' }), '127.0.0.1'));
  // A forwarded-for header from another device on the network is not "remote access" (it can't fake its socket address).
  assert.ok(!forwarded(req('192.168.1.20', { 'x-forwarded-for': '1.2.3.4' })));
  assert.equal(remoteWho(viaTs), 'remote access, gaylan@example.com, 100.64.1.2');
  assert.equal(fromText(viaTs), 'remote access, gaylan@example.com, 100.64.1.2'); assert.equal(fromText(req('192.168.1.20')), '192.168.1.20');
});

// A pretend Tailscale program: answers from a table, records what it was asked.
function fake({ serveAfterOn = true, enable = false, backend = 'Running' } = {}) {
  const calls = []; let serving = false;
  const run = async (exe, args) => {
    calls.push(args.join(' '));
    const a = args.join(' ');
    if (a === 'status --json') return { code: 0, out: JSON.stringify({ ...ST, BackendState: backend }), err: '' };
    if (a === 'serve status --json') return { code: 0, out: JSON.stringify(serving ? SERVE : {}), err: '' };
    if (a === 'debug prefs') return { code: 0, out: JSON.stringify({ ForceDaemon: true }), err: '' };
    if (a.startsWith('serve --bg')) {
      if (enable) return { code: -1, timedOut: true, out: 'Serve is not enabled on your tailnet.\nTo enable, visit:\n  https://login.tailscale.com/f/serve?node=n1\n', err: '' };
      serving = serveAfterOn; return { code: 0, out: '', err: '' };
    }
    if (a === 'serve --https=443 off') { serving = false; return { code: 0, out: '', err: '' }; }
    return { code: 0, out: '', err: '' };
  };
  return { run, calls };
}
test('RemoteAccess: turn on and off', async () => {
  const f = fake(), logs = [];
  const r = new RemoteAccess({ port: 8765, exe: 'tailscale', run: f.run, log: t => logs.push(t) });
  const s0 = await r.status(); assert.equal(s0.serving, false); assert.equal(s0.unattended, true); assert.equal(s0.installed, true);
  const on = await r.turnOn(); assert.equal(on.serving, true); assert.equal(on.url, 'https://camera-pc.tail1234.ts.net/');
  assert.ok(f.calls.includes('serve --bg --yes --https=443 http://127.0.0.1:8765'));
  assert.ok(!f.calls.some(c => c.startsWith('funnel --bg') || c === 'funnel on'), 'never turns on public Funnel');
  const off = await r.turnOff(); assert.equal(off.serving, false);
  assert.deepEqual(logs, ['Remote access turned on: https://camera-pc.tail1234.ts.net/', 'Remote access turned off.']);
});
test('RemoteAccess: shows the page to enable, refuses when not signed in, and reports a missing install', async () => {
  const r = new RemoteAccess({ port: 8765, exe: 'tailscale', run: fake({ enable: true }).run });
  assert.equal((await r.turnOn()).enable, 'https://login.tailscale.com/f/serve?node=n1');
  const out = await new RemoteAccess({ port: 8765, exe: 'tailscale', run: fake({ backend: 'NeedsLogin' }).run }).turnOn();
  assert.equal(out.state, 'signed-out'); assert.match(out.error, /not connected/);
  assert.equal((await new RemoteAccess({ port: 8765, exe: null }).status()).state, 'not-installed');
  const gone = new RemoteAccess({ port: 8765, exe: 'tailscale', run: async () => ({ missing: true, code: -1, out: '', err: '' }) });
  assert.equal((await gone.status()).installed, false);
});

test('Add-ons list: ids are fixed and show what is on', () => {
  assert.deepEqual(ADDONS.map(a => a.id), ['ai', 'plates', 'faces', 'gate', 'remote']);
  const cams = [{ alerts: { actions: [{ when: 'known', type: 'relay', p: 'http://x' }] } }];
  const on = Object.fromEntries(addonList({ ai: { enabled: true, plates: true, faces: false }, cams, remote: { serving: true } }).map(a => [a.id, a.on]));
  assert.deepEqual(on, { ai: true, plates: true, faces: false, gate: true, remote: true });
  assert.ok(addonList({}).every(a => a.on === false && a.included));
});
