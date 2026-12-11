import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetPassword } from '../server/reset-password.js';

test('reset removes only the password and signs everyone out', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-pw-'));
  fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify({ password: { salt: 'a', hash: 'b' }, cams: [{ id: 'cam-1', name: 'Drive' }] }));
  fs.writeFileSync(path.join(d, 'sessions.json'), '{"t":1}');
  resetPassword(d);
  const cfg = JSON.parse(fs.readFileSync(path.join(d, 'config.json'), 'utf8'));
  assert.equal(cfg.password, undefined);
  assert.equal(cfg.cams[0].name, 'Drive');
  assert.ok(!fs.existsSync(path.join(d, 'sessions.json')));
});

test('reset with no settings file says so', () => {
  assert.match(resetPassword(fs.mkdtempSync(path.join(os.tmpdir(), 'cc-pw-'))), /no password/);
});
