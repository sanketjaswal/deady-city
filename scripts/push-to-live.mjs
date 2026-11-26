// Copy the settings + uploaded files you made in the LOCAL admin (data/ folder)
// to the LIVE game, through the live admin API.
//
//   node scripts/push-to-live.mjs https://your-app.herokuapp.com
//
// It asks for the live admin password (ADMIN_PASSWORD on Heroku), uploads every
// file your settings use (skipping ones already uploaded by an earlier run), and
// then saves your settings on the live game. Your live settings are replaced by
// the local ones.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
const live = (process.argv[2] || '').replace(/\/+$/, '');

if (!/^https?:\/\//.test(live)) {
  console.log('Usage: node scripts/push-to-live.mjs https://your-app.herokuapp.com');
  process.exit(1);
}

const cfgFile = path.join(dataDir, 'config.json');
if (!fs.existsSync(cfgFile)) {
  console.log(`No local settings found (${cfgFile}). Save something in the local admin first.`);
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : '*'.repeat(s.length ? 1 : 0));
    rl.question(question, (a) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(a);
    });
  });
}

async function json(res) {
  const t = await res.text();
  try {
    return JSON.parse(t);
  } catch {
    return { error: t.slice(0, 200) };
  }
}

const mb = (n) => (n / 1048576).toFixed(1) + ' MB';

// 1) every /uploads/... file the settings point at
const urls = new Set();
(function walk(o) {
  if (typeof o === 'string') {
    if (o.startsWith('/uploads/')) urls.add(o);
  } else if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k]);
})(config);
const files = [...urls].map((u) => ({ url: u, name: u.slice('/uploads/'.length), local: path.join(dataDir, 'uploads', u.slice('/uploads/'.length)) }));
const missing = files.filter((f) => !fs.existsSync(f.local));
const total = files.filter((f) => fs.existsSync(f.local)).reduce((a, f) => a + fs.statSync(f.local).size, 0);

console.log(`\nLive game: ${live}`);
console.log(`Local settings use ${files.length} files (${mb(total)}).`);
if (missing.length) console.log(`Not found locally (skipped): ${missing.map((f) => f.name).join(', ')}`);

// 2) check the live server + log in
const health = await fetch(`${live}/api/health`).then(json).catch((e) => ({ error: e.message }));
if (!health.ok) {
  console.log(`\nThe live game did not answer at ${live}/api/health: ${health.error || 'unknown error'}`);
  process.exit(1);
}
console.log(`Live storage: ${health.store}`);
if (health.store === 'disk') {
  console.log('\nWARNING: the live game stores uploads on its disk, which Heroku wipes on every restart.');
  console.log('Set MONGODB_URI in Heroku → Settings → Config Vars first, then run this again.');
  if ((await ask('Continue anyway? (y/N) ')).trim().toLowerCase() !== 'y') process.exit(1);
}

const password = process.env.LIVE_ADMIN_PASSWORD || (await ask('Live admin password: ', true));
const login = await fetch(`${live}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
const lj = await json(login);
if (!login.ok || !lj.token) {
  console.log(`Login failed: ${lj.error || login.status}`);
  process.exit(1);
}
const auth = { Authorization: `Bearer ${lj.token}` };

// 3) upload (reusing files a previous run already uploaded)
const liveFiles = await fetch(`${live}/api/files`, { headers: auth }).then(json);
const liveNames = Array.isArray(liveFiles) ? liveFiles.map((f) => f.name) : [];
const map = {};
let n = 0, failed = 0;
for (const f of files) {
  n++;
  if (!fs.existsSync(f.local)) continue;
  const size = fs.statSync(f.local).size;
  const already = liveNames.find((x) => x === f.name || x.endsWith(`-${f.name}`));
  if (already) {
    map[f.url] = `/uploads/${already}`;
    console.log(`[${n}/${files.length}] already live   ${f.name}`);
    continue;
  }
  process.stdout.write(`[${n}/${files.length}] uploading ${mb(size).padStart(8)}  ${f.name} … `);
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(f.local)]), f.name);
  const t0 = Date.now();
  try {
    const r = await fetch(`${live}/api/upload`, { method: 'POST', headers: auth, body: fd });
    const j = await json(r);
    if (!r.ok || !j.url) throw new Error(j.error || `HTTP ${r.status}`);
    map[f.url] = j.url;
    console.log(`done (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`FAILED: ${e.message}`);
  }
}
if (failed) {
  console.log(`\n${failed} file(s) failed. Settings were NOT changed on the live game.`);
  console.log('Heroku stops uploads that take longer than 30 seconds: try again on a faster connection. Files that worked are reused next time.');
  process.exit(1);
}

// 4) save the settings with the live file addresses
const liveConfig = JSON.parse(JSON.stringify(config), (k, v) => (typeof v === 'string' && map[v] ? map[v] : v));
const put = await fetch(`${live}/api/config`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(liveConfig) });
const pj = await json(put);
if (!put.ok) {
  console.log(`Saving settings failed: ${pj.error || put.status}`);
  process.exit(1);
}
console.log(`\nDone. Your local settings and ${Object.keys(map).length} files are now on the live game.`);
console.log(`Open ${live}/ (reload the page) to see them.`);
