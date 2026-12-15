// Public SEO files for the static site. Cloudflare Bot Preference Sync prepends
// a managed robots.txt block when an origin file returns HTTP 200, and it
// keeps the Sitemap line from that file. A missing origin robots.txt lets
// Cloudflare serve only the managed block.

export const SITE_ORIGIN = 'https://www.amazinggracehl.org';
export const SITEMAP_LASTMOD = '2026-12-15';

/** Indexable public routes. Profile redirects and private companion paths stay out. */
export const PUBLIC_ROUTES = [
  { path: '/', priority: '1.0' },
  { path: '/listings/', priority: '0.9' },
  { path: '/vacancies/', priority: '0.8' },
  { path: '/faq/', priority: '0.8' },
  { path: '/arcade/', priority: '0.6' },
  { path: '/lms/', priority: '0.6' },
  { path: '/stories/', priority: '0.5' },
  { path: '/stories/a-light-in-the-window/', priority: '0.4' },
  { path: '/stories/the-matrix-of-conscience/', priority: '0.4' },
  { path: '/audio-library/', priority: '0.5' },
  { path: '/src/blog.html', priority: '0.5' },
  { path: '/toolbox/', priority: '0.4' },
  { path: '/tools/', priority: '0.4' },
  { path: '/workspace/', priority: '0.3' },
  { path: '/privacy/', priority: '0.3' },
];

export function robotsTxt() {
  return `# Origin robots.txt for ${SITE_ORIGIN}/
# When Cloudflare Bot Preference Sync is enabled and a Search, Agent, or
# Training policy is restrictive, Cloudflare prepends its managed block
# (Content Signals and AI-crawler rules) in front of this file. Crawlers
# then see one combined robots.txt. This origin file stays permissive for
# ordinary search so a managed Allow/Disallow pair still resolves by the
# longest matching path, and the Sitemap line below applies to the whole
# combined file.
# Serve this file with HTTP 200. If /robots.txt is missing, Cloudflare can
# publish only the managed block and the Sitemap line is dropped.

User-agent: *
Allow: /

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;
}

function xmlEscape(value) {
  return value.replace(/[&<>'"]/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&apos;',
    '"': '&quot;',
  }[character]));
}

export function sitemapXml() {
  const urls = PUBLIC_ROUTES.map(({ path, priority }) => `  <url>
    <loc>${xmlEscape(SITE_ORIGIN + path)}</loc>
    <lastmod>${SITEMAP_LASTMOD}</lastmod>
    <priority>${priority}</priority>
  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

/** Lodging / local business facts already published on the homepage and listings. */
export function lodgingJsonLd() {
  const organization = `${SITE_ORIGIN}/#organization`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': organization,
        name: 'Amazing Grace Home Living',
        url: `${SITE_ORIGIN}/`,
        logo: `${SITE_ORIGIN}/assets/home/site-icon.webp`,
        email: 'info@amazinggracehl.org',
        description: 'Amazing Grace Home Living publishes room information for residences in Tampa Bay, along with community learning and media resources on this website.',
      },
      {
        '@type': ['LodgingBusiness', 'LocalBusiness'],
        '@id': `${SITE_ORIGIN}/listings/#tampa`,
        name: 'Amazing Grace Home Living — Tampa',
        url: `${SITE_ORIGIN}/listings/#tampa`,
        image: `${SITE_ORIGIN}/assets/Tampa/IMG_5972.jpg`,
        description: 'Unfurnished private room at 926 E Poinsettia Ave, Tampa, FL. Available now at $850 per month with utilities included. Move-in is $1,700: $850 for the first month and $850 for the security deposit. Described as near Tampa Airport and universities, with easy access to Dale Mabry, USF, and UT. Month to month with 30-day notice.',
        address: {
          '@type': 'PostalAddress',
          streetAddress: '926 E Poinsettia Ave',
          addressLocality: 'Tampa',
          addressRegion: 'FL',
          addressCountry: 'US',
        },
        parentOrganization: { '@id': organization },
        amenityFeature: [
          'Power and water',
          'Heating and central air conditioning',
          'Trash pickup',
          'High-speed WiFi',
          'Washer and dryer on site',
        ].map(name => ({ '@type': 'LocationFeatureSpecification', name, value: true })),
      },
      {
        '@type': ['LodgingBusiness', 'LocalBusiness'],
        '@id': `${SITE_ORIGIN}/listings/#clearwater`,
        name: 'Amazing Grace Home Living — Clearwater',
        url: `${SITE_ORIGIN}/listings/#clearwater`,
        image: `${SITE_ORIGIN}/assets/Clearwater/Kitchen.jpg`,
        description: 'Unfurnished private room at 118 S San Remo Ave, Clearwater, FL. Available now at $750 per month with utilities included. Move-in is $1,500: $750 for the first month and $750 for the security deposit. The homepage describes this residence as 10 minutes to the beach.',
        address: {
          '@type': 'PostalAddress',
          streetAddress: '118 S San Remo Ave',
          addressLocality: 'Clearwater',
          addressRegion: 'FL',
          addressCountry: 'US',
        },
        parentOrganization: { '@id': organization },
        amenityFeature: [
          'Electricity and water included',
          'High-speed WiFi',
          'Unfurnished room',
        ].map(name => ({ '@type': 'LocationFeatureSpecification', name, value: true })),
      },
    ],
  };
}

export function lodgingJsonLdTag() {
  return `<script type="application/ld+json">${JSON.stringify(lodgingJsonLd())}</script>`;
}
