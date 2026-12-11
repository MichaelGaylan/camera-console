// Removes the console password so the next visit asks you to choose a new one.
// Cameras and every other setting stay. Run by Start menu → Reset console password
// (as administrator), or by hand: node server/reset-password.js [data folder]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function resetPassword(dataDir) {
  const file = path.join(dataDir, 'config.json');
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return 'No settings file yet, so there is no password to reset.'; }
  delete cfg.password;
  fs.writeFileSync(file + '.tmp', JSON.stringify(cfg, null, 2)); fs.renameSync(file + '.tmp', file);
  fs.rmSync(path.join(dataDir, 'sessions.json'), { force: true }); // sign everyone out
  return 'Password removed. Open the console and choose a new one.';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(resetPassword(path.resolve(process.argv[2] || process.env.CC_DATA || 'data')));
}
