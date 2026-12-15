import { createPmsApp } from '../../pms/lib/app.mjs';

const app = createPmsApp();

async function readRaw(req) {
  if (typeof req.body === 'string') return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 200_000) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req, res) {
  const rawBody = await readRaw(req);
  if (rawBody == null) {
    res.statusCode = 413;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Request is too large.' }));
    return;
  }
  const result = await app.handle({
    method: req.method,
    path: req.url || '/api/pms',
    headers: req.headers,
    rawBody,
    ip: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '',
  });
  res.statusCode = result.status;
  for (const [key, value] of Object.entries(result.headers || {})) {
    if (value != null) res.setHeader(key, value);
  }
  res.end(result.body || '');
}

export const config = { api: { bodyParser: false } };
