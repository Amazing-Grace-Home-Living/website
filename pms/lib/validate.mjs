import { httpError } from './errors.mjs';

export const LISTING_STATUS = ['draft', 'published', 'rented'];
export const APPLICANT_STATUS = ['new', 'contacted', 'screening', 'approved', 'declined', 'withdrawn'];
export const MAINTENANCE_STATUS = ['open', 'in_progress', 'waiting', 'closed'];
export const URGENCY = ['low', 'normal', 'urgent', 'emergency'];
export const UNIT_STATUS = ['vacant', 'occupied', 'unavailable'];
export const PAYMENT_STATUS = ['due', 'paid', 'waived'];
export const PAYMENT_METHOD = ['cash', 'check', 'zelle', 'money_order', 'other'];
export const POST_CHANNELS = ['marketplace', 'zillow'];
export const POST_STATUS = ['not_posted', 'pack_ready', 'posted', 'removed'];
export const DOCUMENT_KINDS = ['lease', 'application', 'photo', 'other'];

const LISTING_STATUS_SET = LISTING_STATUS;

/**
 * Published is the only status that can appear on the public vacancy board.
 * @param {'draft'|'published'|'rented'} status
 */
export function isPublishedStatus(status) {
  switch (status) {
    case 'published':
      return true;
    case 'draft':
    case 'rented':
      return false;
    default: {
      const neverStatus = status;
      throw httpError(400, `Unknown listing status: ${String(neverStatus)}`);
    }
  }
}

export function assertEnum(value, allowed, label) {
  if (!allowed.includes(value)) throw httpError(400, `${label} is invalid.`);
  return value;
}

export function requiredText(value, label, max) {
  const text = cleanText(value, label, max);
  if (!text) throw httpError(400, `${label} is required.`);
  return text;
}

export function optionalText(value, label, max) {
  if (value == null || String(value).trim() === '') return '';
  return cleanText(value, label, max);
}

function cleanText(value, label, max) {
  const text = String(value ?? '').trim();
  if (text.length > max) throw httpError(400, `${label} is too long.`);
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) throw httpError(400, `${label} has invalid characters.`);
  return text;
}

export function isEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function requireEmail(value, label = 'Email') {
  const email = String(value || '').trim().toLowerCase();
  if (!isEmail(email)) throw httpError(400, `${label} is invalid.`);
  if (/[\r\n]/.test(email)) throw httpError(400, `${label} is invalid.`);
  return email;
}

export function cents(value, label) {
  if (!Number.isInteger(value) || value < 0 || value > 10_000_000) throw httpError(400, `${label} is invalid.`);
  return value;
}

export function optionalCents(value, label) {
  if (value == null || value === '') return 0;
  return cents(value, label);
}

export function dateOnly(value, label) {
  const text = requiredText(value, label, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw httpError(400, `${label} must be YYYY-MM-DD.`);
  return text;
}

export function optionalDate(value, label) {
  if (value == null || String(value).trim() === '') return '';
  return dateOnly(value, label);
}

export function photoList(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 24) throw httpError(400, 'Photos are invalid.');
  return value.map(photo => ({
    url: siteOrHttpsUrl(photo?.url),
    alt: requiredText(photo?.alt, 'Photo description', 200),
  }));
}

export function siteOrHttpsUrl(value) {
  const url = requiredText(value, 'Photo URL', 500);
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw httpError(400, 'Photo URL is invalid.');
  }
  if (parsed.protocol !== 'https:') throw httpError(400, 'Photo URL must be https or a site path.');
  return url;
}

export function stringList(value, label, maxItems, maxLength) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw httpError(400, `${label} is invalid.`);
  return value.map(item => requiredText(item, label, maxLength));
}

export function listingStatus(value) {
  const status = assertEnum(value, LISTING_STATUS_SET, 'Listing status');
  isPublishedStatus(status);
  return status;
}

export function headerValue(value, label) {
  const text = requiredText(value, label, 300);
  if (/[\r\n]/.test(text)) throw httpError(400, `${label} is invalid.`);
  return text;
}
