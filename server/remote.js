// Remote access add-on: reach the console from anywhere (an iPhone on cell data) through Tailscale,
// a free private network app. Nothing is opened on the router and nothing is public: only phones and
// computers signed in to the owner's own Tailscale account can reach the address, the traffic is
// encrypted end to end, and the console password is still asked for.
// The console never installs Tailscale or signs in for the owner; it only reads Tailscale's status and
// turns its "serve" feature on or off, which gives a private https://<computer>.<name>.ts.net address
// pointing at this console. Funnel (Tailscale's public sharing) is never used.
import fs from 'node:fs';
import { execFile } from 'node:child_process';

// Where the Tailscale command line program is on Windows (installed with the Tailscale app).
export function findTailscale(env = process.env, exists = fs.existsSync, platform = process.platform) {
  if (env.TAILSCALE_EXE) return env.TAILSCALE_EXE;
  if (platform !== 'win32') return 'tailscale';
  const dirs = [env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files'].filter(Boolean);
  for (const d of dirs) { const p = d + '\\Tailscale\\tailscale.exe'; if (exists(p)) return p; }
  return null;
}

// Runs the Tailscale program and resolves { code, out, err, timedOut }, never rejects.
export function runTailscale(exe, args, timeoutMs = 10000) {
  return new Promise(resolve => {
    let child;
    try {
      child = execFile(exe, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 << 20 }, (e, out, err) => {
        resolve({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, out: String(out || ''), err: String(err || ''),
          timedOut: !!(e && e.killed), missing: !!(e && e.code === 'ENOENT') });
      });
    } catch (e) { resolve({ code: -1, out: '', err: e.message, missing: true }); return; }
    child.stdin?.end();
  });
}

// A Tailscale page the owner has to open, if the program printed one (for example
// "Serve is not enabled on your tailnet. To enable, visit: https://login.tailscale.com/f/serve?node=...").
export function enableUrl(text) {
  const m = String(text || '').match(/https:\/\/login\.tailscale\.com\/[^\s"'<>]*/);
  return m ? m[0].replace(/[.,)]+$/, '') : null;
}

const stripDot = s => String(s || '').replace(/\.$/, '');

// Turns `tailscale status --json` and `tailscale serve status --json` into what the window shows.
// Pure, tested in test/remote.test.js.
export function summarize(st, serve, port) {
  if (!st) return { state: 'not-running' };
  const self = st.Self || {};
  const backend = st.BackendState || '';
  const state = backend === 'Running' ? 'running' : backend === 'NeedsLogin' || backend === 'NoState' ? 'signed-out'
    : backend === 'NeedsMachineAuth' ? 'needs-approval' : 'stopped';
  const dns = stripDot(self.DNSName);
  const certs = (st.CertDomains || []).map(stripDot);
  const user = st.User && self.UserID != null ? st.User[self.UserID] : null;
  // What `serve` is doing for this console: a handler that sends https traffic to our port.
  const target = new RegExp(`^(https?://)?(127\\.0\\.0\\.1|localhost):${port}/?$`, 'i');
  let serving = false, other = false, funnel = false, servedHost = null;
  for (const [hostPort, web] of Object.entries(serve?.Web || {})) {
    for (const h of Object.values(web?.Handlers || {})) {
      if (target.test(String(h?.Proxy || ''))) { serving = true; servedHost = hostPort.replace(/:443$/, ''); }
      else other = true;
    }
  }
  for (const [hostPort, on] of Object.entries(serve?.AllowFunnel || {})) if (on) funnel = true, servedHost = servedHost || hostPort.replace(/:443$/, '');
  return {
    state, dns, https: !!dns && certs.includes(dns), magicDns: st.CurrentTailnet?.MagicDNSEnabled !== false,
    tailnet: st.CurrentTailnet?.Name || '', login: user?.LoginName || '', ip: (self.TailscaleIPs || []).find(a => a.includes('.')) || '',
    // Phones on the same Tailscale account (so the window can tick the iPhone step).
    phones: Object.values(st.Peer || {}).filter(p => /^(ios|android)$/i.test(p?.OS || '')).map(p => ({ name: String(p.HostName || '').slice(0, 60), online: !!p.Online })),
    serving, otherServe: other, funnel, url: serving && (servedHost || dns) ? `https://${servedHost || dns}/` : null,
  };
}

// Is this request coming through a forwarder on this same computer (Tailscale serve, or any other
// proxy)? Such requests must never count as a trusted device: they come from 127.0.0.1, which an
// owner might have put on the trusted list for the camera PC itself.
export function forwarded(req) {
  const ip = String(req.socket?.remoteAddress || '').replace(/^::ffff:/i, '');
  const h = req.headers || {};
  return (ip === '127.0.0.1' || ip === '::1') && !!(h['x-forwarded-for'] || h['tailscale-user-login'] || h['x-forwarded-proto'] || h.forwarded);
}
// Who a remote request is from, for the Log (Tailscale adds the signed-in person's account).
export function remoteWho(req) {
  const h = req.headers || {};
  const who = String(h['tailscale-user-login'] || '').slice(0, 100);
  const ip = String(h['x-forwarded-for'] || '').split(',')[0].trim().slice(0, 60);
  return 'remote access' + (who ? ', ' + who : '') + (ip ? ', ' + ip : '');
}

export class RemoteAccess {
  // opts: { port, log(text), exe (path or null), run(exe, args, ms) }
  constructor({ port, log, exe = findTailscale(), run = runTailscale }) {
    this.port = port; this.log = log || (() => {}); this.exe = exe; this.run = run; this.busy = false;
  }
  async json(args) {
    const r = await this.run(this.exe, args, 10000);
    if (r.missing) return { missing: true };
    try { return { data: JSON.parse(r.out) }; } catch { return { error: (r.err || r.out).trim().slice(0, 300) || 'No answer from Tailscale.' }; }
  }
  async status() {
    if (!this.exe) return { installed: false, state: 'not-installed', port: this.port };
    const st = await this.json(['status', '--json']);
    if (st.missing) return { installed: false, state: 'not-installed', port: this.port };
    if (!st.data) return { installed: true, state: 'not-running', error: st.error, port: this.port };
    const sv = st.data.BackendState === 'Running' ? await this.json(['serve', 'status', '--json']) : {};
    const unattended = await this.json(['debug', 'prefs']);
    return { installed: true, ...summarize(st.data, sv.data || {}, this.port), unattended: unattended.data ? !!unattended.data.ForceDaemon : null, port: this.port };
  }
  // Turn on the private https address for this console. Returns the new status, plus `enable`
  // (a Tailscale page to open first) or `error` when it couldn't.
  async turnOn() {
    if (this.busy) return { ...(await this.status()), error: 'Already working on it, try again in a few seconds.' };
    this.busy = true;
    try {
      const before = await this.status();
      if (before.state !== 'running') return { ...before, error: 'Tailscale on this computer is not connected yet (steps 1 and 2).' };
      // Tailscale waits for the owner when HTTPS or Serve isn't allowed on their account yet,
      // printing the page to open: give it 15 s, then show that page.
      const r = await this.run(this.exe, ['serve', '--bg', '--yes', '--https=443', `http://127.0.0.1:${this.port}`], 15000);
      const after = await this.status();
      if (after.serving) { this.log(`Remote access turned on: ${after.url}`); return after; }
      const url = enableUrl(r.out + '\n' + r.err);
      if (url) return { ...after, enable: url };
      return { ...after, error: (r.err || r.out).trim().slice(0, 300) || 'Tailscale did not turn it on.' };
    } finally { this.busy = false; }
  }
  async turnOff() {
    // Funnel off first in case it was ever turned on by hand, then the private address.
    await this.run(this.exe, ['funnel', '--https=443', 'off'], 10000);
    const r = await this.run(this.exe, ['serve', '--https=443', 'off'], 10000);
    const after = await this.status();
    if (!after.serving && !after.funnel) { this.log('Remote access turned off.'); return after; }
    return { ...after, error: (r.err || r.out).trim().slice(0, 300) || 'Tailscale did not turn it off.' };
  }
}
