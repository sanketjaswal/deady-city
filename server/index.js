import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import multer from 'multer';
import { createStorage, safeName, mimeOf } from './storage.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load .env from the project folder if there is one (real environment variables win).
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const PORT = Number(process.env.PORT) || 4000;
const PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const SECRET = process.env.ADMIN_SECRET || PASSWORD + ':blackout';
if (!process.env.ADMIN_PASSWORD) console.warn('[admin] ADMIN_PASSWORD not set: the admin password is "admin". Set it before hosting.');

const storage = await createStorage();

// seed/ = the admin setup committed to git (npm run seed). When seed/config.json
// changed since it was last applied, it replaces the stored settings, so a
// deploy always brings the committed setup. Edits made later in the live admin
// stay until the next seed change. Seed files are served as uploads.
const seedDir = path.join(root, 'seed');
try {
  const raw = fs.readFileSync(path.join(seedDir, 'config.json'));
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12);
  const current = await storage.getConfig();
  if (!current || current._seed !== hash) {
    await storage.setConfig({ ...JSON.parse(raw), _seed: hash });
    console.log(`[seed] applied seed/config.json (${hash})`);
  }
} catch (e) {
  if (e.code !== 'ENOENT') console.warn('[seed] could not apply seed/config.json:', e.message);
}
function seedFile(name) {
  const p = path.join(seedDir, 'uploads', path.basename(name));
  if (!fs.existsSync(p)) return null;
  return { stream: fs.createReadStream(p), size: fs.statSync(p).size };
}
const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use(express.json({ limit: '3mb' }));

// CORS so the game can be embedded in another platform (CORS_ORIGINS=comma list, empty = any).
const origins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use((req, res, next) => {
  const o = req.headers.origin;
  if (o && (!origins.length || origins.includes(o))) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// --- tiny signed-token auth (one admin password) ---
const sign = (exp) => crypto.createHmac('sha256', SECRET).update(String(exp)).digest('hex');
const makeToken = () => {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 7;
  return `${exp}.${sign(exp)}`;
};
function auth(req, res, next) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '');
  const [exp, sig] = t.split('.');
  const ok = exp && sig && Number(exp) > Date.now() && sig.length === 64 &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(exp)));
  if (!ok) return res.status(401).json({ error: 'Please log in again' });
  next();
}

app.get('/api/health', (_q, res) => res.json({ ok: true, store: storage.kind }));

app.post('/api/login', (req, res) => {
  const p = String(req.body?.password || '');
  const a = crypto.createHash('sha256').update(p).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  if (!crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Wrong password' });
  res.json({ token: makeToken() });
});

app.get('/api/config', async (_q, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.json((await storage.getConfig()) || {});
});

app.put('/api/config', auth, async (req, res) => {
  if (!req.body || typeof req.body !== 'object') return res.status(400).json({ error: 'Bad config' });
  await storage.setConfig(req.body);
  res.json({ ok: true });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
const ALLOWED = /\.(glb|gltf|fbx|png|jpe?g|webp|mp3|ogg|wav|m4a)$/i;

app.post('/api/upload', auth, upload.single('file'), async (req, res) => {
  const f = req.file;
  if (!f) return res.status(400).json({ error: 'No file' });
  if (!ALLOWED.test(f.originalname)) return res.status(400).json({ error: 'File type not allowed' });
  const name = safeName(f.originalname);
  await storage.saveFile(name, f.buffer);
  res.json({ url: `/uploads/${name}`, name, original: f.originalname, size: f.size });
});

app.get('/api/files', auth, async (_q, res) => res.json(await storage.listFiles()));
app.delete('/api/files/:name', auth, async (req, res) => {
  await storage.deleteFile(req.params.name);
  res.json({ ok: true });
});

app.get('/uploads/:name', async (req, res) => {
  const f = (await storage.openFile(req.params.name)) || seedFile(req.params.name);
  if (!f) return res.sendStatus(404);
  res.setHeader('Content-Type', mimeOf(req.params.name));
  res.setHeader('Content-Length', f.size);
  // Names are unique per upload, so files can be cached for good.
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Access-Control-Allow-Origin', '*');
  f.stream.on('error', () => res.end()).pipe(res);
});

app.use('/api', (_q, res) => res.status(404).json({ error: 'Not found' }));

// Built game + admin (npm run build → dist/).
const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) {
  // The game page with absolute link-preview URLs (WhatsApp & co. need them).
  // PUBLIC_URL wins; otherwise the address the visitor used (Heroku sends x-forwarded-*).
  const page = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const sendPage = (req, res) => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const origin = (process.env.PUBLIC_URL || `${proto}://${host}`).replace(/\/$/, '');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(page.replaceAll('__ORIGIN__', origin));
  };
  app.get(['/', '/index.html'], sendPage);
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist, { maxAge: 0 }));
  app.get('/admin', (_q, res) => res.sendFile(path.join(dist, 'admin.html')));
}

app.listen(PORT, () => console.log(`[blackout-city] http://localhost:${PORT}  (store: ${storage.kind})`));
