import dotenv from 'dotenv';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { createPmsApp } from '../pms/lib/app.mjs';
import { databaseUrl } from '../pms/lib/config.mjs';
import { previewCandidates } from '../pms/lib/preview-paths.mjs';
import { seedIfEmpty } from '../pms/lib/seed.mjs';
import { openStore } from '../pms/lib/store.mjs';

dotenv.config();
process.env.PMS_SESSION_SECRET ||= 'local-dev-session-secret';
process.env.PMS_ALLOW_DEV_LOGIN ||= '1';
process.env.PMS_DEV_LOGIN_SECRET ||= 'local-demo';
process.env.PMS_STAFF_EMAILS ||= 'sheila@example.com';
process.env.QWEN_BASE_URL ||= 'http://127.0.0.1:1234/v1';
process.env.QWEN_MODEL ||= 'qwen';

const port = Number(process.env.PORT || process.env.PMS_PORT || 4181);
const host = '127.0.0.1';
const root = resolve('dist');
const source = resolve('.');
const store = await openStore();
const app = createPmsApp({ store });
if (process.env.PMS_SEED !== '0' && process.env.VERCEL_ENV !== 'production' && !(databaseUrl() && process.env.PMS_SEED_REMOTE !== '1')) {
  const seeded = await seedIfEmpty(store);
  if (seeded) console.log('Loaded sample property-office data. Named people in that sample are fictional.');
} else if (databaseUrl() && process.env.PMS_SEED_REMOTE !== '1') {
  console.log('DATABASE_URL is set, so demo data was not inserted. Set PMS_SEED_REMOTE=1 to seed an empty database.');
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 200_000) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function fileCandidates(urlPath) {
  return previewCandidates(urlPath, root, source);
}

async function resolveFile(urlPath) {
  for (const candidate of fileCandidates(urlPath)) {
    try {
      let target = candidate;
      if ((await stat(target)).isDirectory()) target = join(target, 'index.html');
      await stat(target);
      return target;
    } catch {
      // Try the built file first, then the public source copy.
    }
  }
  return null;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${host}`);
    if (url.pathname.startsWith('/api/pms')) {
      const rawBody = await readBody(req);
      if (rawBody == null) {
        res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'Request is too large.' }));
        return;
      }
      const result = await app.handle({
        method: req.method,
        path: `${url.pathname}${url.search}`,
        headers: req.headers,
        rawBody,
        ip: req.socket.remoteAddress || '',
      });
      res.writeHead(result.status, result.headers || {});
      res.end(result.body || '');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end('Method not allowed');
      return;
    }
    const target = await resolveFile(url.pathname);
    if (!target) {
      res.writeHead(404).end('Not found');
      return;
    }
    const body = await readFile(target);
    res.writeHead(200, { 'content-type': types[extname(target).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    console.error(error);
    res.writeHead(500).end('Property office preview error');
  }
});

server.listen(port, host, () => {
  console.log(`Property office: http://${host}:${port}/manage/`);
  console.log(`Vacancy board: http://${host}:${port}/vacancies/`);
  if (process.env.PMS_ALLOW_DEV_LOGIN === '1') console.log('Local staff sign-in is enabled for the allow list on this loopback server.');
});
