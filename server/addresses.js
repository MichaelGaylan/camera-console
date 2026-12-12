import os from 'node:os';

// Addresses a phone on the home network can use, e.g. http://192.168.1.20:8765.
export function phoneUrls(port, ifaces = os.networkInterfaces(), scheme = 'http') {
  const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  return Object.values(ifaces).flat().filter(a => a && (a.family === 'IPv4' || a.family === 4) && !a.internal && priv.test(a.address))
    .map(a => `${scheme}://${a.address}:${port}`);
}
