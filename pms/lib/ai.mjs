import { qwenConfig } from './config.mjs';
import { httpError } from './errors.mjs';

const DRAFT_RULE = 'You draft text for a property manager at Amazing Grace Home Living. A person reviews every draft before anything is sent or published. Use only the facts in the user message. Do not invent rent, fees, amenities, availability, addresses, or legal terms. Do not say that a message was sent or that a listing was posted. Write in plain English.';

export async function qwenChat({ env, fetchImpl, messages }) {
  const config = qwenConfig(env);
  const headers = { 'content-type': 'application/json' };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
  let response;
  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: config.model, messages, temperature: 0.3 }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw httpError(503, 'Qwen is unreachable. The property office still works; write this yourself or try again when the model is up.');
  }
  if (!response.ok) {
    throw httpError(503, 'Qwen did not answer. The property office still works without it.');
  }
  const payload = await response.json().catch(() => null);
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw httpError(503, 'Qwen returned an empty draft. Nothing was changed.');
  }
  return text.trim();
}

export function parseTriage(text) {
  const match = String(text || '').match(/\{[\s\S]*\}/);
  if (!match) return { urgency: '', note: String(text || '').trim() };
  try {
    const data = JSON.parse(match[0]);
    const urgency = ['low', 'normal', 'urgent', 'emergency'].includes(data.urgency) ? data.urgency : '';
    const note = String(data.note || data.rationale || '').trim() || String(text).trim();
    return { urgency, note: note.slice(0, 2000) };
  } catch {
    return { urgency: '', note: String(text || '').trim() };
  }
}

export async function draftListingDescription({ env, fetchImpl, listing, unit, property }) {
  const facts = {
    title: listing.title,
    description: listing.description,
    rentCents: listing.rentCents,
    status: listing.status,
    availableOn: listing.availableOn,
    address: property?.address,
    city: property?.city,
    region: property?.region,
    amenities: unit?.amenities || [],
    unitNotes: unit?.notes || '',
    photos: (listing.photos || []).map(photo => photo.alt),
  };
  return qwenChat({
    env,
    fetchImpl,
    messages: [
      { role: 'system', content: DRAFT_RULE },
      { role: 'user', content: `Draft a listing description from these facts. Keep the published rent and terms. Facts:\n${JSON.stringify(facts)}` },
    ],
  });
}

export async function draftReply({ env, fetchImpl, thread, messages }) {
  const transcript = messages.map(message => `${message.direction === 'out' ? 'Staff' : 'Guest'}: ${message.body}`).join('\n');
  return qwenChat({
    env,
    fetchImpl,
    messages: [
      { role: 'system', content: `${DRAFT_RULE} Draft a reply the manager can edit. Do not promise a room is reserved.` },
      { role: 'user', content: `Channel: ${thread.channel}. Subject: ${thread.subject}. Guest: ${thread.counterpartName}.\n${transcript}` },
    ],
  });
}

export async function summarizeApplication({ env, fetchImpl, applicant, listing }) {
  return qwenChat({
    env,
    fetchImpl,
    messages: [
      { role: 'system', content: `${DRAFT_RULE} Summarize the application for the manager. Do not approve or decline it.` },
      { role: 'user', content: JSON.stringify({
        name: applicant.name,
        status: applicant.status,
        notes: applicant.notes,
        appliedAt: applicant.appliedAt,
        listing: listing?.title || '',
        rentCents: listing?.rentCents || null,
      }) },
    ],
  });
}

export async function triageMaintenance({ env, fetchImpl, request }) {
  const text = await qwenChat({
    env,
    fetchImpl,
    messages: [
      { role: 'system', content: `${DRAFT_RULE} Reply with JSON only: {"urgency":"low|normal|urgent|emergency","note":"why"}. Urgency is a suggestion.` },
      { role: 'user', content: JSON.stringify({ title: request.title, description: request.description, status: request.status }) },
    ],
  });
  return { raw: text, ...parseTriage(text) };
}

export async function answerPortfolio({ env, fetchImpl, question, snapshot }) {
  return qwenChat({
    env,
    fetchImpl,
    messages: [
      { role: 'system', content: `${DRAFT_RULE} Answer the manager's question about this portfolio snapshot. If a fact is missing, say so.` },
      { role: 'user', content: `Question: ${question}\nPortfolio:\n${JSON.stringify(snapshot).slice(0, 12000)}` },
    ],
  });
}
