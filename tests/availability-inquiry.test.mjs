import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../src/availability-inquiry.js', import.meta.url), 'utf8');
const properties = [
  ['tampa', '926 E Poinsettia Ave, Tampa'],
  ['clearwater', '118 S San Remo Ave, Clearwater'],
  ['largo-1142', '1142 · Largo (upcoming)'],
  ['largo', '1144 · Largo'],
];
const emptyMailto = 'mailto:info@amazinggracehl.org?subject=Room%20availability%20inquiry';

function fixture({ valid = true, copyResult, includeLinks = true } = {}) {
  const values = { name: 'QA Example', email: 'qa@example.invalid', timing: 'As soon as possible', message: 'A & B\nCafé\rD\r\nE?bcc=other@example.invalid' };
  const location = { href: 'https://example.invalid/listings/#availability' };
  const calls = [];
  const listener = target => {
    const handlers = {};
    return Object.assign(target, {
      addEventListener(type, fn) { (handlers[type] ??= []).push(fn); },
      async fire(type, event = {}) { for (const fn of handlers[type] ?? []) await fn(event); },
    });
  };
  const property = { options: properties.map(([, value]) => ({ value })), value: '', focus() { calls.push('residence-focus'); } };
  const status = { textContent: '' };
  const copy = listener({ hidden: true });
  const fallback = { hidden: true };
  const draft = { value: '', focus() { calls.push('draft-focus'); }, select() { calls.push('draft-select'); } };
  const emailLink = { href: emptyMailto };
  const fields = { '[data-inquiry-status]': status, '[data-inquiry-copy]': copy, '[data-inquiry-draft]': fallback, '[data-inquiry-draft-text]': draft };
  const form = listener({
    querySelector: selector => fields[selector],
    closest: () => ({ querySelector: () => emailLink }),
    elements: { namedItem: name => name === 'property' ? property : null },
    reportValidity: () => valid && Boolean(property.value),
  });
  const links = new Map([...properties.map(([slug]) => slug), 'unknown'].map(slug => [slug, listener({ dataset: { inquiryProperty: slug } })]));
  const document = { querySelectorAll: selector => selector === '[data-availability-inquiry]' ? [form] : includeLinks ? [...links.values()] : [] };
  const clipboard = { async writeText(text) { calls.push(text); if (copyResult) return copyResult(text); } };
  runInNewContext(script, {
    document, window: { location }, navigator: { clipboard },
    requestAnimationFrame: fn => fn(),
    FormData: class { get(name) { return name === 'property' ? property.value : values[name]; } },
  });
  const click = (slug, extra = {}) => links.get(slug).fire('click', { button: 0, ...extra });
  return { values, location, calls, property, status, copy, fallback, draft, emailLink, form, click };
}

test('all four distinct property CTAs preselect exactly one known option and preserve draft fields', async () => {
  const f = fixture();
  assert.equal(f.property.value, '');
  for (const [slug, value] of properties) {
    await f.click(slug);
    assert.equal(f.property.value, value);
    assert.equal(f.calls.at(-1), 'residence-focus');
    assert.equal(f.values.name, 'QA Example');
  }
  assert.match(f.values.message, /Café/);
  assert.equal(f.emailLink.href, emptyMailto);
  await f.click('unknown');
  assert.equal(f.property.value, properties.at(-1)[1]);
  await f.click('tampa', { ctrlKey: true });
  await f.click('tampa', { metaKey: true });
  await f.click('tampa', { button: 1 });
  assert.equal(f.property.value, properties.at(-1)[1]);
});

test('valid mailto uses fixed recipient and subject with CRLF, exact residence and encoded body', async () => {
  const f = fixture();
  await f.click('largo');
  let prevented = false;
  await f.form.fire('submit', { preventDefault() { prevented = true; } });
  const uri = f.location.href;
  assert.ok(prevented);
  assert.equal(f.emailLink.href, uri);
  assert.match(uri, /^mailto:info@amazinggracehl\.org\?subject=Room%20availability%20inquiry&body=/);
  assert.doesNotMatch(uri, /(?<!%0D)%0A/);
  const received = new URL(uri);
  assert.equal([...received.searchParams.keys()].join(','), 'subject,body');
  assert.equal(received.searchParams.get('subject'), 'Room availability inquiry');
  assert.match(received.searchParams.get('body'), /Property: 1144 · Largo\r\nTiming:/);
  assert.match(received.searchParams.get('body'), /A & B\r\nCafé\r\nD\r\nE\?bcc=/);
  assert.match(f.status.textContent, /Nothing has been sent/);
  await f.click('largo-1142');
  assert.equal(f.emailLink.href, emptyMailto);
  assert.equal(f.status.textContent, '');
});

test('generic/FAQ interaction leaves residence blank and invalid form never opens or copies', async () => {
  const f = fixture({ includeLinks: false });
  assert.equal(f.property.value, '');
  const original = f.location.href;
  await f.form.fire('submit', { preventDefault() {} });
  await f.copy.fire('click');
  assert.equal(f.location.href, original);
  assert.equal(f.calls.length, 0);
  assert.equal(f.status.textContent, '');
});

test('copy uses same text and leaves navigation alone', async () => {
  const f = fixture();
  assert.equal(f.copy.hidden, false);
  await f.click('largo-1142');
  const original = f.location.href;
  await f.copy.fire('click');
  assert.equal(f.location.href, original);
  const text = f.calls.at(-1);
  assert.ok(text.startsWith('To: info@amazinggracehl.org\r\nSubject: Room availability inquiry\r\n\r\n'));
  assert.match(text, /Property: 1142 · Largo \(upcoming\)/);
  assert.equal(text.split('\r\n\r\n').slice(1).join('\r\n\r\n'), new URL(f.emailLink.href).searchParams.get('body'));
  assert.equal(f.fallback.hidden, true);
  assert.match(f.status.textContent, /Inquiry copied/);
});

test('clipboard rejection presents selectable draft, no false success; editing clears it', async () => {
  const f = fixture({ copyResult: () => { throw Error('no permission'); } });
  await f.click('clearwater');
  await f.copy.fire('click');
  assert.equal(f.fallback.hidden, false);
  assert.match(f.draft.value, /Property: 118 S San Remo Ave, Clearwater/);
  assert.deepEqual(f.calls.slice(-2), ['draft-focus', 'draft-select']);
  assert.match(f.status.textContent, /Could not copy automatically/);
  await f.form.fire('input');
  assert.equal(f.fallback.hidden, true);
  assert.equal(f.draft.value, '');
  assert.equal(f.emailLink.href, emptyMailto);
});

test('a delayed rejected copy cannot expose a stale draft after editing', async () => {
  let reject;
  const f = fixture({ copyResult: () => new Promise((_, r) => { reject = r; }) });
  await f.click('largo');
  const pending = f.copy.fire('click');
  await f.click('largo-1142');
  reject(new Error('denied'));
  await pending;
  assert.equal(f.fallback.hidden, true);
  assert.equal(f.draft.value, '');
  assert.equal(f.status.textContent, '');
});
