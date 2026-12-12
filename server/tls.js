// Secure connection (HTTPS) on the home network (CAM-037).
// The console makes its own small certificate authority (CA) the first time it starts, and uses it to
// sign the certificate the web server shows. You install the CA certificate on your iPhone once; after
// that, https://<this computer>:<port> opens with no warning, and the iPhone allows the microphone.
// When the computer's address changes, only the server certificate is made again (signed by the same CA),
// so the iPhone doesn't need anything new.
//
// Safety: the CA can only vouch for home-network names (private addresses, localhost, this computer's
// name, *.local), written into the CA itself as name constraints. Even if someone copied the CA key off
// this computer, phones that trust it would still refuse it for any real website such as a bank.
// The keys stay in data/tls and are never sent to a page; only ca.crt (public) can be downloaded.
import crypto from 'node:crypto';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import forge from 'node-forge';

const { pki, asn1 } = forge;
const DAY = 24 * 3600 * 1000;
// Apple refuses server certificates valid for more than 825 days, so stay under it; renew 30 days early.
const LEAF_DAYS = 800, RENEW_DAYS = 30, CA_YEARS = 20;
// Address ranges the CA may vouch for: home networks, this computer, and Tailscale's private range.
export const PERMITTED_NETS = [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16], ['100.64.0.0', 10]];
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

const ipBytes = ip => ip.split('.').map(Number);
const maskBytes = bits => [0, 1, 2, 3].map(i => { const b = Math.max(0, Math.min(8, bits - i * 8)); return (0xff << (8 - b)) & 0xff; });
const bytesStr = arr => String.fromCharCode(...arr);
// A computer name usable in a certificate: letters, digits and hyphens only.
export const hostLabel = (h = os.hostname()) => { const s = String(h || '').split('.')[0].toLowerCase(); return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s) ? s : ''; };

// IPv4 addresses on this computer's private networks (what a phone would type).
export function localIps(ifaces = os.networkInterfaces()) {
  return [...new Set(Object.values(ifaces).flat().filter(a => a && (a.family === 'IPv4' || a.family === 4) && PRIVATE.test(a.address) && !a.address.startsWith('127.'))
    .map(a => a.address))];
}

// Names the server certificate should cover right now.
export function wantedNames(host = hostLabel(), ips = localIps()) {
  const dns = ['localhost', ...(host ? [host, `${host}.local`] : [])];
  return { dns, ips: ['127.0.0.1', ...ips.filter(ip => PRIVATE.test(ip))] };
}

const serial = () => '00' + crypto.randomBytes(16).toString('hex'); // positive, random
const keyPair = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  return { privateKey: pki.privateKeyFromPem(privateKey), publicKey: pki.publicKeyFromPem(publicKey) };
};

// Name constraints extension (RFC 5280 4.2.1.10): only the names above are permitted.
function nameConstraints(host) {
  const C = asn1.Class.CONTEXT_SPECIFIC, U = asn1.Class.UNIVERSAL;
  const sub = gn => asn1.create(U, asn1.Type.SEQUENCE, true, [gn]);
  const dns = d => sub(asn1.create(C, 2, false, d));
  const net = ([ip, bits]) => sub(asn1.create(C, 7, false, bytesStr([...ipBytes(ip), ...maskBytes(bits)])));
  const trees = [...['localhost', 'local', ...(host ? [host] : [])].map(dns), ...PERMITTED_NETS.map(net)];
  return asn1.create(U, asn1.Type.SEQUENCE, true, [asn1.create(C, 0, true, trees)]);
}

export function makeCa(host = hostLabel(), now = Date.now()) {
  const k = keyPair(), cert = pki.createCertificate();
  cert.publicKey = k.publicKey; cert.serialNumber = serial();
  cert.validity.notBefore = new Date(now - DAY); cert.validity.notAfter = new Date(now + CA_YEARS * 365 * DAY);
  const name = [{ name: 'commonName', value: `Camera Console certificate (${host || 'this computer'})` }, { name: 'organizationName', value: 'Camera Console' }];
  cert.setSubject(name); cert.setIssuer(name);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true, pathLenConstraint: 0, critical: true },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    { name: 'subjectKeyIdentifier' },
    { id: '2.5.29.30', critical: true, value: nameConstraints(host) },
  ]);
  cert.sign(k.privateKey, forge.md.sha256.create());
  return { host, key: pki.privateKeyToPem(k.privateKey), cert: pki.certificateToPem(cert) };
}

export function makeLeaf(ca, names, now = Date.now()) {
  const caCert = pki.certificateFromPem(ca.cert), caKey = pki.privateKeyFromPem(ca.key);
  const k = keyPair(), cert = pki.createCertificate();
  cert.publicKey = k.publicKey; cert.serialNumber = serial();
  cert.validity.notBefore = new Date(now - DAY); cert.validity.notAfter = new Date(now + LEAF_DAYS * DAY);
  cert.setSubject([{ name: 'commonName', value: names.dns[1] || names.dns[0] }]);
  cert.setIssuer(caCert.subject.attributes);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false, critical: true },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: [...names.dns.map(value => ({ type: 2, value })), ...names.ips.map(ip => ({ type: 7, ip }))] },
    { name: 'subjectKeyIdentifier' },
    { name: 'authorityKeyIdentifier', keyIdentifier: caCert.generateSubjectKeyIdentifier().getBytes() },
  ]);
  cert.sign(caKey, forge.md.sha256.create());
  return { key: pki.privateKeyToPem(k.privateKey), cert: pki.certificateToPem(cert) };
}

// What a certificate covers and until when (read with Node's own X.509 reader).
export function describe(pem) {
  const x = new crypto.X509Certificate(pem), san = x.subjectAltName || '';
  return { dns: [...san.matchAll(/DNS:([^,\s]+)/g)].map(m => m[1]), ips: [...san.matchAll(/IP Address:([^,\s]+)/g)].map(m => m[1]),
    validTo: new Date(x.validTo).getTime(), fingerprint: x.fingerprint256 };
}

// Does the current server certificate still fit? Missing names, a new CA, or close to expiry mean no.
export function leafFits(leafPem, caPem, names, now = Date.now()) {
  try {
    const d = describe(leafPem), x = new crypto.X509Certificate(leafPem);
    if (!x.verify(new crypto.X509Certificate(caPem).publicKey)) return false;
    if (d.validTo - now < RENEW_DAYS * DAY) return false;
    return names.dns.every(n => d.dns.includes(n)) && names.ips.every(n => d.ips.includes(n));
  } catch { return false; }
}

const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const write = (f, s) => fs.writeFileSync(f, s, { mode: 0o600 });

// Make or reuse the CA and server certificate in dir. Returns { key, cert, ca, made } for the web server.
// `made` lists what was made this time ('ca', 'server'), for the Log.
export function ensureCerts(dir, { host = hostLabel(), ips = localIps(), now = Date.now() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const f = n => path.join(dir, n), made = [];
  let ca = { key: read(f('ca.key')), cert: read(f('ca.crt')), host: (read(f('ca.host')) || '').trim() };
  if (!ca.key || !ca.cert) {
    ca = makeCa(host, now); write(f('ca.key'), ca.key); write(f('ca.crt'), ca.cert); write(f('ca.host'), ca.host); made.push('ca');
  }
  // The CA only allows the computer name it was made with, so a renamed computer is reached by address.
  const names = wantedNames(host && host === ca.host ? host : '', ips);
  let leaf = { key: read(f('server.key')), cert: read(f('server.crt')) };
  if (!leaf.key || !leaf.cert || !leafFits(leaf.cert, ca.cert, names, now)) {
    leaf = makeLeaf(ca, names, now); write(f('server.key'), leaf.key); write(f('server.crt'), leaf.cert); made.push('server');
  }
  return { key: leaf.key, cert: leaf.cert, ca: ca.cert, made, names };
}

// One port for both: a connection that starts with a TLS handshake (first byte 0x16) goes to the HTTPS
// server, anything else to plain HTTP. So the port setup picked (8765) and its firewall rule stay as
// they are, and http:// keeps working for the camera computer itself and for Tailscale's remote access.
export function listenBoth({ http, https }, port, host) {
  const server = net.createServer(socket => {
    socket.setTimeout(30000, () => socket.destroy()); // a connection that never says anything
    socket.once('data', buf => {
      socket.setTimeout(0);
      socket.pause(); socket.unshift(buf);
      (buf[0] === 0x16 ? https : http).emit('connection', socket);
      process.nextTick(() => socket.resume());
    });
    socket.on('error', () => socket.destroy());
  });
  return server.listen(port, host);
}
