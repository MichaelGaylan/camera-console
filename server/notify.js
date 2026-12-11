// Email and phone push notifications for alerts.
// The mail password and push token stay in data/config.json on the camera PC; the web page never receives them.
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import * as brand from './brand.js';

export function notifyDefaults() {
  return {
    email: { host: '', port: 587, secure: false, user: '', pass: '', from: '', to: '', snapshot: true, perHour: 20 },
    // ntfy: a free push app (iPhone and Android). The topic name works like a password, so it's long and random.
    push: { server: 'https://ntfy.sh', topic: 'cc-' + crypto.randomBytes(12).toString('hex'), token: '', snapshot: true, priority: 4, perHour: 60 },
  };
}

export const withNotifyDefaults = n => {
  const d = notifyDefaults(); n = n || {};
  return { email: { ...d.email, ...n.email }, push: { ...d.push, ...n.push } };
};

// What the web page may see: everything except the secrets, which show only as "set".
export function publicNotify(n) {
  const { pass, ...email } = n.email, { token, ...push } = n.push;
  return { email: { ...email, passSet: !!pass }, push: { ...push, tokenSet: !!token } };
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const okUrl = u => /^https?:\/\/[^\s/]+/i.test(u);

// Merge settings from the page. A blank password/token box keeps the saved one; "clear" boxes remove it.
export function cleanNotify(body, prev) {
  const e = body?.email || {}, p = body?.push || {}, pe = prev.email, pp = prev.push;
  const server = str(p.server ?? pp.server, 200).replace(/\/+$/, '');
  return {
    email: {
      host: str(e.host ?? pe.host, 200), port: int(e.port, 1, 65535, pe.port), secure: e.secure ?? pe.secure,
      user: str(e.user ?? pe.user, 200), pass: e.clearPass ? '' : (e.pass ? String(e.pass).slice(0, 200) : pe.pass),
      from: str(e.from ?? pe.from, 200), to: str(e.to ?? pe.to, 500),
      snapshot: e.snapshot ?? pe.snapshot, perHour: int(e.perHour, 1, 500, pe.perHour),
    },
    push: {
      server: okUrl(server) ? server : pp.server, topic: (str(p.topic ?? pp.topic, 64).replace(/[^A-Za-z0-9_-]/g, '')) || pp.topic,
      token: p.clearToken ? '' : (p.token ? String(p.token).slice(0, 200) : pp.token),
      snapshot: p.snapshot ?? pp.snapshot, priority: int(p.priority, 1, 5, pp.priority), perHour: int(p.perHour, 1, 500, pp.perHour),
    },
  };
}

// Header values must be plain ASCII; anything else is sent RFC 2047-encoded, which ntfy understands.
export const hdr = s => /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + Buffer.from(s, 'utf8').toString('base64') + '?=';

export class Notifier {
  constructor(getSettings) { this.get = getSettings; this.sent = { email: [], push: [] }; this.mailer = null; this.mailKey = ''; }

  // Simple hourly cap so a busy camera can't flood your inbox or phone.
  allow(kind) {
    const now = Date.now(), list = this.sent[kind], cap = this.get()[kind].perHour;
    while (list.length && list[0] < now - 3600000) list.shift();
    if (list.length >= cap) return false;
    list.push(now); return true;
  }

  emailReady() { const e = this.get().email; return !!(e.host && e.to && (e.from || e.user)); }
  pushReady() { const p = this.get().push; return !!(p.server && p.topic); }

  transport() {
    const e = this.get().email, key = JSON.stringify([e.host, e.port, e.secure, e.user, e.pass]);
    if (!this.mailer || key !== this.mailKey) {
      this.mailer?.close?.();
      this.mailer = nodemailer.createTransport({ host: e.host, port: e.port, secure: !!e.secure,
        auth: e.user ? { user: e.user, pass: e.pass } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 });
      this.mailKey = key;
    }
    return this.mailer;
  }

  // msg: { title, text, jpeg?, when, click?, server? }
  async email(msg) {
    const e = this.get().email;
    if (!this.emailReady()) throw new Error('Email is not set up. Open Settings → Email.');
    await this.transport().sendMail({
      from: e.from || e.user, to: e.to, subject: msg.title,
      text: msg.text + '\n\n— ' + (msg.server || brand.APP_NAME),
      attachments: e.snapshot && msg.jpeg ? [{ filename: 'snapshot.jpg', content: msg.jpeg, contentType: 'image/jpeg' }] : [],
    });
  }

  async push(msg) {
    const p = this.get().push;
    if (!this.pushReady()) throw new Error('Phone push is not set up. Open Settings → Phone push.');
    const headers = { Title: hdr(msg.title), Priority: String(msg.when === 'end' ? Math.min(3, p.priority) : p.priority),
      Tags: msg.when === 'end' ? 'white_check_mark' : 'rotating_light' };
    if (p.token) headers.Authorization = 'Bearer ' + p.token;
    if (msg.click && /^https?:\/\/[\x21-\x7e]+$/i.test(msg.click)) headers.Click = msg.click; // tapping the push opens this link
    let body;
    if (p.snapshot && msg.jpeg) { headers.Filename = 'snapshot.jpg'; headers.Message = hdr(msg.text); body = msg.jpeg; }
    else body = msg.text;
    const res = await fetch(p.server + '/' + encodeURIComponent(p.topic), { method: 'PUT', headers, body, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('push server answered ' + res.status + ' ' + (await res.text().catch(() => '')).slice(0, 120).trim());
  }

  // Send for an alert action. Returns null when sent, or a reason it wasn't.
  async send(kind, msg) {
    if (!(kind === 'email' ? this.emailReady() : this.pushReady())) return (kind === 'email' ? 'Email' : 'Phone push') + ' is not set up in Settings';
    if (!this.allow(kind)) return 'hourly limit reached, skipped';
    try { await this[kind](msg); return null; } catch (err) { return err.message; }
  }
}
