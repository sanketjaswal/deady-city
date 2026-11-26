// Copy your local admin setup (data/config.json + the uploaded files it uses)
// into seed/, which is committed to git and shipped with every deploy.
//
//   npm run seed        then commit + push
//
// On start the server loads seed/ into its storage whenever seed/config.json
// has changed since the last deploy, and serves seed files as uploads.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
const seedDir = path.join(root, 'seed');
const seedUp = path.join(seedDir, 'uploads');

const cfgFile = path.join(dataDir, 'config.json');
if (!fs.existsSync(cfgFile)) {
  console.log(`No local settings at ${cfgFile}. Save something in the local admin first.`);
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
delete config._seed;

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
  const src = path.join(dataDir, 'uploads', n);
  if (!fs.existsSync(src)) {
    missing.push(n);
    continue;
  }
  fs.copyFileSync(src, path.join(seedUp, n));
  bytes += fs.statSync(src).size;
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
if (missing.length) console.log(`Missing locally (not copied): ${missing.join(', ')}`);
const big = [...names].filter((n) => fs.existsSync(path.join(seedUp, n)) && fs.statSync(path.join(seedUp, n)).size > 50 * 1048576);
if (big.length) console.log(`Warning: over 50 MB (GitHub warns, 100 MB is the hard limit): ${big.join(', ')}`);
console.log('Now commit and push: the live game picks it up on the next deploy.');
