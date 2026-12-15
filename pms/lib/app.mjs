import { devLoginAllowed, googleConfigured, isStaffEmail, messengerConfigured, qwenConfig, staffEmails } from './config.mjs';
import { httpError } from './errors.mjs';
import { createId, stamp } from './ids.mjs';
import { openStore } from './store.mjs';
import { removeDemoData } from './seed.mjs';
import {
  answerPortfolio, draftListingDescription, draftReply, summarizeApplication, triageMaintenance, qwenChat,
} from './ai.mjs';
import {
  clearSessionCookie, externalOrigin, normalizeHeaders, readSession, readState, requireUser, sessionCookie, signSession, signState, safeEqual,
} from './auth.mjs';
import { MARKETPLACE_NOTE, ZILLOW_NOTE, marketplacePack, metaCatalogCsv, zillowFeedXml, zillowPack } from './feeds.mjs';
import {
  assertPublicHttpsUrl, driveProvision, driveUploadFromUrl, exchangeCode, fetchUserInfo, gmailSend, gmailSendNew, gmailSync, googleAuthUrl, saveGoogleSecret,
} from './google.mjs';
import { ingestMessenger, sendMessenger, verifyChallenge, verifySignature } from './messenger.mjs';
import {
  APPLICANT_STATUS, DOCUMENT_KINDS, MAINTENANCE_STATUS, PAYMENT_METHOD, POST_CHANNELS, POST_STATUS, UNIT_STATUS, URGENCY,
  assertEnum, cents, dateOnly, listingStatus, optionalCents, optionalDate, optionalText, photoList, requiredText, requireEmail, siteOrHttpsUrl, stringList,
} from './validate.mjs';

function json(status, body, extra = {}) {
  return {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...extra,
    },
    body: JSON.stringify(body),
  };
}

function text(status, body, contentType, extra = {}) {
  return {
    status,
    headers: {
      'content-type': contentType,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
    body,
  };
}

function redirect(location, extra = {}) {
  return { status: 302, headers: { location, 'cache-control': 'no-store', ...extra }, body: '' };
}

function todayStamp(now) {
  return now().toISOString().slice(0, 10);
}

function displayPayment(payment, today) {
  if (payment.status === 'paid' || payment.status === 'waived') return payment.status;
  if (payment.dueDate < today) return 'overdue';
  if (payment.dueDate === today) return 'due';
  return 'scheduled';
}

function optionalPhone(value) {
  const phone = optionalText(value, 'Phone', 40);
  if (phone && !/^[0-9+().\-\s]+$/.test(phone)) throw httpError(400, 'Phone is invalid.');
  return phone;
}

function optionalCount(value, label) {
  if (value == null || value === '') return null;
  if (!Number.isInteger(value) || value < 0 || value > 20) throw httpError(400, `${label} is invalid.`);
  return value;
}

function matchPattern(pattern, path) {
  const expected = pattern.split('/').filter(Boolean);
  const actual = path.split('/').filter(Boolean);
  if (expected.length !== actual.length) return null;
  const params = {};
  for (let index = 0; index < expected.length; index += 1) {
    if (expected[index].startsWith(':')) params[expected[index].slice(1)] = decodeURIComponent(actual[index]);
    else if (expected[index] !== actual[index]) return null;
  }
  return params;
}

function specificity(pattern) {
  return pattern.split('/').filter(part => part && !part.startsWith(':')).length;
}

async function must(store, collection, id, label) {
  const row = await store.get(collection, id);
  if (!row) throw httpError(404, `${label} was not found.`);
  return row;
}

function publicCard(listing, property) {
  return {
    id: listing.id,
    title: listing.title,
    description: listing.description,
    rentCents: listing.rentCents,
    availableOn: listing.availableOn || '',
    city: property.city,
    region: property.region,
    address: property.address,
    photos: (listing.photos || []).map(photo => ({ url: photo.url, alt: photo.alt })),
  };
}

async function publishedRows(store) {
  const listings = await store.list('listings', 200);
  const rows = [];
  for (const listing of listings) {
    if (listing.status !== 'published' || listing.demo === true) continue;
    const property = await store.get('properties', listing.propertyId);
    if (!property || property.demo === true) continue;
    const unit = listing.unitId ? await store.get('units', listing.unitId) : null;
    rows.push({ listing, property, unit });
  }
  return rows;
}

export function createPmsApp(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetch || fetch;
  const now = options.now || (() => new Date());
  const lookup = options.lookup;
  let storePromise;
  const getStore = () => {
    if (options.store) return Promise.resolve(options.store);
    storePromise ||= openStore({ env });
    return storePromise;
  };
  const hits = new Map();

  function rateLimit(ip) {
    const nowMs = now().getTime();
    const recent = (hits.get(ip) || []).filter(time => nowMs - time < 60 * 60 * 1000);
    if (recent.length >= 5) return false;
    recent.push(nowMs);
    hits.set(ip, recent);
    return true;
  }

  async function audit(store, user, action, entity, entityId, summary) {
    await store.upsert('audit', stamp({
      id: createId('audit'),
      at: now().toISOString(),
      actor: user?.email || 'system',
      action,
      entity,
      entityId: entityId || '',
      summary: String(summary || '').slice(0, 300),
    }, now));
  }

  async function logSuggestion(store, user, kind, entityId, output, status = 'draft') {
    const id = createId('sug');
    await store.upsert('suggestions', stamp({
      id,
      at: now().toISOString(),
      actor: user.email,
      kind,
      entityId: entityId || '',
      output: String(output).slice(0, 8000),
      status,
    }, now));
    return id;
  }

  async function suggest(store, user, kind, entityId, work) {
    try {
      const output = await work();
      const text = typeof output === 'string' ? output : JSON.stringify(output);
      const suggestionId = await logSuggestion(store, user, kind, entityId, text);
      return { output, suggestionId };
    } catch (error) {
      if (error.expose) await logSuggestion(store, user, kind, entityId, error.message, 'error').catch(() => {});
      throw error;
    }
  }

  function cookie(token, request, maxAge) {
    return sessionCookie(token, request, env, maxAge);
  }

  async function requireGoogle() {
    if (!googleConfigured(env)) throw httpError(503, 'Google sign-in is not configured.');
  }

  const routes = [
    { method: 'GET', pattern: '/api/pms/health', auth: false, guard: 'none', handle: async () => json(200, { ok: true, service: 'pms' }) },
    { method: 'GET', pattern: '/api/pms/auth/session', auth: false, guard: 'none', handle: async ({ request }) => json(200, {
      user: readSession(request, env),
      devLogin: devLoginAllowed(env),
      google: googleConfigured(env),
      sessionConfigured: Boolean(env.PMS_SESSION_SECRET),
    }) },
    { method: 'GET', pattern: '/api/pms/auth/google', auth: false, guard: 'none', handle: async ({ request }) => {
      await requireGoogle();
      const state = signState('signin', '', env);
      const location = googleAuthUrl({
        clientId: env.GOOGLE_CLIENT_ID,
        redirectUri: `${externalOrigin(request, env)}/api/pms/auth/google/callback`,
        scope: 'openid email profile',
        state,
      });
      return redirect(location);
    } },
    { method: 'GET', pattern: '/api/pms/auth/google/callback', auth: false, guard: 'none', handle: async ({ request, query, store }) => googleCallback(request, query, store, '/api/pms/auth/google/callback') },
    { method: 'POST', pattern: '/api/pms/auth/dev', auth: false, handle: async ({ request, body, store }) => {
      if (!devLoginAllowed(env)) throw httpError(404, 'Local sign-in is not available.');
      if (!safeEqual(body?.secret || '', env.PMS_DEV_LOGIN_SECRET || '')) throw httpError(401, 'Sign-in was rejected.');
      const email = requireEmail(body?.email);
      if (!isStaffEmail(email, env)) throw httpError(403, 'This account is not on the staff list.');
      const user = { email, name: body?.name ? requiredText(body.name, 'Name', 120) : email };
      await audit(store, user, 'login', 'session', email, 'Local staff sign-in');
      return json(200, { ok: true, user }, { 'set-cookie': cookie(signSession(user, env), request) });
    } },
    { method: 'POST', pattern: '/api/pms/auth/logout', auth: false, handle: async ({ request, store }) => {
      const user = readSession(request, env);
      if (user) await audit(store, user, 'logout', 'session', user.email, 'Signed out');
      return json(200, { ok: true }, { 'set-cookie': clearSessionCookie(request, env) });
    } },
    { method: 'GET', pattern: '/api/pms/public/vacancies', auth: false, guard: 'none', handle: async ({ store }) => {
      const rows = await publishedRows(store);
      return json(200, { configured: store.mode !== 'unconfigured', listings: rows.map(row => publicCard(row.listing, row.property)) });
    } },
    { method: 'POST', pattern: '/api/pms/public/inquiries', auth: false, guard: 'none', handle: async (ctx) => createInquiry(ctx) },
    { method: 'GET', pattern: '/api/pms/webhooks/messenger', auth: false, guard: 'none', handle: async ({ query }) => text(200, verifyChallenge(query, env), 'text/plain; charset=utf-8') },
    { method: 'POST', pattern: '/api/pms/webhooks/messenger', auth: false, guard: 'none', handle: async ({ request, store, rawBody, body }) => {
      verifySignature(rawBody, request.headers['x-hub-signature-256'], env);
      const result = await ingestMessenger(store, body || {});
      if (result.created) await audit(store, { email: 'messenger' }, 'webhook', 'inbox', 'messenger', 'Messenger message received');
      return json(200, { ok: true });
    } },
    { method: 'GET', pattern: '/api/pms/dashboard', handle: async ({ store }) => dashboard(store) },
    { method: 'GET', pattern: '/api/pms/settings', handle: async ({ store }) => json(200, await settings(store)) },
    { method: 'POST', pattern: '/api/pms/settings/qwen-test', handle: async ({ store, user }) => {
      const { output, suggestionId } = await suggest(store, user, 'qwen-test', '', () => qwenChat({
        env, fetchImpl, messages: [{ role: 'user', content: 'Reply with the single word ready.' }],
      }));
      const qwen = qwenConfig(env);
      return json(200, { ok: true, draft: output, suggestionId, baseUrl: qwen.baseUrl, model: qwen.model });
    } },
    { method: 'GET', pattern: '/api/pms/audit', handle: async ({ store }) => json(200, { audit: (await store.list('audit', 50)).slice(0, 50) }) },
    { method: 'GET', pattern: '/api/pms/ai/log', handle: async ({ store }) => json(200, { suggestions: await store.list('suggestions', 50) }) },
    { method: 'POST', pattern: '/api/pms/ai/:id/decision', handle: async ({ store, params, body, user }) => {
      const suggestion = await must(store, 'suggestions', params.id, 'Suggestion');
      const decision = assertEnum(body?.decision, ['accepted', 'discarded'], 'Decision');
      const saved = stamp({ ...suggestion, status: decision }, now);
      await store.upsert('suggestions', saved);
      await audit(store, user, 'ai_decision', 'suggestion', suggestion.id, `Marked AI draft ${decision}`);
      return json(200, { suggestion: saved });
    } },
    { method: 'POST', pattern: '/api/pms/ai/ask', handle: async ({ store, user, body }) => ask(store, user, body) },
    { method: 'POST', pattern: '/api/pms/demo/remove', handle: async ({ store, user }) => {
      const removed = await removeDemoData(store);
      await audit(store, user, 'delete', 'demo', 'demo', `Removed ${removed} sample records`);
      return json(200, { removed });
    } },
    { method: 'GET', pattern: '/api/pms/properties', handle: async ({ store }) => json(200, { properties: await store.list('properties', 200) }) },
    { method: 'POST', pattern: '/api/pms/properties', handle: async ({ store, user, body }) => createProperty(store, user, body) },
    { method: 'GET', pattern: '/api/pms/properties/:id', handle: async ({ store, params }) => propertyDetail(store, params.id) },
    { method: 'PATCH', pattern: '/api/pms/properties/:id', handle: async ({ store, user, params, body }) => updateProperty(store, user, params.id, body) },
    { method: 'GET', pattern: '/api/pms/units', handle: async ({ store, query }) => json(200, { units: (await store.list('units', 200)).filter(unit => !query.propertyId || unit.propertyId === query.propertyId) }) },
    { method: 'POST', pattern: '/api/pms/units', handle: async ({ store, user, body }) => createUnit(store, user, body) },
    { method: 'PATCH', pattern: '/api/pms/units/:id', handle: async ({ store, user, params, body }) => updateUnit(store, user, params.id, body) },
    { method: 'GET', pattern: '/api/pms/listings', handle: async ({ store }) => json(200, { listings: await store.list('listings', 200) }) },
    { method: 'POST', pattern: '/api/pms/listings', handle: async ({ store, user, body }) => createListing(store, user, body) },
    { method: 'GET', pattern: '/api/pms/listings/:id', handle: async ({ store, params }) => listingDetail(store, params.id) },
    { method: 'PATCH', pattern: '/api/pms/listings/:id', handle: async ({ store, user, params, body }) => updateListing(store, user, params.id, body) },
    { method: 'POST', pattern: '/api/pms/listings/:id/ai-draft', handle: async ({ store, user, params }) => draftListing(store, user, params.id) },
    { method: 'GET', pattern: '/api/pms/listings/:id/marketplace-pack', handle: async ({ request, store, params }) => {
      const detail = await listingDetail(store, params.id);
      return json(200, marketplacePack({ origin: externalOrigin(request, env), ...detail }));
    } },
    { method: 'GET', pattern: '/api/pms/listings/:id/zillow-pack', handle: async ({ request, store, params }) => {
      const detail = await listingDetail(store, params.id);
      return json(200, zillowPack({ origin: externalOrigin(request, env), ...detail }));
    } },
    { method: 'POST', pattern: '/api/pms/listings/:id/channels', handle: async ({ store, user, params, body }) => trackChannel(store, user, params.id, body) },
    { method: 'GET', pattern: '/api/pms/feeds/meta-catalog', handle: async ({ request, store }) => text(200, metaCatalogCsv({ origin: externalOrigin(request, env), rows: await publishedRows(store) }), 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="meta-home-listings.csv"' }) },
    { method: 'GET', pattern: '/api/pms/feeds/zillow', handle: async ({ request, store }) => text(200, zillowFeedXml({ origin: externalOrigin(request, env), rows: await publishedRows(store) }), 'application/xml; charset=utf-8', { 'content-disposition': 'attachment; filename="zillow-rentals.xml"' }) },
    { method: 'GET', pattern: '/api/pms/applicants', handle: async ({ store }) => json(200, { applicants: await store.list('applicants', 200) }) },
    { method: 'POST', pattern: '/api/pms/applicants', handle: async ({ store, user, body }) => createApplicant(store, user, body) },
    { method: 'PATCH', pattern: '/api/pms/applicants/:id', handle: async ({ store, user, params, body }) => updateApplicant(store, user, params.id, body) },
    { method: 'POST', pattern: '/api/pms/applicants/:id/ai-summary', handle: async ({ store, user, params }) => {
      const applicant = await must(store, 'applicants', params.id, 'Applicant');
      const listing = applicant.listingId ? await store.get('listings', applicant.listingId) : null;
      const { output, suggestionId } = await suggest(store, user, 'application-summary', applicant.id, () => summarizeApplication({ env, fetchImpl, applicant, listing }));
      return json(200, { draft: output, suggestionId });
    } },
    { method: 'GET', pattern: '/api/pms/tenants', handle: async ({ store }) => json(200, { tenants: await store.list('tenants', 200) }) },
    { method: 'POST', pattern: '/api/pms/tenants', handle: async ({ store, user, body }) => createTenant(store, user, body) },
    { method: 'PATCH', pattern: '/api/pms/tenants/:id', handle: async ({ store, user, params, body }) => updateTenant(store, user, params.id, body) },
    { method: 'GET', pattern: '/api/pms/payments', handle: async ({ store }) => json(200, { payments: await paymentView(store) }) },
    { method: 'POST', pattern: '/api/pms/payments', handle: async ({ store, user, body }) => createPayment(store, user, body) },
    { method: 'POST', pattern: '/api/pms/payments/:id/record', handle: async ({ store, user, params, body }) => recordPayment(store, user, params.id, body) },
    { method: 'GET', pattern: '/api/pms/maintenance', handle: async ({ store }) => json(200, { requests: await store.list('maintenance', 200) }) },
    { method: 'POST', pattern: '/api/pms/maintenance', handle: async ({ store, user, body }) => createMaintenance(store, user, body) },
    { method: 'PATCH', pattern: '/api/pms/maintenance/:id', handle: async ({ store, user, params, body }) => updateMaintenance(store, user, params.id, body) },
    { method: 'POST', pattern: '/api/pms/maintenance/:id/ai-triage', handle: async ({ store, user, params }) => {
      const request = await must(store, 'maintenance', params.id, 'Request');
      const { output, suggestionId } = await suggest(store, user, 'maintenance-triage', request.id, () => triageMaintenance({ env, fetchImpl, request }));
      return json(200, { draft: output.raw, suggestionId, urgency: output.urgency, note: output.note });
    } },
    { method: 'GET', pattern: '/api/pms/inbox', handle: async ({ store }) => json(200, { threads: await store.list('threads', 200) }) },
    { method: 'POST', pattern: '/api/pms/inbox/sync', handle: async ({ store, user }) => syncGmail(store, user) },
    { method: 'GET', pattern: '/api/pms/inbox/:id', handle: async ({ store, params }) => inboxDetail(store, params.id) },
    { method: 'POST', pattern: '/api/pms/inbox/:id/ai-reply', handle: async ({ store, user, params }) => {
      const thread = await must(store, 'threads', params.id, 'Conversation');
      const messages = await messagesFor(store, thread.id);
      const { output, suggestionId } = await suggest(store, user, 'reply', thread.id, () => draftReply({ env, fetchImpl, thread, messages }));
      return json(200, { draft: output, suggestionId });
    } },
    { method: 'POST', pattern: '/api/pms/inbox/:id/send', handle: async ({ store, user, params, body }) => sendReply(store, user, params.id, body) },
    { method: 'POST', pattern: '/api/pms/inbox/:id/applicant', handle: async ({ store, user, params }) => applicantFromThread(store, user, params.id) },
    { method: 'GET', pattern: '/api/pms/documents', handle: async ({ store, query }) => json(200, { documents: (await store.list('documents', 200)).filter(document => !query.propertyId || document.propertyId === query.propertyId) }) },
    { method: 'POST', pattern: '/api/pms/documents', handle: async ({ store, user, body }) => createDocument(store, user, body) },
    { method: 'GET', pattern: '/api/pms/integrations/gmail/start', handle: async ({ request, user }) => startGoogle(request, user, 'gmail', 'openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send') },
    { method: 'GET', pattern: '/api/pms/integrations/gmail/callback', auth: false, guard: 'none', handle: async ({ request, query, store }) => googleCallback(request, query, store, '/api/pms/integrations/gmail/callback') },
    { method: 'GET', pattern: '/api/pms/integrations/drive/start', handle: async ({ request, user }) => startGoogle(request, user, 'drive', 'openid email https://www.googleapis.com/auth/drive.file') },
    { method: 'GET', pattern: '/api/pms/integrations/drive/callback', auth: false, guard: 'none', handle: async ({ request, query, store }) => googleCallback(request, query, store, '/api/pms/integrations/drive/callback') },
    { method: 'POST', pattern: '/api/pms/integrations/drive/provision', handle: async ({ store, user }) => provisionDrive(store, user) },
  ];

  async function googleCallback(request, query, store, callbackPath) {
    const state = readState(query.state, env);
    if (!state || query.error) return redirect('/manage/?auth=denied');
    try {
      const redirectUri = `${externalOrigin(request, env)}${callbackPath}`;
      const token = await exchangeCode({ env, fetchImpl, code: query.code || '', redirectUri });
      const profile = await fetchUserInfo({ fetchImpl, accessToken: token.access_token });
      if (state.purpose === 'signin') {
        if (!isStaffEmail(profile.email, env)) return redirect('/manage/?auth=not_staff');
        await audit(store, profile, 'login', 'session', profile.email, 'Google sign-in');
        return redirect('/manage/', { 'set-cookie': cookie(signSession(profile, env), request) });
      }
      const session = readSession(request, env);
      if (!session || session.email !== state.email || !isStaffEmail(session.email, env)) return redirect('/manage/?auth=error');
      if (state.purpose !== 'gmail' && state.purpose !== 'drive') return redirect('/manage/?auth=error');
      const previous = await store.get('secrets', state.purpose);
      await saveGoogleSecret(store, state.purpose, token, profile, previous);
      await audit(store, session, 'connect', state.purpose, profile.email, `Connected ${state.purpose}`);
      return redirect('/manage/#/settings');
    } catch (error) {
      console.error('Google connection failed', error.status || error.message);
      return redirect('/manage/?auth=error');
    }
  }

  function startGoogle(request, user, purpose, scope) {
    if (!googleConfigured(env)) throw httpError(503, 'Google OAuth is not configured.');
    const state = signState(purpose, user.email, env);
    return redirect(googleAuthUrl({
      clientId: env.GOOGLE_CLIENT_ID,
      redirectUri: `${externalOrigin(request, env)}/api/pms/integrations/${purpose}/callback`,
      scope,
      state,
      offline: true,
    }));
  }

  async function createInquiry({ request, store, body }) {
    const ip = request.ip || request.headers['x-forwarded-for'] || 'local';
    if (!rateLimit(String(ip).split(',')[0].trim())) throw httpError(429, 'Too many inquiries from this network. Try again later.');
    const type = request.headers['content-type'] || '';
    if (!type.includes('application/json')) throw httpError(415, 'Use JSON for this request.');
    if (body?.company) return json(200, { ok: true });
    if (body?.consent !== true) throw httpError(400, 'Confirm the inquiry does not reserve a room.');
    const name = requiredText(body?.name, 'Name', 120);
    const email = requireEmail(body?.email);
    const message = requiredText(body?.message, 'Message', 2000);
    const phone = optionalPhone(body?.phone);
    let listing = null;
    if (body?.listingId) {
      listing = await store.get('listings', String(body.listingId));
      const property = listing ? await store.get('properties', listing.propertyId) : null;
      if (!listing || listing.status !== 'published' || listing.demo === true || property?.demo === true) {
        throw httpError(400, 'Choose a published vacancy.');
      }
    }
    const at = now().toISOString();
    const thread = stamp({
      id: createId('thread'),
      channel: 'site',
      subject: listing ? `Inquiry: ${listing.title}` : 'Vacancy inquiry',
      counterpartName: name,
      counterpartEmail: email,
      externalId: '',
      listingId: listing?.id || '',
      status: 'open',
      preview: message.slice(0, 240),
      rfcMessageId: '',
      phone,
      demo: false,
    }, now);
    await store.upsert('threads', thread);
    await store.upsert('messages', stamp({
      id: createId('msg'),
      threadId: thread.id,
      direction: 'in',
      body: message,
      at,
      actor: name,
      externalId: '',
      delivery: 'received',
      demo: false,
    }, now));
    await audit(store, { email: 'public' }, 'inquiry', 'inbox', thread.id, 'Vacancy board inquiry');
    return json(200, { ok: true });
  }

  async function dashboard(store) {
    const today = todayStamp(now);
    const rows = await publishedRows(store);
    const payments = await paymentView(store);
    const maintenance = await store.list('maintenance', 200);
    const threads = await store.list('threads', 200);
    const applicants = await store.list('applicants', 200);
    const tenants = await store.list('tenants', 200);
    const properties = await store.list('properties', 200);
    return json(200, {
      database: await databaseStatus(store),
      demo: properties.some(property => property.demo === true),
      vacancies: rows.map(row => ({ id: row.listing.id, title: row.listing.title, city: row.property.city, rentCents: row.listing.rentCents })),
      overdue: payments.filter(payment => payment.displayStatus === 'overdue').map(payment => ({
        id: payment.id,
        tenantName: tenants.find(tenant => tenant.id === payment.tenantId)?.name || 'Resident',
        amountCents: payment.amountCents,
        dueDate: payment.dueDate,
        demo: payment.demo === true,
      })),
      openMaintenance: maintenance.filter(request => request.status === 'open' || request.status === 'in_progress').map(request => ({
        id: request.id, title: request.title, urgency: request.urgency, status: request.status, demo: request.demo === true,
      })),
      inboxOpen: threads.filter(thread => thread.status !== 'closed').length,
      applicantsActive: applicants.filter(applicant => !['declined', 'withdrawn'].includes(applicant.status)).length,
    });
  }

  async function databaseStatus(store) {
    try {
      return { mode: store.mode, ok: await store.ping() };
    } catch {
      return { mode: store.mode, ok: false };
    }
  }

  async function settings(store) {
    const gmail = await store.get('secrets', 'gmail');
    const drive = await store.get('secrets', 'drive');
    const qwen = qwenConfig(env);
    return {
      database: await databaseStatus(store),
      googleSignIn: { configured: googleConfigured(env) },
      gmail: { configured: googleConfigured(env), connected: Boolean(gmail?.refreshToken || gmail?.accessToken), email: gmail?.email || null },
      drive: {
        configured: googleConfigured(env),
        connected: Boolean(drive?.refreshToken || drive?.accessToken),
        email: drive?.email || null,
        rootFolderId: drive?.rootFolderId || null,
      },
      messenger: {
        configured: messengerConfigured(env),
        pageIdSet: Boolean(env.META_PAGE_ID),
        webhookPath: '/api/pms/webhooks/messenger',
      },
      marketplace: { postingApi: false, mode: 'helper', note: MARKETPLACE_NOTE },
      zillow: { postingApi: false, partnerApprovalRequired: true, mode: 'pack-and-feed', note: ZILLOW_NOTE },
      qwen: { baseUrl: qwen.baseUrl, model: qwen.model, keyConfigured: Boolean(qwen.apiKey) },
      devLogin: devLoginAllowed(env),
      staffConfigured: staffEmails(env).length > 0,
    };
  }

  async function ask(store, user, body) {
    const question = requiredText(body?.question, 'Question', 2000);
    const today = todayStamp(now);
    const [properties, units, listings, applicants, tenants, payments, maintenance] = await Promise.all([
      store.list('properties', 50), store.list('units', 50), store.list('listings', 50),
      store.list('applicants', 50), store.list('tenants', 50), store.list('payments', 50), store.list('maintenance', 50),
    ]);
    const snapshot = {
      properties: properties.map(property => ({ name: property.name, address: property.address, city: property.city, demo: property.demo === true })),
      units: units.map(unit => ({ name: unit.name, propertyId: unit.propertyId, rentCents: unit.rentCents, status: unit.status, amenities: unit.amenities, demo: unit.demo === true })),
      listings: listings.map(listing => ({ title: listing.title, status: listing.status, rentCents: listing.rentCents, availableOn: listing.availableOn, demo: listing.demo === true })),
      applicants: applicants.map(applicant => ({ name: applicant.name, status: applicant.status, demo: applicant.demo === true })),
      tenants: tenants.map(tenant => ({ name: tenant.name, leaseStart: tenant.leaseStart, leaseEnd: tenant.leaseEnd, rentCents: tenant.rentCents, demo: tenant.demo === true })),
      payments: payments.map(payment => ({ amountCents: payment.amountCents, dueDate: payment.dueDate, status: displayPayment(payment, today), demo: payment.demo === true })),
      maintenance: maintenance.map(request => ({ title: request.title, status: request.status, urgency: request.urgency, description: request.description, demo: request.demo === true })),
    };
    const { output, suggestionId } = await suggest(store, user, 'portfolio', '', () => answerPortfolio({ env, fetchImpl, question, snapshot }));
    return json(200, { draft: output, suggestionId });
  }

  async function createProperty(store, user, body) {
    const property = stamp({
      id: createId('prop'),
      name: requiredText(body?.name, 'Name', 120),
      address: requiredText(body?.address, 'Address', 180),
      city: requiredText(body?.city, 'City', 80),
      region: optionalText(body?.region, 'State', 40) || 'FL',
      country: optionalText(body?.country, 'Country', 40) || 'US',
      postalCode: optionalText(body?.postalCode, 'Postal code', 20),
      notes: optionalText(body?.notes, 'Notes', 2000),
      demo: false,
    }, now);
    await store.upsert('properties', property);
    await audit(store, user, 'create', 'property', property.id, `Added ${property.name}`);
    return json(201, { property });
  }

  async function propertyDetail(store, id) {
    const property = await must(store, 'properties', id, 'Property');
    const units = (await store.list('units', 200)).filter(unit => unit.propertyId === id);
    const documents = (await store.list('documents', 200)).filter(document => document.propertyId === id);
    return json(200, { property, units, documents });
  }

  async function updateProperty(store, user, id, body) {
    const property = await must(store, 'properties', id, 'Property');
    const saved = stamp({
      ...property,
      name: body.name == null ? property.name : requiredText(body.name, 'Name', 120),
      address: body.address == null ? property.address : requiredText(body.address, 'Address', 180),
      city: body.city == null ? property.city : requiredText(body.city, 'City', 80),
      region: body.region == null ? property.region : optionalText(body.region, 'State', 40),
      country: body.country == null ? property.country : optionalText(body.country, 'Country', 40),
      postalCode: body.postalCode == null ? property.postalCode : optionalText(body.postalCode, 'Postal code', 20),
      notes: body.notes == null ? property.notes : optionalText(body.notes, 'Notes', 2000),
      id: property.id,
      demo: property.demo === true,
    }, now);
    await store.upsert('properties', saved);
    await audit(store, user, 'update', 'property', id, `Updated ${saved.name}`);
    return json(200, { property: saved });
  }

  function unitFrom(body, property, existing = {}) {
    return {
      propertyId: property.id,
      name: body.name == null ? existing.name : requiredText(body.name, 'Name', 120),
      rentCents: body.rentCents == null ? existing.rentCents : cents(body.rentCents, 'Rent'),
      depositCents: body.depositCents == null ? (existing.depositCents || 0) : optionalCents(body.depositCents, 'Deposit'),
      applicationFeeCents: body.applicationFeeCents == null ? (existing.applicationFeeCents || 0) : optionalCents(body.applicationFeeCents, 'Application fee'),
      beds: body.beds === undefined ? (existing.beds ?? null) : optionalCount(body.beds, 'Bedrooms'),
      baths: body.baths === undefined ? (existing.baths ?? null) : optionalCount(body.baths, 'Bathrooms'),
      amenities: body.amenities == null ? (existing.amenities || []) : stringList(body.amenities, 'Amenity', 12, 80),
      status: body.status == null ? (existing.status || 'vacant') : assertEnum(body.status, UNIT_STATUS, 'Unit status'),
      notes: body.notes == null ? (existing.notes || '') : optionalText(body.notes, 'Notes', 2000),
      photos: body.photos == null ? (existing.photos || []) : photoList(body.photos),
      demo: property.demo === true,
    };
  }

  async function createUnit(store, user, body) {
    const property = await must(store, 'properties', body?.propertyId, 'Property');
    const unit = stamp({ id: createId('unit'), ...unitFrom({ ...body, name: body?.name, rentCents: body?.rentCents }, property) }, now);
    if (!unit.name) throw httpError(400, 'Name is required.');
    if (unit.rentCents == null) throw httpError(400, 'Rent is invalid.');
    await store.upsert('units', unit);
    await audit(store, user, 'create', 'unit', unit.id, `Added ${unit.name}`);
    return json(201, { unit });
  }

  async function updateUnit(store, user, id, body) {
    const unit = await must(store, 'units', id, 'Unit');
    const property = await must(store, 'properties', unit.propertyId, 'Property');
    const saved = stamp({ ...unit, ...unitFrom(body, property, unit), id: unit.id }, now);
    await store.upsert('units', saved);
    await audit(store, user, 'update', 'unit', id, `Updated ${saved.name}`);
    return json(200, { unit: saved });
  }

  async function createListing(store, user, body) {
    const unit = body?.unitId ? await must(store, 'units', body.unitId, 'Unit') : null;
    const property = await must(store, 'properties', body?.propertyId || unit?.propertyId, 'Property');
    const listing = stamp({
      id: createId('list'),
      propertyId: property.id,
      unitId: unit?.id || '',
      title: requiredText(body?.title || (unit ? `${unit.name} at ${property.address}` : ''), 'Title', 180),
      description: optionalText(body?.description, 'Description', 5000),
      rentCents: body?.rentCents == null && unit ? unit.rentCents : cents(body?.rentCents, 'Rent'),
      status: body?.status ? listingStatus(body.status) : 'draft',
      availableOn: optionalDate(body?.availableOn, 'Available date'),
      photos: body?.photos ? photoList(body.photos) : (unit?.photos || []),
      channels: {
        marketplace: { status: 'not_posted', url: '', updatedAt: '' },
        zillow: { status: 'not_posted', url: '', updatedAt: '' },
      },
      demo: property.demo === true,
    }, now);
    await store.upsert('listings', listing);
    await audit(store, user, 'create', 'listing', listing.id, `Drafted ${listing.title}`);
    return json(201, { listing });
  }

  async function listingDetail(store, id) {
    const listing = await must(store, 'listings', id, 'Listing');
    const property = await must(store, 'properties', listing.propertyId, 'Property');
    const unit = listing.unitId ? await store.get('units', listing.unitId) : null;
    return { listing, property, unit };
  }

  async function updateListing(store, user, id, body) {
    const { listing } = await listingDetail(store, id);
    const saved = stamp({
      ...listing,
      title: body.title == null ? listing.title : requiredText(body.title, 'Title', 180),
      description: body.description == null ? listing.description : optionalText(body.description, 'Description', 5000),
      rentCents: body.rentCents == null ? listing.rentCents : cents(body.rentCents, 'Rent'),
      status: body.status == null ? listing.status : listingStatus(body.status),
      availableOn: body.availableOn == null ? listing.availableOn : optionalDate(body.availableOn, 'Available date'),
      photos: body.photos == null ? listing.photos : photoList(body.photos),
      id: listing.id,
      demo: listing.demo === true,
    }, now);
    await store.upsert('listings', saved);
    const published = body.status === 'published' ? ' Marked published. Nothing was posted to Marketplace or Zillow.' : '';
    await audit(store, user, 'update', 'listing', id, `Updated ${saved.title}.${published}`);
    return json(200, { listing: saved });
  }

  async function draftListing(store, user, id) {
    const detail = await listingDetail(store, id);
    const { output, suggestionId } = await suggest(store, user, 'listing-description', id, () => draftListingDescription({ env, fetchImpl, ...detail }));
    return json(200, { draft: output, suggestionId });
  }

  async function trackChannel(store, user, id, body) {
    const { listing } = await listingDetail(store, id);
    const channel = assertEnum(body?.channel, POST_CHANNELS, 'Channel');
    const status = assertEnum(body?.status, POST_STATUS, 'Post status');
    const url = optionalText(body?.url, 'Listing URL', 500);
    if (url && !url.startsWith('https://')) throw httpError(400, 'Listing URL must be https.');
    const channels = {
      marketplace: { status: 'not_posted', url: '', updatedAt: '' },
      zillow: { status: 'not_posted', url: '', updatedAt: '' },
      ...(listing.channels || {}),
    };
    channels[channel] = { status, url, updatedAt: now().toISOString(), updatedBy: user.email };
    const saved = stamp({ ...listing, channels, id: listing.id }, now);
    await store.upsert('listings', saved);
    await audit(store, user, 'update', 'listing-channel', id, `Tracked ${channel} as ${status}`);
    return json(200, { listing: saved });
  }

  async function createApplicant(store, user, body, source = 'create') {
    const applicant = stamp({
      id: createId('app'),
      name: requiredText(body?.name, 'Name', 120),
      email: requireEmail(body?.email),
      phone: optionalPhone(body?.phone),
      listingId: optionalText(body?.listingId, 'Listing', 80),
      unitId: optionalText(body?.unitId, 'Unit', 80),
      propertyId: optionalText(body?.propertyId, 'Property', 80),
      status: body?.status ? assertEnum(body.status, APPLICANT_STATUS, 'Applicant status') : 'new',
      notes: optionalText(body?.notes, 'Notes', 4000),
      aiSummary: '',
      demo: false,
      appliedAt: optionalDate(body?.appliedAt, 'Applied date') || todayStamp(now),
    }, now);
    await store.upsert('applicants', applicant);
    await audit(store, user, source, 'applicant', applicant.id, `Added applicant ${applicant.name}`);
    return json(201, { applicant });
  }

  async function updateApplicant(store, user, id, body) {
    const applicant = await must(store, 'applicants', id, 'Applicant');
    const saved = stamp({
      ...applicant,
      status: body.status == null ? applicant.status : assertEnum(body.status, APPLICANT_STATUS, 'Applicant status'),
      notes: body.notes == null ? applicant.notes : optionalText(body.notes, 'Notes', 4000),
      aiSummary: body.aiSummary == null ? (applicant.aiSummary || '') : optionalText(body.aiSummary, 'Summary', 4000),
      phone: body.phone == null ? applicant.phone : optionalPhone(body.phone),
      id: applicant.id,
      demo: applicant.demo === true,
    }, now);
    await store.upsert('applicants', saved);
    await audit(store, user, 'update', 'applicant', id, `Updated applicant ${saved.name} to ${saved.status}`);
    return json(200, { applicant: saved });
  }

  async function createTenant(store, user, body) {
    const unit = await must(store, 'units', body?.unitId, 'Unit');
    const tenant = stamp({
      id: createId('ten'),
      name: requiredText(body?.name, 'Name', 120),
      email: requireEmail(body?.email),
      phone: optionalPhone(body?.phone),
      propertyId: unit.propertyId,
      unitId: unit.id,
      leaseStart: dateOnly(body?.leaseStart, 'Lease start'),
      leaseEnd: dateOnly(body?.leaseEnd, 'Lease end'),
      rentCents: body?.rentCents == null ? unit.rentCents : cents(body.rentCents, 'Rent'),
      notes: optionalText(body?.notes, 'Notes', 2000),
      demo: unit.demo === true,
    }, now);
    if (tenant.leaseEnd < tenant.leaseStart) throw httpError(400, 'Lease end is before the start.');
    await store.upsert('tenants', tenant);
    await audit(store, user, 'create', 'tenant', tenant.id, `Added resident ${tenant.name}`);
    return json(201, { tenant });
  }

  async function updateTenant(store, user, id, body) {
    const tenant = await must(store, 'tenants', id, 'Resident');
    const saved = stamp({
      ...tenant,
      name: body.name == null ? tenant.name : requiredText(body.name, 'Name', 120),
      email: body.email == null ? tenant.email : requireEmail(body.email),
      phone: body.phone == null ? tenant.phone : optionalPhone(body.phone),
      leaseStart: body.leaseStart == null ? tenant.leaseStart : dateOnly(body.leaseStart, 'Lease start'),
      leaseEnd: body.leaseEnd == null ? tenant.leaseEnd : dateOnly(body.leaseEnd, 'Lease end'),
      rentCents: body.rentCents == null ? tenant.rentCents : cents(body.rentCents, 'Rent'),
      notes: body.notes == null ? tenant.notes : optionalText(body.notes, 'Notes', 2000),
      id: tenant.id,
      demo: tenant.demo === true,
    }, now);
    if (saved.leaseEnd < saved.leaseStart) throw httpError(400, 'Lease end is before the start.');
    await store.upsert('tenants', saved);
    await audit(store, user, 'update', 'tenant', id, `Updated resident ${saved.name}`);
    return json(200, { tenant: saved });
  }

  async function paymentView(store) {
    const today = todayStamp(now);
    const payments = await store.list('payments', 300);
    return payments.map(payment => ({ ...payment, displayStatus: displayPayment(payment, today) }));
  }

  async function createPayment(store, user, body) {
    const tenant = await must(store, 'tenants', body?.tenantId, 'Resident');
    const payment = stamp({
      id: createId('pay'),
      tenantId: tenant.id,
      unitId: tenant.unitId,
      propertyId: tenant.propertyId,
      amountCents: body?.amountCents == null ? tenant.rentCents : cents(body.amountCents, 'Amount'),
      dueDate: dateOnly(body?.dueDate, 'Due date'),
      status: 'due',
      method: '',
      paidAt: '',
      note: optionalText(body?.note, 'Note', 500),
      demo: tenant.demo === true,
    }, now);
    await store.upsert('payments', payment);
    await audit(store, user, 'create', 'payment', payment.id, `Added a charge due ${payment.dueDate}`);
    return json(201, { payment: { ...payment, displayStatus: displayPayment(payment, todayStamp(now)) } });
  }

  async function recordPayment(store, user, id, body) {
    const payment = await must(store, 'payments', id, 'Payment');
    const method = assertEnum(body?.method, PAYMENT_METHOD, 'Payment method');
    const saved = stamp({
      ...payment,
      status: 'paid',
      method,
      paidAt: optionalDate(body?.paidAt, 'Paid date') || todayStamp(now),
      note: body.note == null ? payment.note : optionalText(body.note, 'Note', 500),
      id: payment.id,
    }, now);
    await store.upsert('payments', saved);
    await audit(store, user, 'record_payment', 'payment', id, `Recorded ${method} payment`);
    return json(200, { payment: { ...saved, displayStatus: 'paid' } });
  }

  async function createMaintenance(store, user, body) {
    const property = await must(store, 'properties', body?.propertyId, 'Property');
    const request = stamp({
      id: createId('mnt'),
      propertyId: property.id,
      unitId: optionalText(body?.unitId, 'Unit', 80),
      title: requiredText(body?.title, 'Title', 160),
      description: optionalText(body?.description, 'Description', 4000),
      status: 'open',
      urgency: body?.urgency ? assertEnum(body.urgency, URGENCY, 'Urgency') : 'normal',
      reporter: optionalText(body?.reporter, 'Reporter', 120),
      aiNote: '',
      demo: property.demo === true,
      openedAt: todayStamp(now),
    }, now);
    await store.upsert('maintenance', request);
    await audit(store, user, 'create', 'maintenance', request.id, `Opened ${request.title}`);
    return json(201, { request });
  }

  async function updateMaintenance(store, user, id, body) {
    const request = await must(store, 'maintenance', id, 'Request');
    const saved = stamp({
      ...request,
      status: body.status == null ? request.status : assertEnum(body.status, MAINTENANCE_STATUS, 'Request status'),
      urgency: body.urgency == null ? request.urgency : assertEnum(body.urgency, URGENCY, 'Urgency'),
      title: body.title == null ? request.title : requiredText(body.title, 'Title', 160),
      description: body.description == null ? request.description : optionalText(body.description, 'Description', 4000),
      aiNote: body.aiNote == null ? (request.aiNote || '') : optionalText(body.aiNote, 'Note', 2000),
      id: request.id,
      demo: request.demo === true,
    }, now);
    await store.upsert('maintenance', saved);
    await audit(store, user, 'update', 'maintenance', id, `Updated ${saved.title} to ${saved.status}`);
    return json(200, { request: saved });
  }

  async function messagesFor(store, threadId) {
    const messages = await store.list('messages', 500);
    return messages.filter(message => message.threadId === threadId).sort((left, right) => String(left.at).localeCompare(String(right.at)));
  }

  async function inboxDetail(store, id) {
    const thread = await must(store, 'threads', id, 'Conversation');
    return json(200, { thread, messages: await messagesFor(store, id) });
  }

  async function syncGmail(store, user) {
    const secret = await store.get('secrets', 'gmail');
    if (!secret) throw httpError(409, 'Gmail is not connected.');
    const result = await gmailSync({ env, fetchImpl, store, secret });
    await audit(store, user, 'sync', 'gmail', 'gmail', `Imported ${result.imported} Gmail threads`);
    return json(200, result);
  }

  async function sendReply(store, user, id, body) {
    const thread = await must(store, 'threads', id, 'Conversation');
    const messageBody = requiredText(body?.body, 'Reply', 5000);
    let delivery = 'stored';
    if (thread.channel === 'messenger') {
      await sendMessenger({ env, fetchImpl, thread, body: messageBody });
      delivery = 'sent';
    } else if (thread.channel === 'gmail') {
      const secret = await store.get('secrets', 'gmail');
      if (!secret) throw httpError(409, 'Gmail is not connected. The reply was not sent.');
      await gmailSend({ env, fetchImpl, secret, thread, body: messageBody });
      delivery = 'sent';
    } else if (thread.channel === 'site') {
      const secret = await store.get('secrets', 'gmail');
      if (secret && thread.counterpartEmail) {
        await gmailSendNew({
          env, fetchImpl, secret, to: thread.counterpartEmail, subject: thread.subject || 'Room inquiry', body: messageBody,
        });
        delivery = 'sent';
      }
    } else if (thread.channel !== 'manual') {
      throw httpError(400, 'This conversation cannot be sent.');
    }
    const message = stamp({
      id: createId('msg'),
      threadId: thread.id,
      direction: 'out',
      body: messageBody,
      at: now().toISOString(),
      actor: user.email,
      externalId: '',
      delivery,
      demo: thread.demo === true,
    }, now);
    await store.upsert('messages', message);
    await store.upsert('threads', stamp({ ...thread, preview: messageBody.slice(0, 240), status: 'open', id: thread.id }, now));
    await audit(store, user, 'send_message', 'inbox', thread.id, delivery === 'sent' ? `Sent ${thread.channel} reply` : 'Saved reply in the portal without sending email');
    return json(200, { message, delivered: delivery === 'sent', stored: true });
  }

  async function applicantFromThread(store, user, id) {
    const thread = await must(store, 'threads', id, 'Conversation');
    if (!thread.counterpartEmail) throw httpError(400, 'This conversation has no email address.');
    return createApplicant(store, user, {
      name: thread.counterpartName || thread.counterpartEmail,
      email: thread.counterpartEmail,
      phone: thread.phone || '',
      listingId: thread.listingId || '',
      notes: `Created from the ${thread.channel} inbox.`,
    }, 'create');
  }

  async function createDocument(store, user, body) {
    const property = await must(store, 'properties', body?.propertyId, 'Property');
    const kind = assertEnum(body?.kind, DOCUMENT_KINDS, 'Document kind');
    const name = requiredText(body?.name, 'Name', 180);
    const sourceUrl = siteOrHttpsUrl(body?.sourceUrl);
    const document = stamp({
      id: createId('doc'),
      propertyId: property.id,
      kind,
      name,
      sourceUrl,
      driveFileId: '',
      webViewLink: '',
      storedIn: 'link',
      demo: property.demo === true,
    }, now);
    const secret = await store.get('secrets', 'drive');
    if (secret && sourceUrl.startsWith('https://')) {
      if (lookup) await assertPublicHttpsUrl(sourceUrl, lookup);
      const uploaded = await driveUploadFromUrl({
        env, fetchImpl, lookup, secret, property, kind, name, sourceUrl,
      });
      document.driveFileId = uploaded.id || '';
      document.webViewLink = uploaded.webViewLink || '';
      document.storedIn = 'drive';
    }
    await store.upsert('documents', document);
    await audit(store, user, 'create', 'document', document.id, document.storedIn === 'drive' ? 'Stored a file in Drive' : 'Saved a file link');
    return json(201, { document });
  }

  async function provisionDrive(store, user) {
    const secret = await store.get('secrets', 'drive');
    if (!secret) throw httpError(409, 'Google Drive is not connected.');
    const properties = (await store.list('properties', 100)).filter(property => property.demo !== true);
    const result = await driveProvision({ env, fetchImpl, store, secret, properties });
    await audit(store, user, 'connect', 'drive', result.rootFolderId || 'drive', 'Created Drive folders');
    return json(200, result);
  }

  return {
    async handle(request) {
      try {
        const headers = normalizeHeaders(request.headers);
        const url = new URL(request.path || '/', 'http://localhost');
        const path = url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname;
        let body = request.body ?? null;
        const rawBody = request.rawBody ?? '';
        if (body == null && rawBody) {
          if (rawBody.length > 200_000) throw httpError(413, 'Request is too large.');
          try {
            body = JSON.parse(rawBody);
          } catch {
            throw httpError(400, 'JSON body is invalid.');
          }
        }
        if (body != null && (typeof body !== 'object' || Array.isArray(body))) throw httpError(400, 'JSON body is invalid.');
        const method = String(request.method || 'GET').toUpperCase();
        if (['POST', 'PATCH', 'DELETE'].includes(method) && body == null) body = {};
        let best = null;
        for (const route of routes) {
          if (route.method !== method) continue;
          const params = matchPattern(route.pattern, path);
          if (!params) continue;
          const score = specificity(route.pattern);
          if (!best || score > best.score) best = { route, params, score };
        }
        if (!best) throw httpError(404, 'Not found.');
        const store = await getStore();
        const ctx = {
          request: { ...request, headers, ip: request.ip || headers['x-forwarded-for'] || '' },
          headers,
          query: Object.fromEntries(url.searchParams),
          params: best.params,
          body,
          rawBody,
          store,
          method,
        };
        if (best.route.auth !== false) ctx.user = requireUser(ctx.request, env);
        if (['POST', 'PATCH', 'DELETE'].includes(method) && best.route.guard !== 'none') {
          if (headers['x-pms-request'] !== '1') throw httpError(403, 'Missing staff request header.');
          if (['POST', 'PATCH'].includes(method) && !(headers['content-type'] || '').includes('application/json')) {
            throw httpError(415, 'Use JSON for this request.');
          }
        }
        const result = await best.route.handle(ctx, best.params);
        if (result?.status) return result;
        return json(200, result);
      } catch (error) {
        const status = error.status || 500;
        if (status === 500) console.error(error);
        return json(status, { error: error.expose ? error.message : 'Something went wrong.' });
      }
    },
  };
}
