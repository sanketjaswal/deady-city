// Copy your local admin setup (settings + the uploaded files they use) into
// seed/, which is committed to git and shipped with every deploy.
//
//   npm run seed        then commit + push
//
// It reads the same storage your local server uses (.env: DATABASE_URL →
// Postgres, MONGODB_URI → MongoDB, else the data/ folder), so whatever you saved
// in the local admin is what gets shipped.
//
// On start the server loads seed/ into its storage whenever seed/config.json
// has changed since the last deploy, and serves seed files as uploads.
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
// same .env loading as the server (real environment variables win)
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const { createStorage } = await import('../server/storage.js');

const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
const seedDir = path.join(root, 'seed');
const seedUp = path.join(seedDir, 'uploads');

const storage = await createStorage();
const config = await storage.getConfig();
if (!config) {
  console.log(`No settings saved in the local storage (${storage.kind}). Save something in the local admin first.`);
  process.exit(1);
}
delete config._seed;
console.log(`Reading the local admin setup from: ${storage.kind}`);

const names = new Set();
(function walk(o) {
  if (typeof o === 'string') {
    if (o.startsWith('/uploads/')) names.add(o.slice('/uploads/'.length));
  } else if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k]);
})(config);

fs.mkdirSync(seedUp, { recursive: true });
let bytes = 0;
const missing = [];
for (const n of names) {
  const dest = path.join(seedUp, n);
  const tmp = dest + '.part';
  let ok = false;
  try {
    const f = await storage.openFile(n);
    if (f) {
      await pipeline(f.stream, fs.createWriteStream(tmp));
      fs.renameSync(tmp, dest);
      ok = true;
    }
  } catch (e) {
    fs.rmSync(tmp, { force: true });
  }
  if (!ok && fs.existsSync(path.join(dataDir, 'uploads', n))) {
    fs.copyFileSync(path.join(dataDir, 'uploads', n), dest);
    ok = true;
  }
  if (!ok && fs.existsSync(dest)) ok = true; // already in seed/ from an earlier run
  if (!ok) {
    missing.push(n);
    continue;
  }
  bytes += fs.statSync(dest).size;
}
// drop seed files the settings no longer use
let removed = 0;
for (const n of fs.readdirSync(seedUp)) {
  if (!names.has(n)) {
    fs.rmSync(path.join(seedUp, n));
    removed++;
  }
}
fs.writeFileSync(path.join(seedDir, 'config.json'), JSON.stringify(config, null, 2) + '\n');

console.log(`seed/ updated: settings + ${names.size - missing.length} files (${(bytes / 1048576).toFixed(1)} MB)${removed ? `, ${removed} unused removed` : ''}.`);
if (missing.length) console.log(`Missing (not copied): ${missing.join(', ')}`);
const big = [...names].filter((n) => fs.existsSync(path.join(seedUp, n)) && fs.statSync(path.join(seedUp, n)).size > 50 * 1048576);
if (big.length) console.log(`Warning: over 50 MB (GitHub warns, 100 MB is the hard limit): ${big.join(', ')}`);
console.log('Now commit and push: the live game picks it up on the next deploy.');
process.exit(0);
