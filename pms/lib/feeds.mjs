export const MARKETPLACE_CREATE_URL = 'https://www.facebook.com/marketplace/create/rental';
export const ZILLOW_MANAGER_URL = 'https://www.zillow.com/rental-manager/';

export const MARKETPLACE_NOTE = 'Meta does not offer an open API for posting Facebook Marketplace listings. Copy this pack into the Marketplace rental form, or open the form with the link. Nothing is posted automatically.';

export const META_CATALOG_NOTE = 'This CSV uses Meta\'s home listing catalog fields (Commerce Manager / real-estate catalog). Ingesting it requires a Meta partner catalog. The file does not post Marketplace listings by itself.';

export const ZILLOW_NOTE = 'Zillow does not offer an open listing API for small landlords. Paste this pack into Zillow Rental Manager. The XML file follows the HotPads / Zillow Group rental feed (version 2.1) and is not submitted. Zillow has to approve a feed partner before it will ingest a feed URL.';

function money(cents) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((cents || 0) / 100);
}

export function absoluteUrl(origin, url) {
  if (!url) return '';
  if (url.startsWith('https://') || url.startsWith('http://')) return url;
  if (url.startsWith('/')) return `${origin}${url}`;
  return url;
}

function photoUrls(origin, listing) {
  return (listing.photos || []).map(photo => ({
    url: absoluteUrl(origin, photo.url),
    alt: photo.alt || listing.title,
  }));
}

export function marketplacePack({ origin, listing, property }) {
  const photos = photoUrls(origin, listing);
  return {
    postingApi: false,
    deepLink: MARKETPLACE_CREATE_URL,
    note: MARKETPLACE_NOTE,
    catalogNote: META_CATALOG_NOTE,
    title: listing.title,
    priceLabel: `${money(listing.rentCents)} per month`,
    rentCents: listing.rentCents,
    description: listing.description,
    photos,
    photoList: photos.map(photo => photo.url).join('\n'),
    address: [property?.address, property?.city, property?.region].filter(Boolean).join(', '),
    tracking: listing.channels?.marketplace || { status: 'not_posted', url: '' },
  };
}

export function zillowPack({ origin, listing, property }) {
  const photos = photoUrls(origin, listing);
  return {
    postingApi: false,
    partnerApprovalRequired: true,
    deepLink: ZILLOW_MANAGER_URL,
    note: ZILLOW_NOTE,
    title: listing.title,
    priceLabel: `${money(listing.rentCents)} per month`,
    rentCents: listing.rentCents,
    description: listing.description,
    photos,
    photoList: photos.map(photo => photo.url).join('\n'),
    address: [property?.address, property?.city, property?.region].filter(Boolean).join(', '),
    tracking: listing.channels?.zillow || { status: 'not_posted', url: '' },
  };
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function metaCatalogCsv({ origin, rows }) {
  const headers = [
    'home_listing_id', 'name', 'availability', 'address.addr1', 'address.city', 'address.region',
    'address.country', 'address.postal_code', 'price', 'url', 'image[0].url', 'description',
    'property_type', 'listing_type', 'num_beds',
  ];
  const lines = [headers.join(',')];
  for (const { listing, property, unit } of rows) {
    const image = photoUrls(origin, listing)[0]?.url || '';
    const values = [
      listing.id,
      listing.title,
      'for_rent',
      property?.address || '',
      property?.city || '',
      property?.region || '',
      property?.country || 'US',
      property?.postalCode || '',
      `${Math.round((listing.rentCents || 0) / 100)} USD`,
      `${origin}/vacancies/#${listing.id}`,
      image,
      listing.description || '',
      'other',
      'for_rent_by_owner',
      unit?.beds ?? '',
    ];
    lines.push(values.map(csvEscape).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function xmlEscape(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&apos;', '"': '&quot;',
  }[character]));
}

export function zillowFeedXml({ origin, rows }) {
  const listings = rows.map(({ listing, property, unit }) => {
    const photos = photoUrls(origin, listing).map(photo => `    <ListingPhoto source="${xmlEscape(photo.url)}"/>`).join('\n');
    const baths = unit?.baths == null ? '' : `    <numFullBaths>${xmlEscape(unit.baths)}</numFullBaths>\n`;
    const beds = unit?.beds == null ? '' : `    <numBedrooms>${xmlEscape(unit.beds)}</numBedrooms>\n`;
    const available = listing.availableOn ? `    <dateAvailable>${xmlEscape(listing.availableOn)}</dateAvailable>\n` : '';
    return `  <Listing id="${xmlEscape(listing.id)}">
    <name>${xmlEscape(listing.title)}</name>
    <street hide="false">${xmlEscape(property?.address || '')}</street>
    <city>${xmlEscape(property?.city || '')}</city>
    <state>${xmlEscape(property?.region || '')}</state>
    <zip>${xmlEscape(property?.postalCode || '')}</zip>
    <country>${xmlEscape(property?.country || 'US')}</country>
    <contactName>Amazing Grace Home Living</contactName>
    <contactEmail>info@amazinggracehl.org</contactEmail>
    <description>${xmlEscape(listing.description || '')}</description>
    <price>${Math.round((listing.rentCents || 0) / 100)}</price>
    <priceFrequency>MONTH</priceFrequency>
    <propertyType>ROOM</propertyType>
${beds}${baths}${available}    <website>${xmlEscape(`${origin}/vacancies/#${listing.id}`)}</website>
    <providerType>propertyManager</providerType>
${photos}
  </Listing>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<hotPadsItems version="2.1">
${listings}
</hotPadsItems>
`;
}
