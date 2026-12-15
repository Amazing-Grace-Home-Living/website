import { lookup as dnsLookup } from 'node:dns/promises';
import { httpError } from './errors.mjs';
import { headerValue } from './validate.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

export function googleAuthUrl({ clientId, redirectUri, scope, state, offline = false }) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', scope);
  url.searchParams.set('state', state);
  url.searchParams.set('include_granted_scopes', 'true');
  if (offline) {
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
  } else {
    url.searchParams.set('prompt', 'select_account');
  }
  return url.toString();
}

export async function exchangeCode({ env, fetchImpl, code, redirectUri }) {
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!response.ok) throw httpError(502, 'Google did not complete sign-in.');
  const payload = await response.json();
  if (!payload.access_token) throw httpError(502, 'Google did not complete sign-in.');
  return payload;
}

export async function fetchUserInfo({ fetchImpl, accessToken }) {
  const response = await fetchImpl(USERINFO_URL, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw httpError(502, 'Google did not share the account email.');
  const profile = await response.json();
  if (!profile.email || profile.email_verified === false) throw httpError(403, 'That Google account has no verified email.');
  return { email: String(profile.email).toLowerCase(), name: profile.name || profile.email };
}

async function refreshAccessToken({ env, fetchImpl, secret }) {
  if (secret?.accessToken && secret.expiry && Date.parse(secret.expiry) > Date.now() + 30_000) return secret.accessToken;
  if (!secret?.refreshToken) throw httpError(409, 'Reconnect Google. The saved connection has no refresh token.');
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: secret.refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) throw httpError(409, 'Google rejected the saved connection. Connect again.');
  const payload = await response.json();
  if (!payload.access_token) throw httpError(409, 'Google rejected the saved connection. Connect again.');
  secret.accessToken = payload.access_token;
  secret.expiry = new Date(Date.now() + (payload.expires_in || 3600) * 1000).toISOString();
  return secret.accessToken;
}

export async function saveGoogleSecret(store, id, token, profile, previous = null) {
  const record = {
    id,
    refreshToken: token.refresh_token || previous?.refreshToken || '',
    accessToken: token.access_token,
    expiry: new Date(Date.now() + (token.expires_in || 3600) * 1000).toISOString(),
    email: profile.email,
    rootFolderId: previous?.rootFolderId || '',
    connectedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await store.upsert('secrets', record);
  return record;
}

function isPrivateAddress(address) {
  const value = String(address || '').toLowerCase();
  if (value === '::1' || value === '0.0.0.0') return true;
  if (value.startsWith('fe80:') || value.startsWith('fc') || value.startsWith('fd')) return true;
  const parts = value.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => Number.isNaN(part))) return false;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export async function assertPublicHttpsUrl(value, lookup = dnsLookup) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw httpError(400, 'Document URL is invalid.');
  }
  if (parsed.protocol !== 'https:') throw httpError(400, 'Document URL must use https.');
  if (parsed.username || parsed.password) throw httpError(400, 'Document URL is not allowed.');
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw httpError(400, 'Document URL is not allowed.');
  }
  const resolved = await lookup(host).catch(() => {
    throw httpError(400, 'Document URL could not be resolved.');
  });
  const address = resolved.address || resolved;
  if (isPrivateAddress(address)) throw httpError(400, 'Document URL is not allowed.');
  return parsed;
}

export async function gmailSync({ env, fetchImpl, store, secret }) {
  const token = await refreshAccessToken({ env, fetchImpl, secret });
  await store.upsert('secrets', { ...secret, updatedAt: new Date().toISOString() });
  const query = env.GMAIL_INQUIRY_QUERY || 'newer_than:60d (room OR rental OR inquiry OR available OR rent)';
  const listResponse = await fetchImpl(
    `https://gmail.googleapis.com/gmail/v1/users/me/threads?maxResults=15&q=${encodeURIComponent(query)}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  if (!listResponse.ok) throw httpError(502, 'Gmail could not be read. Messages already in the inbox were kept.');
  const list = await listResponse.json();
  const existing = await store.list('threads', 500);
  let imported = 0;
  for (const item of list.threads || []) {
    if (existing.some(thread => thread.channel === 'gmail' && thread.externalId === item.id)) continue;
    const detailResponse = await fetchImpl(
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date&metadataHeaders=Message-ID`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    if (!detailResponse.ok) continue;
    const detail = await detailResponse.json();
    const message = detail.messages?.[0];
    const headers = Object.fromEntries((message?.payload?.headers || []).map(header => [header.name.toLowerCase(), header.value]));
    const from = parseFrom(headers.from || '');
    const threadId = `thread_${item.id}`;
    const preview = message?.snippet || headers.subject || 'Gmail message';
    const now = new Date().toISOString();
    await store.upsert('threads', {
      id: threadId,
      channel: 'gmail',
      subject: headers.subject || 'Gmail inquiry',
      counterpartName: from.name,
      counterpartEmail: from.email,
      externalId: item.id,
      listingId: '',
      status: 'open',
      preview,
      rfcMessageId: headers['message-id'] || '',
      demo: false,
      createdAt: now,
      updatedAt: now,
    });
    await store.upsert('messages', {
      id: `msg_${message?.id || item.id}`,
      threadId,
      direction: 'in',
      body: preview,
      at: now,
      actor: from.name || from.email || 'Gmail',
      externalId: message?.id || '',
      delivery: 'received',
      demo: false,
    });
    imported += 1;
  }
  return { imported };
}

function parseFrom(value) {
  const match = String(value).match(/^(.*)<([^>]+)>$/);
  if (!match) {
    const email = value.includes('@') ? value.trim() : '';
    return { name: value.trim() || 'Gmail', email };
  }
  return { name: match[1].replaceAll('"', '').trim() || match[2].trim(), email: match[2].trim() };
}

export async function gmailSend({ env, fetchImpl, secret, thread, body }) {
  if (!thread.externalId) throw httpError(409, 'This sample thread is not a real Gmail conversation.');
  if (!thread.counterpartEmail) throw httpError(409, 'This conversation has no reply address.');
  const token = await refreshAccessToken({ env, fetchImpl, secret });
  const to = headerValue(thread.counterpartEmail, 'Reply address');
  const subject = headerValue(thread.subject || 'Room inquiry', 'Subject');
  const replySubject = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
  const messageId = thread.rfcMessageId ? headerValue(thread.rfcMessageId, 'Message id') : '';
  const raw = [
    `To: ${to}`,
    `Subject: ${replySubject}`,
    messageId ? `In-Reply-To: ${messageId}` : '',
    messageId ? `References: ${messageId}` : '',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].filter(line => line !== '').join('\r\n');
  const response = await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(raw).toString('base64url'), threadId: thread.externalId }),
  });
  if (!response.ok) throw httpError(502, 'Gmail did not send the reply. It was not marked sent.');
  return response.json().catch(() => ({}));
}

export async function gmailSendNew({ env, fetchImpl, secret, to, subject, body }) {
  const token = await refreshAccessToken({ env, fetchImpl, secret });
  const raw = [
    `To: ${headerValue(to, 'Reply address')}`,
    `Subject: ${headerValue(subject, 'Subject')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');
  const response = await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(raw).toString('base64url') }),
  });
  if (!response.ok) throw httpError(502, 'Gmail did not send the reply. It was not marked sent.');
  return response.json().catch(() => ({}));
}

async function driveJson(fetchImpl, token, url, body) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw httpError(502, 'Google Drive did not create the folder.');
  return response.json();
}

export async function driveProvision({ env, fetchImpl, store, secret, properties }) {
  const token = await refreshAccessToken({ env, fetchImpl, secret });
  let rootId = secret.rootFolderId;
  if (!rootId) {
    const root = await driveJson(fetchImpl, token, 'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
      name: 'Amazing Grace Home Living PMS',
      mimeType: 'application/vnd.google-apps.folder',
    });
    rootId = root.id;
    secret.rootFolderId = rootId;
    await store.upsert('secrets', { ...secret, updatedAt: new Date().toISOString() });
  }
  const linked = [];
  for (const property of properties) {
    if (property.drive?.rootId) {
      linked.push(property);
      continue;
    }
    const folder = await driveJson(fetchImpl, token, 'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
      name: `${property.name} — ${property.address}`.slice(0, 120),
      mimeType: 'application/vnd.google-apps.folder',
      parents: [rootId],
    });
    const children = {};
    for (const name of ['Leases', 'Applications', 'Photos']) {
      const child = await driveJson(fetchImpl, token, 'https://www.googleapis.com/drive/v3/files?fields=id', {
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [folder.id],
      });
      children[name.toLowerCase()] = child.id;
    }
    const updated = {
      ...property,
      drive: { rootId: folder.id, webViewLink: folder.webViewLink || '', ...children },
      updatedAt: new Date().toISOString(),
    };
    await store.upsert('properties', updated);
    linked.push(updated);
  }
  return { rootFolderId: rootId, properties: linked.length };
}

export async function driveUploadFromUrl({ env, fetchImpl, lookup, secret, property, kind, name, sourceUrl }) {
  await assertPublicHttpsUrl(sourceUrl, lookup);
  const token = await refreshAccessToken({ env, fetchImpl, secret });
  const download = await fetchImpl(sourceUrl, { redirect: 'error' });
  if (!download.ok) throw httpError(400, 'That file could not be downloaded.');
  const type = download.headers.get('content-type') || '';
  const allowed = kind === 'photo'
    ? ['image/jpeg', 'image/png', 'image/webp']
    : ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (!allowed.some(item => type.startsWith(item))) throw httpError(400, 'That file type is not allowed.');
  const bytes = Buffer.from(await download.arrayBuffer());
  if (bytes.length > 6_000_000) throw httpError(400, 'That file is too large.');
  const parent = property.drive?.[kind === 'lease' ? 'leases' : kind === 'application' ? 'applications' : kind === 'photo' ? 'photos' : 'rootId'] || property.drive?.rootId;
  if (!parent) throw httpError(409, 'Create the Drive folders for this property first.');
  const boundary = 'pms_drive_boundary';
  const meta = JSON.stringify({ name: name.slice(0, 180), parents: [parent] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const response = await fetchImpl('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!response.ok) throw httpError(502, 'Google Drive did not store the file.');
  return response.json();
}
