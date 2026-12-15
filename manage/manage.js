const VIEWS = ['dashboard', 'properties', 'listings', 'applicants', 'residents', 'rent', 'maintenance', 'inbox', 'settings'];
const state = { user: null, config: null, view: 'dashboard', id: '', data: null, error: '', notice: '', draft: null, reply: '' };

const appRoot = document.querySelector('#app');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

function money(cents) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((Number(cents) || 0) / 100);
}

function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { view: VIEWS.includes(parts[0]) ? parts[0] : 'dashboard', id: parts[1] ? decodeURIComponent(parts[1]) : '' };
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body != null) {
    headers['content-type'] = 'application/json';
    headers['x-pms-request'] = '1';
  }
  const response = await fetch(path, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers,
    body: options.body == null ? undefined : JSON.stringify(options.body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function navLinks() {
  const items = [
    ['dashboard', 'Dashboard'], ['properties', 'Properties'], ['listings', 'Listings'],
    ['applicants', 'Applicants'], ['residents', 'Residents'], ['rent', 'Rent'],
    ['maintenance', 'Requests'], ['inbox', 'Inbox'], ['settings', 'Settings'],
  ];
  return items.map(([view, label]) => `<a href="#/${view}" ${state.view === view ? 'aria-current="page"' : ''}>${label}</a>`).join('');
}

function shell(content) {
  return `<a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <a class="brand" href="/" aria-label="Amazing Grace Home Living homepage"><img src="/assets/home/site-icon.webp" alt="" width="40" height="40">Property office</a>
    <p class="who">Signed in as ${esc(state.user.name || state.user.email)}</p>
    <nav class="nav" aria-label="Property office">${navLinks()}</nav>
    <div class="actions"><a class="ghost button" href="/vacancies/">Vacancy board</a><a class="ghost button" href="/listings/">Rooms page</a><button type="button" class="ghost" data-action="logout">Sign out</button></div>
  </header>
  <main id="main">
    ${state.error ? `<p class="alert" role="alert">${esc(state.error)}</p>` : ''}
    ${state.notice ? `<p class="notice" role="status">${esc(state.notice)}</p>` : ''}
    ${content}
  </main>
  <nav class="tabbar" aria-label="Mobile">
    <a href="#/dashboard" ${state.view === 'dashboard' ? 'aria-current="page"' : ''}>Home</a>
    <a href="#/inbox" ${state.view === 'inbox' ? 'aria-current="page"' : ''}>Inbox</a>
    <a href="#/rent" ${state.view === 'rent' ? 'aria-current="page"' : ''}>Rent</a>
    <a href="#/listings" ${state.view === 'listings' ? 'aria-current="page"' : ''}>Listings</a>
    <details class="more"><summary>More</summary><div class="more-links">${navLinks()}</div></details>
  </nav>`;
}

function signIn(message = '') {
  const params = new URLSearchParams(location.search);
  const auth = params.get('auth');
  const authMessage = {
    not_staff: 'That Google account is not on the staff allow list.',
    denied: 'Google sign-in was cancelled.',
    error: 'Google sign-in did not finish. Check the OAuth redirect URI and try again.',
  }[auth] || message;
  return `<div class="signin"><section class="signin-card">
    <p class="kicker">PROPERTY OFFICE</p>
    <h1>Staff sign-in</h1>
    <p>For Sheila Garcia and the other people on the staff allow list. Resident records stay behind this sign-in.</p>
    ${authMessage ? `<p class="alert" role="alert">${esc(authMessage)}</p>` : ''}
    ${state.config?.google ? '<a class="button" href="/api/pms/auth/google">Continue with Google</a>' : '<p class="help">Google sign-in needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Until then, use local sign-in on this computer only.</p>'}
    ${state.config?.devLogin ? `<form data-form="dev-login">
      <label for="staff-email">Staff email</label>
      <input id="staff-email" name="email" type="email" autocomplete="username" required>
      <label for="staff-secret">Local passphrase</label>
      <input id="staff-secret" name="secret" type="password" autocomplete="current-password" required>
      <button type="submit">Sign in on this computer</button>
      <p class="help">Local sign-in is off in production. It never replaces Google for the live site.</p>
    </form>` : '<p class="help">Local sign-in is turned off. Use Google, or ask the site owner to set the staff allow list and session secret.</p>'}
  </section></div>`;
}

function viewDashboard() {
  const data = state.data || {};
  return `<section data-testid="dashboard">
    <p class="kicker">TODAY</p><h1>Property office</h1>
    ${data.demo ? '<p class="banner" data-testid="demo-banner">Sample data is loaded. The staff training property, Demo Resident, Jordan Lee, and the sample inbox threads are not real and are not on the public site.</p>' : ''}
    ${data.database && data.database.ok === false ? '<p class="alert">The database is not connected. Set DATABASE_URL before relying on this portal in production.</p>' : ''}
    <div class="stats">
      <article class="stat"><span>Vacancies</span><strong data-testid="stat-vacancies">${esc(data.vacancies?.length || 0)}</strong></article>
      <article class="stat"><span>Overdue rent</span><strong data-testid="stat-overdue">${esc(data.overdue?.length || 0)}</strong></article>
      <article class="stat"><span>Open requests</span><strong data-testid="stat-requests">${esc(data.openMaintenance?.length || 0)}</strong></article>
    </div>
    <div class="grid two">
      <section>
        <h2>Published vacancies</h2>
        ${(data.vacancies || []).map(item => `<p><a href="#/listings/${esc(item.id)}">${esc(item.title)}</a> · ${esc(money(item.rentCents))}</p>`).join('') || '<p class="muted">No published vacancies.</p>'}
        <h2>Overdue</h2>
        ${(data.overdue || []).map(item => `<p class="overdue">${esc(item.tenantName)} · ${esc(money(item.amountCents))} · due ${esc(item.dueDate)}${item.demo ? ' · sample' : ''}</p>`).join('') || '<p class="muted">Nothing overdue.</p>'}
        <h2>Open requests</h2>
        ${(data.openMaintenance || []).map(item => `<p><a href="#/maintenance">${esc(item.title)}</a> · ${esc(item.urgency)}</p>`).join('') || '<p class="muted">No open requests.</p>'}
        ${data.demo ? '<button type="button" class="ghost" data-action="remove-demo">Remove sample data</button>' : ''}
      </section>
      <form data-form="ask">
        <h2>Ask Qwen</h2>
        <p class="help">Answers are drafts. Nothing is sent or published. The question and portfolio facts go to the configured Qwen server.</p>
        <label for="question">Question</label>
        <textarea id="question" name="question" required maxlength="2000"></textarea>
        <button type="submit">Ask</button>
        ${state.draft?.kind === 'ask' ? `<div class="card" data-testid="qwen-draft"><h3>Draft answer</h3><p>${esc(state.draft.text)}</p></div>` : ''}
      </form>
    </div>
  </section>`;
}

function viewProperties() {
  const properties = state.data?.properties || [];
  if (state.id && state.data?.property) {
    const property = state.data.property;
    return `<section><p class="kicker"><a href="#/properties">Properties</a></p><h1>${esc(property.name)}</h1>
      <p>${esc(property.address)}, ${esc(property.city)} ${esc(property.region)}</p>
      <p class="muted">${esc(property.notes || '')}</p>
      ${property.drive?.webViewLink ? `<p><a href="${esc(property.drive.webViewLink)}">Drive folder</a></p>` : ''}
      <div class="photos">${(state.data.units || []).flatMap(unit => unit.photos || []).map(photo => `<img src="${esc(photo.url)}" alt="${esc(photo.alt)}">`).join('')}</div>
      <h2>Units</h2>
      ${(state.data.units || []).map(unit => `<article class="card"><h3>${esc(unit.name)}</h3><p>${esc(money(unit.rentCents))} · ${esc(unit.status)}</p></article>`).join('') || '<p class="muted">No units yet.</p>'}
      <form data-form="unit"><h2>Add a unit</h2>
        <input type="hidden" name="propertyId" value="${esc(property.id)}">
        <label for="unit-name">Name</label><input id="unit-name" name="name" required maxlength="120">
        <label for="unit-rent">Monthly rent (dollars)</label><input id="unit-rent" name="rent" type="number" min="0" step="0.01" required>
        <button type="submit">Save unit</button>
      </form>
    </section>`;
  }
  return `<section><p class="kicker">PROPERTIES</p><h1>Properties and rooms</h1>
    ${properties.map(property => `<article class="card"><h2><a href="#/properties/${esc(property.id)}">${esc(property.name)}</a></h2><p>${esc(property.address)}, ${esc(property.city)}</p>${property.demo ? '<p class="badge">Sample</p>' : ''}</article>`).join('')}
    <form data-form="property"><h2>Add a property</h2>
      <label for="prop-name">Name</label><input id="prop-name" name="name" required maxlength="120">
      <label for="prop-address">Address</label><input id="prop-address" name="address" required maxlength="180">
      <label for="prop-city">City</label><input id="prop-city" name="city" required maxlength="80">
      <button type="submit">Save property</button>
    </form></section>`;
}

function viewListings() {
  if (state.id && state.data?.listing) return listingDetail();
  const listings = state.data?.listings || [];
  return `<section><p class="kicker">LISTINGS</p><h1>Listings</h1>
    <p class="help">Draft, published, or rented. Publishing here updates the vacancy board only. It does not post to Marketplace or Zillow, and it does not change the hand-edited rooms page.</p>
    ${listings.map(listing => `<article class="card"><h2><a href="#/listings/${esc(listing.id)}">${esc(listing.title)}</a></h2><p>${esc(money(listing.rentCents))} · <span class="badge">${esc(listing.status)}</span></p></article>`).join('')}
    <form data-form="listing"><h2>New draft</h2>
      <label for="list-title">Title</label><input id="list-title" name="title" required maxlength="180">
      <label for="list-property">Property id</label><input id="list-property" name="propertyId" required>
      <label for="list-rent">Monthly rent (dollars)</label><input id="list-rent" name="rent" type="number" min="0" step="0.01" required>
      <button type="submit">Save draft</button>
    </form></section>`;
}

function listingDetail() {
  const { listing, property } = state.data;
  const pack = state.pack || {};
  const zillow = state.zillow || {};
  return `<section>
    <p class="kicker"><a href="#/listings">Listings</a></p>
    <h1>${esc(listing.title)}</h1>
    <p><span class="badge">${esc(listing.status)}</span> ${esc(money(listing.rentCents))} per month</p>
    <p>${esc(property?.address || '')}, ${esc(property?.city || '')}</p>
    <div class="photos">${(listing.photos || []).map(photo => `<img src="${esc(photo.url)}" alt="${esc(photo.alt)}">`).join('')}</div>
    <h2>Description</h2>
    <p>${esc(listing.description || 'No description yet.')}</p>
    <div class="actions"><button type="button" data-action="qwen-listing">Draft description with Qwen</button>
      <button type="button" class="ghost" data-action="set-status" data-status="published">Mark published</button>
      <button type="button" class="ghost" data-action="set-status" data-status="rented">Mark rented</button>
      <button type="button" class="ghost" data-action="set-status" data-status="draft">Move to draft</button>
    </div>
    ${state.draft?.kind === 'listing' ? `<section class="card" data-testid="qwen-draft"><h2>Qwen draft</h2><p class="help">Nothing is published until you save this description. You can edit it first.</p>
      <label for="draft-text">Draft</label><textarea id="draft-text">${esc(state.draft.text)}</textarea>
      <div class="actions"><button type="button" data-action="save-description">Save description</button><button type="button" class="ghost" data-action="discard-draft">Discard</button></div></section>` : ''}
    <section class="card" id="marketplace" data-testid="marketplace-helper">
      <h2>Post to Marketplace</h2>
      <p>${esc(pack.note || '')}</p>
      <p><strong>Title.</strong> ${esc(pack.title || '')}</p>
      <p><strong>Price.</strong> ${esc(pack.priceLabel || '')}</p>
      <p><strong>Description.</strong> ${esc(pack.description || '')}</p>
      <div class="actions">
        <button type="button" data-action="copy" data-copy="title">Copy title</button>
        <button type="button" data-action="copy" data-copy="price">Copy price</button>
        <button type="button" data-action="copy" data-copy="description">Copy description</button>
        <button type="button" data-action="copy" data-copy="photos">Copy photo URLs</button>
        <a class="button" href="${esc(pack.deepLink || 'https://www.facebook.com/marketplace/create/rental')}" target="_blank" rel="noopener noreferrer">Open Marketplace rental form</a>
      </div>
      <div class="photos">${(pack.photos || []).map(photo => `<a href="${esc(photo.url)}"><img src="${esc(photo.url)}" alt="${esc(photo.alt)}"></a>`).join('')}</div>
      <p class="help">${esc(pack.catalogNote || '')} <a href="/api/pms/feeds/meta-catalog">Download the catalog CSV</a>.</p>
      ${channelForm('marketplace', pack.tracking)}
    </section>
    <section class="card" data-testid="zillow-helper">
      <h2>Zillow pack</h2>
      <p>${esc(zillow.note || '')}</p>
      <div class="actions">
        <a class="button" href="${esc(zillow.deepLink || 'https://www.zillow.com/rental-manager/')}" target="_blank" rel="noopener noreferrer">Open Zillow Rental Manager</a>
        <a class="ghost button" href="/api/pms/feeds/zillow">Download Zillow feed XML</a>
      </div>
      ${channelForm('zillow', zillow.tracking)}
    </section>
  </section>`;
}

function channelForm(channel, tracking = {}) {
  const label = channel === 'marketplace' ? 'Marketplace' : 'Zillow';
  return `<form data-form="channel">
    <input type="hidden" name="channel" value="${esc(channel)}">
    <label for="${esc(channel)}-status">${label} status</label>
    <select id="${esc(channel)}-status" name="status">
      ${['not_posted', 'pack_ready', 'posted', 'removed'].map(status => `<option ${tracking.status === status ? 'selected' : ''}>${status}</option>`).join('')}
    </select>
    <label for="${esc(channel)}-url">Live listing URL</label>
    <input id="${esc(channel)}-url" name="url" type="url" value="${esc(tracking.url || '')}" placeholder="https://">
    <button type="submit">Save ${esc(channel)} tracking</button>
  </form>`;
}

function viewApplicants() {
  const applicants = state.data?.applicants || [];
  const columns = ['new', 'contacted', 'screening', 'approved', 'declined', 'withdrawn'];
  return `<section><p class="kicker">APPLICATIONS</p><h1>Applicants</h1>
    <div class="board">${columns.map(status => `<section class="card"><h2>${esc(status)}</h2>${applicants.filter(item => item.status === status).map(item => `<article>
      <h3>${esc(item.name)}</h3><p>${esc(item.email)}</p><p class="muted">${esc(item.notes || '')}</p>
      ${item.aiSummary ? `<p>${esc(item.aiSummary)}</p>` : ''}
      <label for="status-${esc(item.id)}">Status</label>
      <select id="status-${esc(item.id)}" data-action="applicant-status" data-id="${esc(item.id)}">${columns.map(option => `<option ${option === item.status ? 'selected' : ''}>${option}</option>`).join('')}</select>
      <button type="button" data-action="summarize" data-id="${esc(item.id)}">Summarize with Qwen</button>
    </article>`).join('') || '<p class="muted">None</p>'}</section>`).join('')}</div>
    ${state.draft?.kind === 'applicant' ? `<section class="card" data-testid="qwen-draft"><h2>Summary draft</h2><p>${esc(state.draft.text)}</p><button type="button" data-action="save-summary" data-id="${esc(state.draft.entityId)}">Save summary</button></section>` : ''}
  </section>`;
}

function viewResidents() {
  const tenants = state.data?.tenants || [];
  return `<section><p class="kicker">RESIDENTS</p><h1>Tenants</h1>
    ${tenants.map(tenant => `<article class="card"><h2>${esc(tenant.name)}${tenant.demo ? ' · sample' : ''}</h2><p>${esc(tenant.email)} · ${esc(tenant.phone || '')}</p><p>Lease ${esc(tenant.leaseStart)} to ${esc(tenant.leaseEnd)} · ${esc(money(tenant.rentCents))}</p><p class="muted">${esc(tenant.notes || '')}</p></article>`).join('') || '<p class="muted">No residents yet.</p>'}
    <form data-form="tenant"><h2>Add a resident</h2>
      <label for="ten-name">Name</label><input id="ten-name" name="name" required>
      <label for="ten-email">Email</label><input id="ten-email" name="email" type="email" required>
      <label for="ten-unit">Unit id</label><input id="ten-unit" name="unitId" required>
      <label for="ten-start">Lease start</label><input id="ten-start" name="leaseStart" type="date" required>
      <label for="ten-end">Lease end</label><input id="ten-end" name="leaseEnd" type="date" required>
      <label for="ten-rent">Monthly rent (dollars)</label><input id="ten-rent" name="rent" type="number" min="0" step="0.01" required>
      <button type="submit">Save resident</button>
    </form></section>`;
}

function viewRent() {
  const payments = state.data?.payments || [];
  return `<section><p class="kicker">RENT</p><h1>Rent and payments</h1>
    <p class="help">Record payments the office already received. This does not charge a card or send a transfer.</p>
    ${payments.map(payment => `<article class="card"><h2 class="${payment.displayStatus === 'overdue' ? 'overdue' : ''}">${esc(payment.displayStatus)} · ${esc(money(payment.amountCents))}</h2>
      <p>Due ${esc(payment.dueDate)}${payment.paidAt ? ` · paid ${esc(payment.paidAt)} by ${esc(payment.method)}` : ''}</p>
      <p class="muted">${esc(payment.note || '')}</p>
      ${payment.status === 'paid' || payment.status === 'waived' ? '' : `<div class="row"><label for="method-${esc(payment.id)}">Method</label>
        <select id="method-${esc(payment.id)}">${['cash', 'check', 'zelle', 'money_order', 'other'].map(method => `<option>${method}</option>`).join('')}</select>
        <button type="button" data-action="record-payment" data-id="${esc(payment.id)}">Record payment</button></div>`}
    </article>`).join('') || '<p class="muted">No charges yet.</p>'}
    <form data-form="payment"><h2>Add a charge</h2>
      <label for="pay-tenant">Resident id</label><input id="pay-tenant" name="tenantId" required>
      <label for="pay-due">Due date</label><input id="pay-due" name="dueDate" type="date" required>
      <label for="pay-amount">Amount (dollars)</label><input id="pay-amount" name="amount" type="number" min="0" step="0.01" required>
      <button type="submit">Save charge</button>
    </form></section>`;
}

function viewMaintenance() {
  const requests = state.data?.requests || [];
  return `<section><p class="kicker">MAINTENANCE</p><h1>Requests</h1>
    ${requests.map(request => `<article class="card"><h2>${esc(request.title)}</h2><p>${esc(request.status)} · ${esc(request.urgency)}</p><p>${esc(request.description || '')}</p>
      ${request.aiNote ? `<p class="muted">${esc(request.aiNote)}</p>` : ''}
      <div class="actions"><button type="button" data-action="triage" data-id="${esc(request.id)}">Triage with Qwen</button>
        <button type="button" class="ghost" data-action="maintenance-status" data-id="${esc(request.id)}" data-status="in_progress">In progress</button>
        <button type="button" class="ghost" data-action="maintenance-status" data-id="${esc(request.id)}" data-status="closed">Close</button>
      </div></article>`).join('') || '<p class="muted">No requests.</p>'}
    ${state.draft?.kind === 'maintenance' ? `<section class="card" data-testid="qwen-draft"><h2>Triage draft</h2><p>Suggested urgency: ${esc(state.draft.urgency || 'not sure')}</p><p>${esc(state.draft.note || state.draft.text)}</p>
      ${state.draft.urgency ? `<button type="button" data-action="apply-urgency" data-id="${esc(state.draft.entityId)}" data-urgency="${esc(state.draft.urgency)}">Use this urgency</button>` : ''}</section>` : ''}
    <form data-form="maintenance"><h2>New request</h2>
      <label for="mnt-property">Property id</label><input id="mnt-property" name="propertyId" required>
      <label for="mnt-title">Title</label><input id="mnt-title" name="title" required>
      <label for="mnt-body">What happened</label><textarea id="mnt-body" name="description"></textarea>
      <button type="submit">Save request</button>
    </form></section>`;
}

function viewInbox() {
  if (state.id && state.data?.thread) {
    const { thread, messages } = state.data;
    return `<section data-testid="inbox"><p class="kicker"><a href="#/inbox">Inbox</a></p><h1>${esc(thread.subject)}</h1>
      <p><span class="badge">${esc(thread.channel)}</span> ${esc(thread.counterpartName)} ${thread.counterpartEmail ? `· ${esc(thread.counterpartEmail)}` : ''}</p>
      ${(messages || []).map(message => `<article class="message"><p class="muted">${esc(message.direction)} · ${esc(message.actor)} · ${esc(message.delivery || '')}</p><p>${esc(message.body)}</p></article>`).join('')}
      <label for="reply-body">Reply</label>
      <textarea id="reply-body">${esc(state.reply)}</textarea>
      <div class="actions"><button type="button" data-action="qwen-reply">Draft reply with Qwen</button><button type="button" data-action="send-reply">Send reply</button>
        ${thread.counterpartEmail ? `<button type="button" class="ghost" data-action="make-applicant">Create applicant</button>` : ''}</div>
      <p class="help">Send uses the text in the box. A draft is not sent until you click Send. ${thread.channel === 'site' ? 'Site inquiries are emailed only when Gmail is connected; otherwise the reply is saved here.' : ''}</p>
    </section>`;
  }
  const threads = state.data?.threads || [];
  return `<section data-testid="inbox"><p class="kicker">INBOX</p><h1>Inbox</h1>
    <div class="actions"><button type="button" data-action="sync-gmail">Sync Gmail</button></div>
    ${threads.map(thread => `<article class="card"><h2><a href="#/inbox/${esc(thread.id)}">${esc(thread.subject)}</a></h2><p><span class="badge">${esc(thread.channel)}</span> ${esc(thread.counterpartName)}</p><p>${esc(thread.preview || '')}</p></article>`).join('') || '<p class="muted">No conversations yet.</p>'}</section>`;
}

function viewSettings() {
  const settings = state.data?.settings || {};
  const line = (label, ok, detail) => `<p><strong>${esc(label)}.</strong> ${ok ? 'Connected' : 'Not connected'}${detail ? ` · ${esc(detail)}` : ''}</p>`;
  return `<section><p class="kicker">SETTINGS</p><h1>Connections</h1>
    ${line('Database', settings.database?.ok, settings.database?.mode)}
    ${line('Google sign-in', settings.googleSignIn?.configured, '')}
    ${line('Gmail', settings.gmail?.connected, settings.gmail?.email || '')}
    ${settings.gmail?.configured ? '<p><a class="button" href="/api/pms/integrations/gmail/start">Connect Gmail</a></p>' : '<p class="help">Gmail uses the same Google OAuth client, with Gmail read and send scopes. Replies wait for Send.</p>'}
    ${line('Google Drive', settings.drive?.connected, settings.drive?.email || '')}
    ${settings.drive?.configured ? '<p><a class="button" href="/api/pms/integrations/drive/start">Connect Drive</a></p>' : ''}
    ${settings.drive?.connected ? '<button type="button" data-action="provision-drive">Create property folders</button>' : '<p class="help">Drive folders are created only after a person connects Drive. Leases and photos can still be saved as links.</p>'}
    ${line('Messenger', settings.messenger?.configured, settings.messenger?.webhookPath || '')}
    <p class="help">${esc(settings.marketplace?.note || '')}</p>
    <p class="help">${esc(settings.zillow?.note || '')}</p>
    <h2>Qwen</h2>
    <p>Model ${esc(settings.qwen?.model || '')} at ${esc(settings.qwen?.baseUrl || '')}. ${settings.qwen?.keyConfigured ? 'API key is set.' : 'No API key is set.'}</p>
    <button type="button" data-action="qwen-test">Test Qwen</button>
    ${state.draft?.kind === 'qwen-test' ? `<p role="status">${esc(state.draft.text)}</p>` : ''}
    <h2>Recent audit</h2>
    ${(state.data?.audit || []).slice(0, 12).map(entry => `<p>${esc(entry.at)} · ${esc(entry.actor)} · ${esc(entry.summary)}</p>`).join('') || '<p class="muted">No audit entries yet.</p>'}
    <h2>AI drafts</h2>
    ${(state.data?.suggestions || []).slice(0, 8).map(entry => `<p>${esc(entry.kind)} · ${esc(entry.status)} · ${esc(String(entry.output || '').slice(0, 140))}</p>`).join('') || '<p class="muted">No AI drafts yet.</p>'}
  </section>`;
}

function renderView() {
  switch (state.view) {
    case 'dashboard': return viewDashboard();
    case 'properties': return viewProperties();
    case 'listings': return viewListings();
    case 'applicants': return viewApplicants();
    case 'residents': return viewResidents();
    case 'rent': return viewRent();
    case 'maintenance': return viewMaintenance();
    case 'inbox': return viewInbox();
    case 'settings': return viewSettings();
    default: {
      const unknown = state.view;
      void unknown;
      return viewDashboard();
    }
  }
}

function render() {
  appRoot.innerHTML = state.user ? shell(renderView()) : signIn(state.error);
}

async function load() {
  const route = parseHash();
  state.view = route.view;
  state.id = route.id;
  state.error = '';
  try {
    if (route.view === 'dashboard') state.data = await api('/api/pms/dashboard');
    else if (route.view === 'properties' && route.id) state.data = await api(`/api/pms/properties/${route.id}`);
    else if (route.view === 'properties') state.data = await api('/api/pms/properties');
    else if (route.view === 'listings' && route.id) {
      const [detail, pack, zillow] = await Promise.all([
        api(`/api/pms/listings/${route.id}`),
        api(`/api/pms/listings/${route.id}/marketplace-pack`),
        api(`/api/pms/listings/${route.id}/zillow-pack`),
      ]);
      state.data = detail;
      state.pack = pack;
      state.zillow = zillow;
    } else if (route.view === 'listings') state.data = await api('/api/pms/listings');
    else if (route.view === 'applicants') state.data = await api('/api/pms/applicants');
    else if (route.view === 'residents') state.data = await api('/api/pms/tenants');
    else if (route.view === 'rent') state.data = await api('/api/pms/payments');
    else if (route.view === 'maintenance') state.data = await api('/api/pms/maintenance');
    else if (route.view === 'inbox' && route.id) state.data = await api(`/api/pms/inbox/${route.id}`);
    else if (route.view === 'inbox') state.data = await api('/api/pms/inbox');
    else if (route.view === 'settings') {
      const [settings, audit, suggestions] = await Promise.all([
        api('/api/pms/settings'), api('/api/pms/audit'), api('/api/pms/ai/log'),
      ]);
      state.data = { settings, audit: audit.audit, suggestions: suggestions.suggestions };
    }
  } catch (error) {
    state.error = error.message;
  }
  render();
}

function dollars(form, name) {
  const value = Number(form.get(name));
  if (!Number.isFinite(value)) throw new Error('Enter an amount.');
  return Math.round(value * 100);
}

async function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const data = new FormData(form);
  state.error = '';
  try {
    switch (form.dataset.form) {
      case 'dev-login':
        await api('/api/pms/auth/dev', { method: 'POST', body: { email: data.get('email'), secret: data.get('secret') } });
        state.user = (await api('/api/pms/auth/session')).user;
        await load();
        return;
      case 'property':
        await api('/api/pms/properties', { method: 'POST', body: { name: data.get('name'), address: data.get('address'), city: data.get('city') } });
        break;
      case 'unit':
        await api('/api/pms/units', { method: 'POST', body: { propertyId: data.get('propertyId'), name: data.get('name'), rentCents: dollars(data, 'rent') } });
        break;
      case 'listing':
        await api('/api/pms/listings', { method: 'POST', body: { title: data.get('title'), propertyId: data.get('propertyId'), rentCents: dollars(data, 'rent'), status: 'draft' } });
        break;
      case 'tenant':
        await api('/api/pms/tenants', { method: 'POST', body: { name: data.get('name'), email: data.get('email'), unitId: data.get('unitId'), leaseStart: data.get('leaseStart'), leaseEnd: data.get('leaseEnd'), rentCents: dollars(data, 'rent') } });
        break;
      case 'payment':
        await api('/api/pms/payments', { method: 'POST', body: { tenantId: data.get('tenantId'), dueDate: data.get('dueDate'), amountCents: dollars(data, 'amount') } });
        break;
      case 'maintenance':
        await api('/api/pms/maintenance', { method: 'POST', body: { propertyId: data.get('propertyId'), title: data.get('title'), description: data.get('description') } });
        break;
      case 'ask': {
        const result = await api('/api/pms/ai/ask', { method: 'POST', body: { question: data.get('question') } });
        state.draft = { kind: 'ask', text: result.draft };
        state.notice = 'Qwen drafted an answer. Nothing was sent.';
        render();
        return;
      }
      case 'channel':
        await api(`/api/pms/listings/${state.id}/channels`, { method: 'POST', body: { channel: data.get('channel'), status: data.get('status'), url: data.get('url') } });
        state.notice = 'Saved where this listing was posted. Nothing was sent to the site.';
        break;
      default:
        return;
    }
    state.notice = 'Saved.';
    await load();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

async function copyPack(kind) {
  const pack = state.pack || {};
  const text = { title: pack.title, price: pack.priceLabel, description: pack.description, photos: pack.photoList }[kind] || '';
  try {
    await navigator.clipboard.writeText(text);
    state.notice = 'Copied.';
  } catch {
    state.notice = text;
  }
  render();
}

async function onClick(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  state.error = '';
  try {
    if (action === 'logout') {
      await api('/api/pms/auth/logout', { method: 'POST', body: {} });
      state.user = null;
      render();
      return;
    }
    if (action === 'copy') return copyPack(button.dataset.copy);
    if (action === 'qwen-listing') {
      const result = await api(`/api/pms/listings/${state.id}/ai-draft`, { method: 'POST', body: {} });
      state.draft = { kind: 'listing', text: result.draft, suggestionId: result.suggestionId };
      state.notice = 'Draft only. The listing is unchanged until you save it.';
    } else if (action === 'save-description') {
      const text = document.querySelector('#draft-text')?.value || state.draft?.text || '';
      await api(`/api/pms/listings/${state.id}`, { method: 'PATCH', body: { description: text } });
      if (state.draft?.suggestionId) await api(`/api/pms/ai/${state.draft.suggestionId}/decision`, { method: 'POST', body: { decision: 'accepted' } });
      state.draft = null;
      state.notice = 'Description saved. The listing was not posted anywhere.';
    } else if (action === 'discard-draft') {
      if (state.draft?.suggestionId) await api(`/api/pms/ai/${state.draft.suggestionId}/decision`, { method: 'POST', body: { decision: 'discarded' } });
      state.draft = null;
    } else if (action === 'set-status') {
      await api(`/api/pms/listings/${state.id}`, { method: 'PATCH', body: { status: button.dataset.status } });
      state.notice = 'Status saved in the property office only.';
    } else if (action === 'qwen-reply') {
      const result = await api(`/api/pms/inbox/${state.id}/ai-reply`, { method: 'POST', body: {} });
      state.reply = result.draft;
      state.notice = 'Draft reply. It is not sent until you click Send.';
    } else if (action === 'send-reply') {
      const text = document.querySelector('#reply-body')?.value || '';
      const result = await api(`/api/pms/inbox/${state.id}/send`, { method: 'POST', body: { body: text } });
      state.reply = '';
      state.notice = result.delivered ? 'Reply sent.' : 'Reply saved in the portal. It was not emailed because Gmail is not connected.';
    } else if (action === 'make-applicant') {
      await api(`/api/pms/inbox/${state.id}/applicant`, { method: 'POST', body: {} });
      state.notice = 'Applicant created from this conversation.';
    } else if (action === 'sync-gmail') {
      const result = await api('/api/pms/inbox/sync', { method: 'POST', body: {} });
      state.notice = `Imported ${result.imported} Gmail thread${result.imported === 1 ? '' : 's'}.`;
    } else if (action === 'summarize') {
      const result = await api(`/api/pms/applicants/${button.dataset.id}/ai-summary`, { method: 'POST', body: {} });
      state.draft = { kind: 'applicant', text: result.draft, suggestionId: result.suggestionId, entityId: button.dataset.id };
    } else if (action === 'save-summary') {
      await api(`/api/pms/applicants/${button.dataset.id}`, { method: 'PATCH', body: { aiSummary: state.draft?.text || '' } });
      state.draft = null;
      state.notice = 'Summary saved. The application status was not changed.';
    } else if (action === 'triage') {
      const result = await api(`/api/pms/maintenance/${button.dataset.id}/ai-triage`, { method: 'POST', body: {} });
      state.draft = { kind: 'maintenance', text: result.draft, note: result.note, urgency: result.urgency, suggestionId: result.suggestionId, entityId: button.dataset.id };
    } else if (action === 'apply-urgency') {
      await api(`/api/pms/maintenance/${button.dataset.id}`, { method: 'PATCH', body: { urgency: button.dataset.urgency, aiNote: state.draft?.note || '' } });
      state.draft = null;
      state.notice = 'Urgency updated from the draft.';
    } else if (action === 'maintenance-status') {
      await api(`/api/pms/maintenance/${button.dataset.id}`, { method: 'PATCH', body: { status: button.dataset.status } });
    } else if (action === 'record-payment') {
      const method = document.querySelector(`#method-${CSS.escape(button.dataset.id)}`)?.value || 'other';
      await api(`/api/pms/payments/${button.dataset.id}/record`, { method: 'POST', body: { method } });
      state.notice = 'Payment recorded. No money was moved by the portal.';
    } else if (action === 'remove-demo') {
      await api('/api/pms/demo/remove', { method: 'POST', body: {} });
      state.notice = 'Sample records removed.';
    } else if (action === 'provision-drive') {
      await api('/api/pms/integrations/drive/provision', { method: 'POST', body: {} });
      state.notice = 'Drive folders are ready.';
    } else if (action === 'qwen-test') {
      const result = await api('/api/pms/settings/qwen-test', { method: 'POST', body: {} });
      state.draft = { kind: 'qwen-test', text: result.draft };
    } else return;
    await load();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

appRoot.addEventListener('submit', onSubmit);
appRoot.addEventListener('click', onClick);
appRoot.addEventListener('change', async event => {
  const select = event.target;
  if (select?.dataset?.action !== 'applicant-status') return;
  try {
    await api(`/api/pms/applicants/${select.dataset.id}`, { method: 'PATCH', body: { status: select.value } });
    state.notice = 'Applicant status saved.';
    await load();
  } catch (error) {
    state.error = error.message;
    render();
  }
});
appRoot.addEventListener('input', event => {
  if (event.target.id === 'draft-text' && state.draft) state.draft.text = event.target.value;
  if (event.target.id === 'reply-body') state.reply = event.target.value;
});
window.addEventListener('hashchange', () => { state.draft = null; state.notice = ''; load(); });

const session = await api('/api/pms/auth/session');
state.config = session;
state.user = session.user;
if (state.user) await load();
else render();
