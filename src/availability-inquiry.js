// Static-host inquiry: the visitor's email app sends the message.
// No submission is stored on Vercel, Cloudflare, or this page.
const ADDRESS = 'info@amazinggracehl.org';
const SUBJECT = 'Room availability inquiry';
const EMPTY_MAILTO = `mailto:${ADDRESS}?subject=${encodeURIComponent(SUBJECT)}`;
const PROPERTY_VALUES = new Map([
  ['tampa', '926 E Poinsettia Ave, Tampa'],
  ['clearwater', '118 S San Remo Ave, Clearwater'],
  ['largo-1142', '1142 · Largo (upcoming)'],
  ['largo', '1144 · Largo'],
]);

const field = (data, name) => String(data.get(name) || '').trim();
const crlf = text => text.replace(/\r\n|\r|\n/g, '\r\n');

function inquiryBody(form) {
  const data = new FormData(form);
  return crlf([
    SUBJECT,
    '',
    `Name: ${field(data, 'name')}`,
    `Email: ${field(data, 'email')}`,
    `Property: ${field(data, 'property')}`,
    `Timing: ${field(data, 'timing')}`,
    `Note: ${field(data, 'message') || '(none)'}`,
    '',
    'I understand availability is subject to confirmation and this inquiry does not reserve a room.',
    'Prepared on the Amazing Grace Home Living website.',
  ].join('\n'));
}

for (const form of document.querySelectorAll('[data-availability-inquiry]')) {
  const status = form.querySelector('[data-inquiry-status]');
  const copy = form.querySelector('[data-inquiry-copy]');
  const fallback = form.querySelector('[data-inquiry-draft]');
  const draft = form.querySelector('[data-inquiry-draft-text]');
  const emailLink = form.closest('.inquiry')?.querySelector('[data-inquiry-email-link]');
  const property = form.elements.namedItem('property');
  let revision = 0;

  const invalidateDraft = () => {
    revision += 1;
    if (emailLink) emailLink.href = EMPTY_MAILTO;
    if (fallback) fallback.hidden = true;
    if (draft) draft.value = '';
    if (status) status.textContent = '';
  };
  form.addEventListener('input', invalidateDraft);
  form.addEventListener('change', invalidateDraft);
  form.addEventListener('reset', invalidateDraft);

  // Keep ordinary anchor navigation and differentiate the four exact listings.
  // A generic #availability or an open-in-new-tab action has no property hint.
  if (property) {
    for (const link of document.querySelectorAll('[data-inquiry-property]')) {
      link.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 ||
            event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const value = PROPERTY_VALUES.get(link.dataset.inquiryProperty);
        if (!value || !Array.from(property.options).some(option => option.value === value)) return;
        property.value = value;
        invalidateDraft();
        requestAnimationFrame(() => property.focus());
      });
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const mailto = `${EMPTY_MAILTO}&body=${encodeURIComponent(inquiryBody(form))}`;
    if (emailLink) emailLink.href = mailto;
    if (status) {
      status.textContent = 'Your email app should open with the inquiry. Nothing has been sent by this website. If it does not open, use Copy inquiry or the email link below.';
    }
    window.location.href = mailto;
  });

  if (copy && fallback && draft) {
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      if (!form.reportValidity()) return;
      const currentRevision = ++revision;
      const body = inquiryBody(form);
      const text = `To: ${ADDRESS}\r\nSubject: ${SUBJECT}\r\n\r\n${body}`;
      if (emailLink) emailLink.href = `${EMPTY_MAILTO}&body=${encodeURIComponent(body)}`;
      fallback.hidden = true;
      draft.value = '';
      if (status) status.textContent = 'Preparing inquiry…';
      try {
        await navigator.clipboard.writeText(text);
        if (currentRevision !== revision) return;
        if (status) status.textContent = 'Inquiry copied. Paste it into your email or webmail and send it yourself.';
      } catch {
        if (currentRevision !== revision) return;
        draft.value = text;
        fallback.hidden = false;
        if (status) status.textContent = 'Could not copy automatically. Select and copy the draft below into your email or webmail.';
        draft.focus();
        draft.select();
      }
    });
  }
}
