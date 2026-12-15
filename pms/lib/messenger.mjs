import { createHmac } from 'node:crypto';
import { safeEqual } from './auth.mjs';
import { httpError } from './errors.mjs';

export function verifyChallenge(query, env) {
  if (!env.META_VERIFY_TOKEN) throw httpError(503, 'Messenger webhook is not configured.');
  if (query['hub.mode'] === 'subscribe' && safeEqual(query['hub.verify_token'] || '', env.META_VERIFY_TOKEN)) {
    return query['hub.challenge'] || '';
  }
  throw httpError(403, 'Messenger verification failed.');
}

export function verifySignature(rawBody, header, env) {
  if (!env.META_APP_SECRET) throw httpError(503, 'Messenger webhook is not configured.');
  const expected = `sha256=${createHmac('sha256', env.META_APP_SECRET).update(rawBody || '').digest('hex')}`;
  if (!header || !safeEqual(header, expected)) throw httpError(401, 'Messenger signature was rejected.');
}

export async function ingestMessenger(store, payload) {
  let created = 0;
  const threads = await store.list('threads', 500);
  const messages = await store.list('messages', 500);
  for (const entry of payload?.entry || []) {
    for (const event of entry.messaging || []) {
      if (event.message?.is_echo || !event.message?.text || !event.sender?.id) continue;
      if (messages.some(message => message.externalId && message.externalId === event.message.mid)) continue;
      const now = new Date().toISOString();
      let thread = threads.find(item => item.channel === 'messenger' && item.externalId === event.sender.id && item.demo !== true);
      if (!thread) {
        thread = {
          id: `thread_msgr_${event.sender.id}`,
          channel: 'messenger',
          subject: 'Messenger conversation',
          counterpartName: 'Messenger guest',
          counterpartEmail: '',
          externalId: event.sender.id,
          listingId: '',
          status: 'open',
          preview: event.message.text.slice(0, 240),
          rfcMessageId: '',
          demo: false,
          createdAt: now,
          updatedAt: now,
        };
        threads.push(thread);
      } else {
        thread.preview = event.message.text.slice(0, 240);
        thread.updatedAt = now;
        thread.status = 'open';
      }
      await store.upsert('threads', thread);
      await store.upsert('messages', {
        id: `msg_${event.message.mid || `${event.sender.id}_${event.timestamp || Date.now()}`}`,
        threadId: thread.id,
        direction: 'in',
        body: String(event.message.text).slice(0, 5000),
        at: now,
        actor: 'Messenger guest',
        externalId: event.message.mid || '',
        delivery: 'received',
        demo: false,
      });
      created += 1;
    }
  }
  return { created };
}

export async function sendMessenger({ env, fetchImpl, thread, body }) {
  if (!env.META_PAGE_ACCESS_TOKEN) throw httpError(409, 'Messenger is not connected. The reply was not sent.');
  if (!thread.externalId) throw httpError(409, 'This sample thread is not a real Messenger conversation.');
  const response = await fetchImpl('https://graph.facebook.com/v21.0/me/messages', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.META_PAGE_ACCESS_TOKEN}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      recipient: { id: thread.externalId },
      message: { text: body },
      messaging_type: 'RESPONSE',
    }),
  });
  if (!response.ok) throw httpError(502, 'Messenger did not accept the reply. It was not marked sent.');
  return response.json().catch(() => ({}));
}
