// Interchangeable stores for the admin config and uploaded files:
//  - Postgres when DATABASE_URL is set (Heroku Postgres add-on sets it). Use this
//    on Heroku: the dyno disk is wiped on every deploy and daily restart.
//  - MongoDB (config doc + GridFS files) when MONGODB_URI is set.
//  - Local folder (DATA_DIR, default ./data) otherwise.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const MIME = {
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.fbx': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.bin': 'application/octet-stream',
};
export const mimeOf = (name) => MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';

export function safeName(original) {
  const ext = path.extname(original).toLowerCase().replace(/[^.a-z0-9]/g, '');
  const base = path.basename(original, path.extname(original)).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'file';
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}-${base}${ext}`;
}

export async function createStorage() {
  if (process.env.DATABASE_URL) return pgStorage();
  if (process.env.MONGODB_URI) return mongoStorage();
  return diskStorage();
}

function diskStorage() {
  const dir = path.resolve(process.env.DATA_DIR || 'data');
  const up = path.join(dir, 'uploads');
  const cfgFile = path.join(dir, 'config.json');
  fs.mkdirSync(up, { recursive: true });
  return {
    kind: 'disk',
    async getConfig() {
      try {
        return JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
      } catch {
        return null;
      }
    },
    async setConfig(cfg) {
      fs.writeFileSync(cfgFile + '.tmp', JSON.stringify(cfg, null, 2));
      fs.renameSync(cfgFile + '.tmp', cfgFile);
    },
    async saveFile(name, buffer) {
      fs.writeFileSync(path.join(up, name), buffer);
    },
    async openFile(name) {
      const p = path.join(up, path.basename(name));
      if (!fs.existsSync(p)) return null;
      return { stream: fs.createReadStream(p), size: fs.statSync(p).size };
    },
    async deleteFile(name) {
      fs.rmSync(path.join(up, path.basename(name)), { force: true });
    },
    async listFiles() {
      return fs.readdirSync(up).map((n) => ({ name: n, size: fs.statSync(path.join(up, n)).size }));
    },
  };
}

async function mongoStorage() {
  const { MongoClient, GridFSBucket } = await import('mongodb');
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'blackout_city');
  const configs = db.collection('config');
  const bucket = new GridFSBucket(db, { bucketName: 'uploads' });
  const find = async (name) => (await bucket.find({ filename: name }).limit(1).toArray())[0];
  return {
    kind: 'mongo',
    async getConfig() {
      const d = await configs.findOne({ _id: 'main' });
      return d ? d.data : null;
    },
    async setConfig(cfg) {
      await configs.updateOne({ _id: 'main' }, { $set: { data: cfg, updatedAt: new Date() } }, { upsert: true });
    },
    async saveFile(name, buffer) {
      await new Promise((res, rej) => {
        Readable.from(buffer).pipe(bucket.openUploadStream(name)).on('finish', res).on('error', rej);
      });
    },
    async openFile(name) {
      const f = await find(name);
      if (!f) return null;
      return { stream: bucket.openDownloadStream(f._id), size: f.length };
    },
    async deleteFile(name) {
      const f = await find(name);
      if (f) await bucket.delete(f._id);
    },
    async listFiles() {
      return (await bucket.find({}).toArray()).map((f) => ({ name: f.filename, size: f.length }));
    },
  };
}

async function pgStorage() {
  const { default: pg } = await import('pg');
  const url = process.env.DATABASE_URL;
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  // Heroku Postgres needs SSL but uses certificates Node does not know
  const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS bc_config (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz DEFAULT now());
    CREATE TABLE IF NOT EXISTS bc_files (name text PRIMARY KEY, size integer NOT NULL, data bytea NOT NULL, created_at timestamptz DEFAULT now());
  `);
  return {
    kind: 'postgres',
    async getConfig() {
      const r = await pool.query('SELECT data FROM bc_config WHERE id = $1', ['main']);
      return r.rows[0] ? r.rows[0].data : null;
    },
    async setConfig(cfg) {
      await pool.query(
        'INSERT INTO bc_config (id, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()',
        ['main', JSON.stringify(cfg)],
      );
    },
    async saveFile(name, buffer) {
      await pool.query('INSERT INTO bc_files (name, size, data) VALUES ($1, $2, $3) ON CONFLICT (name) DO UPDATE SET size = EXCLUDED.size, data = EXCLUDED.data', [name, buffer.length, buffer]);
    },
    async openFile(name) {
      const r = await pool.query('SELECT data FROM bc_files WHERE name = $1', [path.basename(name)]);
      if (!r.rows[0]) return null;
      const buf = r.rows[0].data;
      return { stream: Readable.from([buf]), size: buf.length };
    },
    async deleteFile(name) {
      await pool.query('DELETE FROM bc_files WHERE name = $1', [path.basename(name)]);
    },
    async listFiles() {
      return (await pool.query('SELECT name, size FROM bc_files ORDER BY created_at')).rows;
    },
  };
}
