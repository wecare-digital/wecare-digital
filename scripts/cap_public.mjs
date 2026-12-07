#!/usr/bin/env node
// Run a Capacitor CLI command with capacitor.public.config.ts instead of the
// internal Stack CRM capacitor.config.ts. The CLI has no --config option for
// `sync` or `open`, so the public config is swapped in for the duration of the
// command and the CRM config is always restored, including on failure/signal.
//
// Usage: node scripts/cap_public.mjs <sync|open|copy|update> <android|ios>
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [command, platform, ...extra] = process.argv.slice(2);
const allowedCommands = new Set(['sync', 'open', 'copy', 'update']);
const allowedPlatforms = new Set(['android', 'ios']);
if (!allowedCommands.has(command) || !allowedPlatforms.has(platform) || extra.length) {
  console.error('Usage: node scripts/cap_public.mjs <sync|open|copy|update> <android|ios>');
  process.exit(2);
}

const root = process.cwd();
const crm = path.join(root, 'capacitor.config.ts');
const pub = path.join(root, 'capacitor.public.config.ts');
const backup = path.join(root, 'capacitor.config.ts.crm-backup');

for (const f of [crm, pub]) {
  if (!fs.existsSync(f)) { console.error('Missing ' + path.basename(f)); process.exit(2); }
}
if (fs.existsSync(backup)) {
  console.error('Refusing to run: ' + path.basename(backup) + ' exists from an interrupted run. Restore it over capacitor.config.ts, then delete it.');
  process.exit(2);
}

let restored = false;
const restore = () => {
  if (restored) return;
  restored = true;
  if (fs.existsSync(backup)) fs.renameSync(backup, crm);
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { restore(); process.exit(130); });
process.on('exit', restore);

fs.copyFileSync(crm, backup);
fs.copyFileSync(pub, crm);
const bin = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'cap.cmd' : 'cap');
const result = spawnSync(fs.existsSync(bin) ? bin : 'npx', fs.existsSync(bin) ? [command, platform] : ['cap', command, platform], { stdio: 'inherit', env: process.env });
restore();
process.exit(result.status ?? 1);
