import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import pg from 'pg';
import { databaseUrl } from './config.mjs';
import { httpError } from './errors.mjs';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS pms_records (
    collection text NOT NULL,
    id text NOT NULL,
    data jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (collection, id)
  )`,
  `CREATE INDEX IF NOT EXISTS pms_records_collection_idx ON pms_records (collection)`,
];

function clone(value) {
  return structuredClone(value);
}

function sortRecords(records) {
  return records.sort((left, right) => String(right.updatedAt || right.createdAt || '').localeCompare(String(left.updatedAt || left.createdAt || '')));
}

export function createMemoryStore(initial = []) {
  const buckets = new Map();
  const bucket = name => {
    if (!buckets.has(name)) buckets.set(name, new Map());
    return buckets.get(name);
  };
  for (const record of initial) bucket(record.collection).set(record.data.id, clone(record.data));
  return {
    mode: 'memory',
    async ping() {
      return true;
    },
    async list(collection, limit = 200) {
      return sortRecords([...bucket(collection).values()]).slice(0, limit).map(clone);
    },
    async get(collection, id) {
      const row = bucket(collection).get(id);
      return row ? clone(row) : null;
    },
    async upsert(collection, data) {
      if (!data?.id) throw httpError(500, 'Record id is required.');
      bucket(collection).set(data.id, clone(data));
      return clone(data);
    },
    async remove(collection, id) {
      return bucket(collection).delete(id);
    },
  };
}

export function createFileStore(file) {
  let chain = Promise.resolve();
  const exclusive = work => {
    const run = chain.then(work, work);
    chain = run.then(() => {}, () => {});
    return run;
  };
  const read = async () => {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      return parsed.collections && typeof parsed.collections === 'object' ? parsed : { collections: {} };
    } catch (error) {
      if (error.code === 'ENOENT') return { collections: {} };
      throw error;
    }
  };
  const write = async document => {
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    await writeFile(temporary, JSON.stringify(document));
    await rename(temporary, file);
  };
  return {
    mode: 'file',
    file,
    async ping() {
      await exclusive(read);
      return true;
    },
    async list(collection, limit = 200) {
      const document = await exclusive(read);
      const rows = Object.values(document.collections[collection] || {});
      return sortRecords(rows).slice(0, limit).map(clone);
    },
    async get(collection, id) {
      const document = await exclusive(read);
      const row = document.collections[collection]?.[id];
      return row ? clone(row) : null;
    },
    async upsert(collection, data) {
      if (!data?.id) throw httpError(500, 'Record id is required.');
      return exclusive(async () => {
        const document = await read();
        document.collections[collection] ||= {};
        document.collections[collection][data.id] = clone(data);
        await write(document);
        return clone(data);
      });
    },
    async remove(collection, id) {
      return exclusive(async () => {
        const document = await read();
        if (!document.collections[collection]?.[id]) return false;
        delete document.collections[collection][id];
        await write(document);
        return true;
      });
    },
  };
}

export function createUnavailableStore() {
  return {
    mode: 'unconfigured',
    async ping() {
      return false;
    },
    async list() {
      return [];
    },
    async get() {
      return null;
    },
    async upsert() {
      throw httpError(503, 'Database is not configured. Set DATABASE_URL.');
    },
    async remove() {
      throw httpError(503, 'Database is not configured. Set DATABASE_URL.');
    },
  };
}

function asRecord(data) {
  if (typeof data === 'string') return JSON.parse(data);
  return data;
}

function sslFor(connectionString) {
  if (/sslmode=disable/.test(connectionString)) return undefined;
  if (/@(localhost|127\.0\.0\.1)(:|\/)/.test(connectionString)) return undefined;
  if (/sslmode=no-verify/.test(connectionString)) return { rejectUnauthorized: false };
  return { rejectUnauthorized: true };
}

export function createPostgresStore(connectionString, options = {}) {
  const pool = options.pool || new pg.Pool({
    connectionString,
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    ssl: sslFor(connectionString),
  });
  let ready;
  const ensure = () => {
    ready ||= (async () => {
      for (const statement of SCHEMA) await pool.query(statement);
    })();
    return ready;
  };
  return {
    mode: 'postgres',
    async ping() {
      await ensure();
      await pool.query('SELECT 1');
      return true;
    },
    async list(collection, limit = 200) {
      await ensure();
      const result = await pool.query(
        'SELECT data FROM pms_records WHERE collection = $1 ORDER BY updated_at DESC LIMIT $2',
        [collection, limit],
      );
      return result.rows.map(row => asRecord(row.data));
    },
    async get(collection, id) {
      await ensure();
      const result = await pool.query(
        'SELECT data FROM pms_records WHERE collection = $1 AND id = $2',
        [collection, id],
      );
      return result.rows[0] ? asRecord(result.rows[0].data) : null;
    },
    async upsert(collection, data) {
      if (!data?.id) throw httpError(500, 'Record id is required.');
      await ensure();
      await pool.query(
        `INSERT INTO pms_records (collection, id, data)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (collection, id)
         DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [collection, data.id, JSON.stringify(data)],
      );
      return clone(data);
    },
    async remove(collection, id) {
      await ensure();
      const result = await pool.query('DELETE FROM pms_records WHERE collection = $1 AND id = $2', [collection, id]);
      return result.rowCount > 0;
    },
  };
}

export async function openStore({ env = process.env } = {}) {
  const url = databaseUrl(env);
  if (url) return createPostgresStore(url);
  if (env.PMS_STORE === 'memory') return createMemoryStore();
  if (env.VERCEL === '1') return createUnavailableStore();
  return createFileStore(env.PMS_DATA_FILE || '.data/pms.json');
}
