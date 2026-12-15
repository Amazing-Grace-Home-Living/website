import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { createPmsApp } from '../pms/lib/app.mjs';
import { previewCandidates } from '../pms/lib/preview-paths.mjs';
import { demoRecords } from '../pms/lib/seed.mjs';
import { createFileStore, createMemoryStore, createPostgresStore } from '../pms/lib/store.mjs';

const mkdtempAsync = promisify(mkdtemp);

function jsonResponse(body, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => headers[name.toLowerCase()] || null },
    json: async () => body,
    arrayBuffer: async () => Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

function boot(env = {}, extra = {}) {
  const store = extra.store || createMemoryStore(demoRecords());
  const application = createPmsApp({
    store,
    env: {
      PMS_SESSION_SECRET: 'test-secret',
      PMS_STAFF_EMAILS: 'sheila@example.com',
      PMS_ALLOW_DEV_LOGIN: '1',
      PMS_DEV_LOGIN_SECRET: 'local-demo',
      ...env,
    },
    fetch: extra.fetch || (async () => { throw new Error('unexpected network'); }),
    now: extra.now || (() => new Date('2026-12-15T15:00:00.000Z')),
    lookup: extra.lookup,
  });
  return { application, store };
}

async function call(application, method, path, { cookie = '', body = null, headers = {}, rawBody = '', ip = '203.0.113.8' } = {}) {
  const response = await application.handle({
    method,
    path,
    ip,
    rawBody,
    body,
    headers: {
      host: '127.0.0.1:4181',
      ...(body != null ? { 'content-type': 'application/json', 'x-pms-request': '1' } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
  });
  const type = response.headers['content-type'] || '';
  const data = type.includes('json') && response.body ? JSON.parse(response.body) : response.body;
  return { ...response, data };
}

async function signIn(application, email = 'sheila@example.com') {
  const response = await call(application, 'POST', '/api/pms/auth/dev', { body: { email, secret: 'local-demo' } });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response.headers['set-cookie'].split(';')[0];
}

test('local sign-in is limited to the allow list and is off in production', async () => {
  const { application } = boot();
  const stranger = await call(application, 'POST', '/api/pms/auth/dev', { body: { email: 'stranger@example.com', secret: 'local-demo' } });
  assert.equal(stranger.status, 403);
  const wrong = await call(application, 'POST', '/api/pms/auth/dev', { body: { email: 'sheila@example.com', secret: 'nope' } });
  assert.equal(wrong.status, 401);
  const disabled = boot({ PMS_ALLOW_DEV_LOGIN: '' });
  assert.equal((await call(disabled.application, 'POST', '/api/pms/auth/dev', { body: { email: 'sheila@example.com', secret: 'local-demo' } })).status, 404);
  const production = boot({ VERCEL_ENV: 'production', PMS_ALLOW_DEV_LOGIN: '1' });
  assert.equal((await call(production.application, 'POST', '/api/pms/auth/dev', { body: { email: 'sheila@example.com', secret: 'local-demo' } })).status, 404);
});

test('staff routes reject anonymous requests and missing request headers', async () => {
  const { application } = boot();
  assert.equal((await call(application, 'GET', '/api/pms/dashboard')).status, 401);
  const cookie = await signIn(application);
  const missing = await call(application, 'POST', '/api/pms/properties', {
    cookie,
    body: { name: 'A', address: '1', city: 'Tampa' },
    headers: { 'x-pms-request': '' },
  });
  assert.equal(missing.status, 403);
});

test('dashboard shows published vacancies, overdue rent, and hides private notes from the public board', async () => {
  const { application, store } = boot();
  const cookie = await signIn(application);
  const dashboard = await call(application, 'GET', '/api/pms/dashboard', { cookie });
  assert.equal(dashboard.data.vacancies.length, 2);
  assert.equal(dashboard.data.overdue.length, 1);
  assert.equal(dashboard.data.openMaintenance.length, 1);
  assert.equal(dashboard.data.demo, true);
  const property = await store.get('properties', 'prop_tampa');
  property.notes = 'PRIVATE-CANARY';
  await store.upsert('properties', property);
  const board = await call(application, 'GET', '/api/pms/public/vacancies');
  assert.equal(JSON.stringify(board.data).includes('PRIVATE-CANARY'), false);
  assert.equal(JSON.stringify(board.data).includes('Demo Resident'), false);
  assert.equal(board.data.listings.map(listing => listing.title).sort().join('|').includes('Tampa'), true);
  assert.equal(board.data.listings.some(listing => listing.title.includes('1142')), false);
});

test('vacancy inquiry feeds the inbox and ignores honeypots', async () => {
  const { application, store } = boot();
  const before = (await store.list('threads')).length;
  const dropped = await call(application, 'POST', '/api/pms/public/inquiries', {
    body: { name: 'Pat', email: 'pat@example.com', message: 'Hello there', consent: true, company: 'spam.example', listingId: 'list_tampa' },
  });
  assert.equal(dropped.status, 200);
  assert.equal((await store.list('threads')).length, before);
  const missing = await call(application, 'POST', '/api/pms/public/inquiries', {
    ip: '203.0.113.9',
    body: { name: 'Pat', email: 'pat@example.com', message: 'Hello there', consent: false, listingId: 'list_tampa' },
  });
  assert.equal(missing.status, 400);
  const saved = await call(application, 'POST', '/api/pms/public/inquiries', {
    ip: '203.0.113.10',
    body: { name: 'Pat Example', email: 'pat@example.com', message: 'Asking about the Tampa room', consent: true, listingId: 'list_tampa' },
  });
  assert.equal(saved.status, 200);
  const threads = await store.list('threads');
  assert.equal(threads.some(thread => thread.counterpartEmail === 'pat@example.com' && thread.channel === 'site' && thread.demo !== true), true);
});

test('rent can be recorded and maintenance urgency is not applied by Qwen', async () => {
  const { application, store } = boot({ QWEN_BASE_URL: 'http://qwen.test/v1' }, {
    fetch: async () => jsonResponse({ choices: [{ message: { content: '{"urgency":"urgent","note":"Check soon."}' } }] }),
  });
  const cookie = await signIn(application);
  const before = await store.get('maintenance', 'mnt_demo');
  const triage = await call(application, 'POST', '/api/pms/maintenance/mnt_demo/ai-triage', { cookie, body: {} });
  assert.equal(triage.status, 200);
  assert.equal(triage.data.urgency, 'urgent');
  assert.equal((await store.get('maintenance', 'mnt_demo')).urgency, before.urgency);
  const recorded = await call(application, 'POST', '/api/pms/payments/pay_demo_dec/record', { cookie, body: { method: 'zelle' } });
  assert.equal(recorded.status, 200);
  assert.equal(recorded.data.payment.displayStatus, 'paid');
  const dashboard = await call(application, 'GET', '/api/pms/dashboard', { cookie });
  assert.equal(dashboard.data.overdue.length, 0);
  const bad = await call(application, 'POST', '/api/pms/payments/pay_demo_nov/record', { cookie, body: { method: 'wire' } });
  assert.equal(bad.status, 400);
});

test('Qwen drafts stay unpublished when the model is up or down', async () => {
  const down = boot();
  const cookie = await signIn(down.application);
  const before = await down.store.get('listings', 'list_tampa');
  const failed = await call(down.application, 'POST', '/api/pms/listings/list_tampa/ai-draft', { cookie, body: {} });
  assert.equal(failed.status, 503);
  assert.match(failed.data.error, /Qwen is unreachable/);
  assert.equal((await down.store.get('listings', 'list_tampa')).description, before.description);
  const up = boot({ QWEN_BASE_URL: 'http://qwen.test/v1' }, {
    fetch: async () => jsonResponse({ choices: [{ message: { content: 'Draft description for staff review.' } }] }),
  });
  const staff = await signIn(up.application);
  const drafted = await call(up.application, 'POST', '/api/pms/listings/list_tampa/ai-draft', { cookie: staff, body: {} });
  assert.equal(drafted.status, 200);
  assert.match(drafted.data.draft, /Draft description/);
  assert.equal((await up.store.get('listings', 'list_tampa')).description, before.description);
  const suggestions = await up.store.list('suggestions');
  assert.equal(suggestions.some(item => item.kind === 'listing-description' && item.status === 'draft'), true);
});

test('reply drafts do not send, and Send is the only delivery step', async () => {
  const calls = [];
  const { application, store } = boot({
    META_PAGE_ACCESS_TOKEN: 'page-token',
    META_APP_SECRET: 'meta_test_secret',
    META_VERIFY_TOKEN: 'verify-token',
  }, {
    fetch: async (url, options = {}) => {
      calls.push({ url: String(url), body: options.body || '' });
      if (String(url).includes('chat/completions')) return jsonResponse({ choices: [{ message: { content: 'Thanks for asking. A person still needs to send this.' } }] });
      if (String(url).includes('graph.facebook.com')) return jsonResponse({ message_id: 'mid-out' });
      throw new Error(`unexpected ${url}`);
    },
  });
  const raw = JSON.stringify({ entry: [{ messaging: [{ sender: { id: 'psid1' }, message: { mid: 'm-in', text: 'Is the Tampa room available?' } }] }] });
  const signature = `sha256=${createHmac('sha256', 'meta_test_secret').update(raw).digest('hex')}`;
  const hooked = await call(application, 'POST', '/api/pms/webhooks/messenger', {
    rawBody: raw,
    body: JSON.parse(raw),
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature, 'x-pms-request': '' },
  });
  assert.equal(hooked.status, 200);
  const badSignature = await call(application, 'POST', '/api/pms/webhooks/messenger', {
    rawBody: raw,
    body: JSON.parse(raw),
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=nope', 'x-pms-request': '' },
  });
  assert.equal(badSignature.status, 401);
  const verify = await call(application, 'GET', '/api/pms/webhooks/messenger?hub.mode=subscribe&hub.verify_token=verify-token&hub.challenge=challenge-1');
  assert.equal(verify.status, 200);
  assert.equal(verify.body, 'challenge-1');
  const cookie = await signIn(application);
  const thread = (await store.list('threads')).find(item => item.externalId === 'psid1');
  const drafted = await call(application, 'POST', `/api/pms/inbox/${thread.id}/ai-reply`, { cookie, body: {} });
  assert.equal(drafted.status, 200);
  assert.equal(calls.some(item => item.url.includes('graph.facebook.com')), false);
  assert.equal((await store.list('messages')).filter(message => message.threadId === thread.id && message.direction === 'out').length, 0);
  const sent = await call(application, 'POST', `/api/pms/inbox/${thread.id}/send`, { cookie, body: { body: 'Yes, the Tampa room is published at the rent on the listing.' } });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.delivered, true);
  assert.equal(calls.filter(item => item.url.includes('graph.facebook.com')).length, 1);
});

test('Marketplace and Zillow packs do not call those networks', async () => {
  let called = false;
  const { application } = boot({}, { fetch: async () => { called = true; throw new Error('network'); } });
  const cookie = await signIn(application);
  const pack = await call(application, 'GET', '/api/pms/listings/list_tampa/marketplace-pack', { cookie });
  assert.equal(called, false);
  assert.equal(pack.data.postingApi, false);
  assert.equal(pack.data.deepLink, 'https://www.facebook.com/marketplace/create/rental');
  assert.match(pack.data.title, /926 E Poinsettia Ave/);
  assert.match(pack.data.priceLabel, /\$850/);
  const zillow = await call(application, 'GET', '/api/pms/feeds/zillow', { cookie });
  assert.match(zillow.body, /926 E Poinsettia Ave/);
  assert.doesNotMatch(zillow.body, /Staff training|1142 · Largo|PRIVATE/);
  const catalog = await call(application, 'GET', '/api/pms/feeds/meta-catalog', { cookie });
  assert.match(catalog.body, /home_listing_id,name,availability/);
  assert.match(catalog.body, /for_rent_by_owner/);
  assert.doesNotMatch(catalog.body, /Staff training/);
  const tracked = await call(application, 'POST', '/api/pms/listings/list_tampa/channels', {
    cookie,
    body: { channel: 'marketplace', status: 'pack_ready', url: 'https://www.facebook.com/marketplace/item/example' },
  });
  assert.equal(tracked.data.listing.channels.marketplace.status, 'pack_ready');
  assert.equal(called, false);
});

test('settings hide tokens and Google sign-in redirects to Google', async () => {
  const { application, store } = boot({ GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret' }, {
    fetch: async url => {
      if (String(url).includes('oauth2.googleapis.com/token')) return jsonResponse({ access_token: 'tok', expires_in: 3600 });
      if (String(url).includes('userinfo')) return jsonResponse({ email: 'sheila@example.com', email_verified: true, name: 'Sheila Garcia' });
      throw new Error(`unexpected ${url}`);
    },
  });
  await store.upsert('secrets', {
    id: 'gmail', refreshToken: 'canary-refresh-token', accessToken: 'canary-access', email: 'office@example.com', expiry: '2099-01-01T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z',
  });
  const cookie = await signIn(application);
  const settings = await call(application, 'GET', '/api/pms/settings', { cookie });
  assert.equal(settings.data.gmail.connected, true);
  assert.equal(settings.data.gmail.email, 'office@example.com');
  assert.equal(settings.data.marketplace.postingApi, false);
  assert.equal(settings.data.zillow.partnerApprovalRequired, true);
  const body = JSON.stringify(settings.data);
  assert.equal(body.includes('canary-refresh-token'), false);
  assert.equal(body.includes('client-secret'), false);
  const start = await call(application, 'GET', '/api/pms/auth/google');
  assert.equal(start.status, 302);
  const location = new URL(start.headers.location);
  assert.equal(location.origin, 'https://accounts.google.com');
  const state = location.searchParams.get('state');
  const callback = await call(application, 'GET', `/api/pms/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`);
  assert.equal(callback.status, 302);
  assert.match(callback.headers['set-cookie'], /pms_session=/);
});

test('Drive refuses private URLs and still stores a link when Drive is not connected', async () => {
  const linked = boot();
  const linkCookie = await signIn(linked.application);
  const saved = await call(linked.application, 'POST', '/api/pms/documents', {
    cookie: linkCookie,
    body: { propertyId: 'prop_tampa', kind: 'lease', name: 'Lease', sourceUrl: 'https://www.amazinggracehl.org/listings/' },
  });
  assert.equal(saved.status, 201);
  assert.equal(saved.data.document.storedIn, 'link');
  let fetched = false;
  const { application, store } = boot({}, {
    lookup: async () => ({ address: '127.0.0.1' }),
    fetch: async () => { fetched = true; throw new Error('should not fetch'); },
  });
  await store.upsert('secrets', {
    id: 'drive', accessToken: 'tok', refreshToken: 'ref', expiry: '2099-01-01T00:00:00.000Z', email: 'office@example.com', updatedAt: '2026-12-15T00:00:00.000Z',
  });
  const cookie = await signIn(application);
  const blocked = await call(application, 'POST', '/api/pms/documents', {
    cookie,
    body: { propertyId: 'prop_tampa', kind: 'photo', name: 'Kitchen', sourceUrl: 'https://evil.example/secret.jpg' },
  });
  assert.equal(blocked.status, 400);
  assert.equal(fetched, false);
  const missing = await call(linked.application, 'POST', '/api/pms/integrations/drive/provision', { cookie: linkCookie, body: {} });
  assert.equal(missing.status, 409);
});

test('file and postgres stores round-trip records without putting values in SQL text', async () => {
  const directory = await mkdtempAsync(join(tmpdir(), 'pms-'));
  const fileStore = createFileStore(join(directory, 'pms.json'));
  await fileStore.upsert('properties', { id: 'prop_test', name: 'Test', updatedAt: '2026-12-15T00:00:00.000Z' });
  assert.equal((await fileStore.get('properties', 'prop_test')).name, 'Test');
  const queries = [];
  const rows = [];
  const pool = {
    async query(text, params = []) {
      queries.push(text);
      if (text.startsWith('CREATE') || text.startsWith('SELECT 1')) return { rows: [] };
      if (text.startsWith('SELECT data FROM pms_records WHERE collection = $1 AND id')) {
        const found = rows.find(row => row.collection === params[0] && row.id === params[1]);
        return { rows: found ? [{ data: JSON.parse(found.data) }] : [] };
      }
      if (text.startsWith('INSERT')) {
        rows.push({ collection: params[0], id: params[1], data: params[2] });
        assert.equal(text.includes(params[1]), false);
        return { rows: [] };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const postgres = createPostgresStore('postgres://user:pass@db.example/pms', { pool });
  await postgres.upsert('properties', { id: 'prop_db', name: "O'Hare" });
  assert.equal((await postgres.get('properties', 'prop_db')).name, "O'Hare");
  assert.ok(queries.some(query => query.includes('$1') && query.includes('pms_records')));
});

test('preview paths stay on public site files', () => {
  const hidden = previewCandidates('/.env', '/tmp/dist', '/repo');
  assert.equal(hidden.length, 0);
  const bridge = previewCandidates('/bridge.mjs', '/tmp/dist', '/repo');
  assert.equal(bridge.some(file => file.includes(`${sep}repo${sep}`)), false);
  const portal = previewCandidates('/manage/', '/tmp/dist', '/repo');
  assert.ok(portal.some(file => file.endsWith(`${sep}manage`)));
  const manage = readFileSync(new URL('../manage/index.html', import.meta.url), 'utf8');
  assert.match(manage, /noindex/);
  assert.doesNotMatch(manage, /audio-library/);
  const vacancies = readFileSync(new URL('../vacancies/index.html', import.meta.url), 'utf8');
  assert.match(vacancies, /href="\/listings\/"/);
  assert.doesNotMatch(vacancies, /\$850|\$750/);
});
