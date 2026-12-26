import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const source = await readFile(new URL('../vacancies/vacancies.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../vacancies/index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../vacancies/vacancies.css', import.meta.url), 'utf8');
const listing = { id: 'synthetic-room', title: 'Synthetic room', address: 'Example', city: 'Test', rentCents: 97500, photos: [] };
const response = (payload, ok = true) => ({ ok, json: async () => payload });
const htmlFallback = { ok: true, json: async () => { throw new SyntaxError('HTML'); } };

async function setup(get, post = () => response({ ok: true })) {
  const button = { disabled: true };
  const status = { textContent: '' };
  const list = { innerHTML: '' };
  const select = { options: [], append(option) { this.options.push(option); } };
  const attributes = new Map();
  const form = {
    hidden: true, resets: 0, text: 'Synthetic inquiry',
    querySelector() { return button; },
    setAttribute(k, v) { attributes.set(k, v); },
    removeAttribute(k) { attributes.delete(k); },
    addEventListener(type, listener) { assert.equal(type, 'submit'); this.submit = listener; },
    reset() { this.resets++; this.text = ''; },
  };
  let posts = 0;
  const document = {
    querySelector(selector) { return ({ '#vacancy-list': list, '#vacancy-form': form, '#inquiry-listing': select, '#inquiry-status': status })[selector]; },
    createElement() { return {}; }
  };
  class FormData { constructor(f) { this.form = f; } get(k) { return k === 'message' ? this.form.text : ''; } }
  const fetch = async (url, opts) => {
    if (url === '/api/pms/public/vacancies') return get();
    assert.equal(url, '/api/pms/public/inquiries');
    assert.equal(opts.method, 'POST');
    posts++;
    assert.equal(JSON.parse(opts.body).message, 'Synthetic inquiry');
    return post();
  };
  const AsyncFunction = Object.getPrototypeOf(async function() {}).constructor;
  await new AsyncFunction('document', 'FormData', 'fetch', source)(document, FormData, fetch);
  return { form, button, status, list, select, attributes, posts: () => posts };
}
const click = env => env.form.submit({ preventDefault() {} });

test('initial markup is hidden and disabled even before JavaScript', () => {
  assert.match(html, /<form id="vacancy-form" hidden>/);
  assert.match(html, /<button type="submit" disabled>/);
  assert.match(html, /href="\/listings\/#availability"/);
  assert.match(css, /form\[hidden\]\s*\{\s*display:\s*none/);
});
for (const [name, get, message] of [
  ['404', () => response({}, false), /unavailable/],
  ['malformed HTML', () => htmlFallback, /unavailable/],
  ['empty JSON', () => response({}), /unavailable/],
  ['disconnected', () => response({ configured: false, listings: [listing] }), /not connected/],
  ['configured empty', () => response({ configured: true, listings: [] }), /No rooms are marked published/],
  ['network failure', () => { throw new Error('offline'); }, /unavailable/],
]) test(`GET ${name} keeps inquiry disabled and supplies fallback`, async () => {
  const env = await setup(get);
  assert.equal(env.form.hidden, true);
  assert.equal(env.button.disabled, true);
  assert.match(env.list.innerHTML, message);
  assert.match(env.list.innerHTML, /\/listings\/#availability/);
  await click(env);
  assert.equal(env.posts(), 0);
});
const connected = () => response({ configured: true, listings: [listing] });
for (const [name, post] of [
  ['200 HTML', () => htmlFallback],
  ['200 empty JSON', () => response({})],
  ['200 ok false', () => response({ ok: false })],
  ['500 JSON', () => response({ error: 'Unavailable' }, false)],
  ['network failure', () => { throw new Error('Network'); }],
]) test(`POST ${name} preserves text without claiming receipt or retrying`, async () => {
  const env = await setup(connected, post);
  assert.equal(env.form.hidden, false);
  assert.equal(env.button.disabled, false);
  await click(env);
  assert.equal(env.posts(), 1);
  assert.equal(env.form.resets, 0);
  assert.equal(env.form.text, 'Synthetic inquiry');
  assert.match(env.status.textContent, /could not confirm receipt/);
  assert.doesNotMatch(env.status.textContent, /Inquiry received/);
  assert.equal(env.button.disabled, false);
});
test('confirmed receipt resets once; double submission during pending is blocked', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const env = await setup(connected, () => gate);
  const first = click(env);
  assert.equal(env.button.disabled, true);
  await click(env);
  assert.equal(env.posts(), 1);
  release(response({ ok: true }));
  await first;
  assert.equal(env.form.resets, 1);
  assert.match(env.status.textContent, /Inquiry received/);
  assert.equal(env.button.disabled, false);
  assert.equal(env.attributes.has('aria-busy'), false);
});
