// Static-host inquiry: the visitor's email app sends the message.
// No submission is stored on Vercel, Cloudflare, or this page.
const ADDRESS = 'info@amazinggracehl.org';

const field = (data, name) => String(data.get(name) || '').trim();

for (const form of document.querySelectorAll('[data-availability-inquiry]')) {
  const status = form.querySelector('[data-inquiry-status]');
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const body = [
      'Room availability inquiry',
      '',
      `Name: ${field(data, 'name')}`,
      `Email: ${field(data, 'email')}`,
      `Property: ${field(data, 'property')}`,
      `Timing: ${field(data, 'timing')}`,
      `Note: ${field(data, 'message') || '(none)'}`,
      '',
      'I understand availability is subject to confirmation and this inquiry does not reserve a room.',
      'Sent from the Amazing Grace Home Living website.',
    ].join('\n');
    window.location.href = `mailto:${ADDRESS}?subject=${encodeURIComponent('Room availability inquiry')}&body=${encodeURIComponent(body)}`;
    if (status) {
      status.textContent = 'Your email app should open with this inquiry addressed to info@amazinggracehl.org. If it does not, use the email link below.';
    }
  });
}
