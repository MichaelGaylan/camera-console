// ONVIF: find cameras on the home network (WS-Discovery) and ask a camera for its stream addresses.
// No extra packages: discovery is one UDP multicast probe, the rest is plain SOAP over HTTP.
import dgram from 'node:dgram';
import crypto from 'node:crypto';

const uuid = () => crypto.randomUUID();
const tag = (xml, name) => { const m = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i').exec(xml); return m ? m[1].trim() : ''; };
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\b([^>]*)>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'gi'))].map(m => ({ attrs: m[1], body: m[2] }));
const scope = (scopes, key) => decodeURIComponent((new RegExp(`onvif://www\\.onvif\\.org/${key}/([^\\s]+)`, 'i').exec(scopes) || [])[1] || '').replace(/_/g, ' ');

// The WS-Discovery probe a camera answers (sent to the multicast group, or straight to one address).
export const probeXml = () => `<?xml version="1.0" encoding="UTF-8"?><e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl"><e:Header><w:MessageID>uuid:${uuid()}</w:MessageID><w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To><w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header><e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>`;

// Read a camera's answer to the probe: { ip, xaddr, name, hardware }, or null if it isn't one.
export function parseProbe(xml, address) {
  xml = String(xml);
  const xaddrs = tag(xml, 'XAddrs').split(/\s+/).filter(x => /^https?:\/\//.test(x));
  const scopes = tag(xml, 'Scopes');
  const xaddr = xaddrs.find(x => x.includes(address)) || xaddrs[0];
  if (!xaddr) return null;
  return { ip: address, xaddr, name: scope(scopes, 'name'), hardware: scope(scopes, 'hardware') };
}

// Send a WS-Discovery probe and collect answers for `ms` milliseconds.
export function discover(ms = 3000) {
  return new Promise(resolve => {
    const found = new Map();
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const probe = probeXml();
    sock.on('message', (msg, rinfo) => {
      if (found.has(rinfo.address)) return;
      const c = parseProbe(msg, rinfo.address); if (c) found.set(rinfo.address, c);
    });
    sock.on('error', () => { try { sock.close(); } catch {} resolve([...found.values()]); });
    sock.bind(0, () => {
      const buf = Buffer.from(probe);
      sock.send(buf, 3702, '239.255.255.250');
      setTimeout(() => sock.send(buf, 3702, '239.255.255.250'), 400); // UDP can drop: send twice
    });
    setTimeout(() => { try { sock.close(); } catch {} resolve([...found.values()].sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))); }, ms);
  });
}

// WS-Security UsernameToken with password digest (what ONVIF cameras expect).
export function security(user, pass, nonce = crypto.randomBytes(16), created = new Date().toISOString()) {
  if (!user) return '';
  const digest = crypto.createHash('sha1').update(Buffer.concat([nonce, Buffer.from(created), Buffer.from(String(pass ?? ''))])).digest('base64');
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<s:Header><Security s:mustUnderstand="1" xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"><UsernameToken><Username>${x(user)}</Username><Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digest}</Password><Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonce.toString('base64')}</Nonce><Created xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">${created}</Created></UsernameToken></Security></s:Header>`;
}

async function soap(url, body, user, pass) {
  const env = `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl" xmlns:trt="http://www.onvif.org/ver10/media/wsdl" xmlns:tt="http://www.onvif.org/ver10/schema">${security(user, pass)}<s:Body>${body}</s:Body></s:Envelope>`;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' }, body: env, signal: AbortSignal.timeout(6000) });
  const text = await r.text();
  if (!r.ok) {
    if (r.status === 401 || /NotAuthorized|Sender not authorized|authority failure/i.test(text)) throw new Error('The camera refused the user or password. Check them, and check that ONVIF is turned on in the camera (some cameras need a separate ONVIF user).');
    throw new Error(`The camera answered with an error (${r.status}).`);
  }
  return text;
}

// Ask a camera for its make, model and stream addresses (one per profile, best first).
export async function streams(xaddr, user, pass) {
  const info = await soap(xaddr, '<tds:GetDeviceInformation/>', user, pass).catch(e => { if (/refused the user/.test(e.message)) throw e; return ''; });
  let media = xaddr;
  try { const caps = await soap(xaddr, '<tds:GetCapabilities><tds:Category>Media</tds:Category></tds:GetCapabilities>', user, pass); media = tag(tag(caps, 'Media'), 'XAddr') || xaddr; } catch (e) { if (/refused the user/.test(e.message)) throw e; }
  const profs = await soap(media, '<trt:GetProfiles/>', user, pass);
  const list = tags(profs, 'Profiles').map(p => ({
    token: (/token="([^"]+)"/.exec(p.attrs) || [])[1], name: tag(p.body, 'Name'),
    width: +tag(tag(p.body, 'Resolution'), 'Width') || 0, height: +tag(tag(p.body, 'Resolution'), 'Height') || 0,
    codec: tag(tag(p.body, 'VideoEncoderConfiguration'), 'Encoding'),
    audioOut: /AudioOutputConfiguration/i.test(p.body),
  })).filter(p => p.token);
  for (const p of list.slice(0, 4)) {
    try {
      const r = await soap(media, `<trt:GetStreamUri><trt:StreamSetup><tt:Stream>RTP-Unicast</tt:Stream><tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport></trt:StreamSetup><trt:ProfileToken>${p.token.replace(/[<&"]/g, '')}</trt:ProfileToken></trt:GetStreamUri>`, user, pass);
      p.uri = tag(r, 'Uri').replace(/&amp;/g, '&');
    } catch { p.uri = ''; }
  }
  return {
    manufacturer: tag(info, 'Manufacturer'), model: tag(info, 'Model'), firmware: tag(info, 'FirmwareVersion'),
    profiles: list.filter(p => p.uri).sort((a, b) => b.width * b.height - a.width * a.height),
    talk: list.some(p => p.audioOut),
  };
}

// Put the user and password into an address the camera gave (cameras leave them out).
export function withAuth(uri, user, pass) {
  if (!user || !/^rtsps?:\/\//i.test(uri) || /^rtsps?:\/\/[^/]*@/i.test(uri)) return uri;
  return uri.replace(/^(rtsps?:\/\/)/i, `$1${encodeURIComponent(user)}:${encodeURIComponent(pass ?? '')}@`);
}
