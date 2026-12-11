import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneUrls } from '../server/addresses.js';

test('phone addresses list only home-network IPv4 addresses', () => {
  const ifaces = {
    Ethernet: [{ family: 'IPv4', address: '192.168.1.20', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    Loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    Other: [{ family: 'IPv4', address: '169.254.3.4', internal: false }, { family: 'IPv4', address: '172.20.0.5', internal: false }, { family: 4, address: '10.0.0.7', internal: false }],
    Public: [{ family: 'IPv4', address: '8.8.8.8', internal: false }],
  };
  assert.deepEqual(phoneUrls(8765, ifaces), ['http://192.168.1.20:8765', 'http://172.20.0.5:8765', 'http://10.0.0.7:8765']);
});
