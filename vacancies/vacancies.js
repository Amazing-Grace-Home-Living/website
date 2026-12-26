const list = document.querySelector('#vacancy-list');
const form = document.querySelector('#vacancy-form');
const select = document.querySelector('#inquiry-listing');
const status = document.querySelector('#inquiry-status');
const submit = form.querySelector('button[type="submit"]');
let intakeEnabled = false;
let submitting = false;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

function money(cents) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((Number(cents) || 0) / 100);
}

function showEmpty(message) {
  list.innerHTML = `<p>${esc(message)} <a class="text-link" href="/listings/#availability">See Rooms and inquiry information</a>.</p>`;
}

let listings = [];
try {
  const response = await fetch('/api/pms/public/vacancies');
  if (!response.ok) throw new Error('unavailable');
  const payload = await response.json();
  if (!payload || typeof payload.configured !== 'boolean' || !Array.isArray(payload.listings)) throw new Error('unavailable');
  listings = payload.listings;
  if (!listings.every(listing => listing && typeof listing.id === 'string' && typeof listing.title === 'string')) throw new Error('unavailable');
  if (!payload.configured) {
    showEmpty('The vacancy board is not connected yet.');
  } else if (!listings.length) {
    showEmpty('No rooms are marked published right now.');
  } else {
    list.innerHTML = listings.map(listing => `<article class="vacancy" id="${esc(listing.id)}">
      <h2>${esc(listing.title)}</h2>
      <p>${esc(listing.address)}, ${esc(listing.city)} ${esc(listing.region || '')}</p>
      <p class="price">${esc(money(listing.rentCents))} <span>/ month</span></p>
      <p>${esc(listing.description || '')}</p>
      <div class="vacancy-photos">${(listing.photos || []).map(photo => `<img src="${esc(photo.url)}" alt="${esc(photo.alt)}">`).join('')}</div>
      <p><a class="text-link" href="#inquiry">Ask about this room</a></p>
    </article>`).join('');
    for (const listing of listings) {
      const option = document.createElement('option');
      option.value = listing.id;
      option.textContent = listing.title;
      select.append(option);
    }
    intakeEnabled = true;
    form.hidden = false;
    submit.disabled = false;
  }
} catch {
  showEmpty('The vacancy board is unavailable right now.');
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!intakeEnabled || submitting) return;
  submitting = true;
  submit.disabled = true;
  form.setAttribute('aria-busy', 'true');
  status.textContent = 'Sending inquiry…';
  try {
    const data = new FormData(form);
    const response = await fetch('/api/pms/public/inquiries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: data.get('name'),
        email: data.get('email'),
        phone: data.get('phone'),
        listingId: data.get('listingId'),
        message: data.get('message'),
        consent: data.get('consent') === 'on',
        company: data.get('company') || '',
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok !== true) {
      const detail = !response.ok && typeof payload?.error === 'string' ? `${payload.error} ` : '';
      throw new Error(`${detail}We could not confirm receipt. Your message is still here. Use the Rooms inquiry information instead.`);
    }
    form.reset();
    status.textContent = 'Inquiry received. The property office will follow up. This does not reserve a room.';
  } catch (error) {
    status.textContent = typeof error?.message === 'string' && error.message.includes('We could not confirm receipt.')
      ? error.message
      : 'We could not confirm receipt. Your message is still here. Use the Rooms inquiry information instead.';
  } finally {
    submitting = false;
    submit.disabled = !intakeEnabled;
    form.removeAttribute('aria-busy');
  }
});
