// Export and import the camera list (CAM-106-108): every camera with all its settings
// (addresses, motion and detection zones, alerts, recording, AI) plus the wall layout, in one
// file, so a new computer can be set up by importing it.
//
// Camera passwords are left out unless asked for. When they are included they are never
// written as plain text: they are locked with a file password the person chooses
// (scrypt key + AES-256-GCM), so a copied or emailed file doesn't give away the cameras.
import crypto from 'node:crypto';

export const FILE_TYPE = 'camera-console-cameras';
export const FILE_VERSION = 1;
export const MIN_FILE_PASSWORD = 8;
const KDF = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// rtsp://admin:secret@192.168.1.5/x -> rtsp://admin@192.168.1.5/x (the user name stays).
export function stripUrlPassword(u) {
  const s = String(u || '');
  return s.replace(/^([a-z][a-z0-9+.-]*:\/\/)([^@/?#]*)@/i, (all, scheme, auth) => {
    const i = auth.indexOf(':');
    return i < 0 ? all : scheme + auth.slice(0, i) + '@';
  });
}

// Split one camera into what can be shown in the file and the secret parts.
function split(cam) {
  const pub = JSON.parse(JSON.stringify(cam));
  pub.pass = ''; pub.detectUrl = stripUrlPassword(cam.detectUrl); pub.recordUrl = stripUrlPassword(cam.recordUrl);
  const secret = cam.pass || pub.detectUrl !== (cam.detectUrl || '') || pub.recordUrl !== (cam.recordUrl || '')
    ? { pass: cam.pass || '', detectUrl: cam.detectUrl || '', recordUrl: cam.recordUrl || '' } : null;
  return { pub, secret };
}

function keyFor(password, salt) { return crypto.scryptSync(String(password), salt, 32, KDF); }
export function seal(obj, password) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(password, salt), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { alg: 'aes-256-gcm', kdf: 'scrypt', n: KDF.N, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
export function open(box, password) {
  try {
    if (box?.alg !== 'aes-256-gcm' || box.kdf !== 'scrypt' || box.n !== KDF.N) throw new Error('format');
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(password, Buffer.from(box.salt, 'base64')), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
  } catch { return null; }
}

// Build the file. opts: { passwords: boolean, filePassword, app, version, name, now }.
export function buildExport(cams, layout, opts = {}) {
  const parts = cams.map(split), secrets = {};
  parts.forEach((p, i) => { if (p.secret) secrets[cams[i].id] = p.secret; });
  const withPw = !!opts.passwords && Object.keys(secrets).length > 0;
  if (opts.passwords && String(opts.filePassword || '').length < MIN_FILE_PASSWORD)
    throw new Error(`Choose a file password of at least ${MIN_FILE_PASSWORD} characters to include camera passwords.`);
  return {
    type: FILE_TYPE, fileVersion: FILE_VERSION, app: opts.app || '', appVersion: opts.version || '', console: opts.name || '',
    exported: new Date(opts.now ?? Date.now()).toISOString(),
    passwords: withPw ? 'locked' : 'none',
    cameras: parts.map(p => p.pub),
    layout: layout || null,
    ...(withPw ? { secrets: seal(secrets, opts.filePassword) } : {}),
  };
}

// Read a file. Returns { cameras, layout, passwords: 'none' | 'locked' | 'unlocked' | 'skipped' }.
// With a locked file and no file password, cameras come without passwords ('skipped').
export function readExport(file, filePassword) {
  if (!file || file.type !== FILE_TYPE || !Array.isArray(file.cameras))
    throw new Error("That isn't a Camera Console camera list. Export one from Settings → Export / Import on the other computer.");
  if (file.fileVersion > FILE_VERSION) throw new Error('This camera list was made by a newer version. Update this console first (About → Check for updates).');
  const cameras = file.cameras.filter(c => c && typeof c === 'object').slice(0, 200).map(c => ({ ...c }));
  let passwords = file.secrets ? 'locked' : 'none';
  if (file.secrets && filePassword) {
    const s = open(file.secrets, filePassword);
    if (!s) throw new Error('Wrong file password. Nothing was imported.');
    for (const c of cameras) { const x = s[c.id]; if (x) Object.assign(c, { pass: String(x.pass || ''), detectUrl: String(x.detectUrl || ''), recordUrl: String(x.recordUrl || '') }); }
    passwords = 'unlocked';
  } else if (file.secrets) passwords = 'skipped';
  return { cameras, layout: file.layout && typeof file.layout === 'object' ? file.layout : null, passwords };
}

// Decide what each imported camera becomes. existing: the cameras on this console.
// replace: a camera with the same name is updated in place (keeps its recordings) instead of
// adding a second one. Returns [{ incoming, target (existing camera or null), id }].
// When a camera is replaced and the file has no password for it, the password already on
// this console is kept if the address is the same.
export function planImport(incoming, existing, { replace = true, newId }) {
  const byName = new Map(existing.map(c => [String(c.name).trim().toLowerCase(), c]));
  const used = new Set(existing.map(c => c.id)), taken = new Set();
  return incoming.map(inc => {
    const target = replace ? byName.get(String(inc.name || '').trim().toLowerCase()) : null;
    if (target && !taken.has(target.id)) {
      taken.add(target.id);
      const merged = { ...inc };
      if (!inc.pass && target.pass) merged.pass = target.pass;
      for (const k of ['detectUrl', 'recordUrl'])
        if (stripUrlPassword(target[k]) === inc[k] && target[k] !== inc[k]) merged[k] = target[k];
      return { incoming: merged, target, id: target.id };
    }
    // Keep the camera's id from the other computer when it's free, so copied recordings match.
    let id = /^cam-[a-f0-9]{8}$/.test(inc.id || '') && !used.has(inc.id) ? inc.id : newId();
    while (used.has(id)) id = newId();
    used.add(id);
    return { incoming: inc, target: null, id };
  });
}
