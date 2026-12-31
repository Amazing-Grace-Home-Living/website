import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { PUBLIC_ROUTES, SITE_ORIGIN, lodgingJsonLd, robotsTxt, sitemapXml } from '../scripts/site-metadata.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('origin robots.txt stays permissive and points at the sitemap', () => {
  const rules = robotsTxt().split('\n').filter(line => line && !line.startsWith('#'));
  assert.deepEqual(rules, [
    'User-agent: *',
    'Allow: /',
    `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
  ]);
  assert.doesNotMatch(robotsTxt(), /^Disallow:/m);
  assert.doesNotMatch(robotsTxt(), /GPTBot|Google-Extended|ClaudeBot/);
});

test('sitemap lists the public routes and skips the profile redirect', () => {
  const xml = sitemapXml();
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  for (const route of PUBLIC_ROUTES) {
    assert.ok(xml.includes(`<loc>${SITE_ORIGIN}${route.path}</loc>`), route.path);
  }
  assert.equal(xml.includes('/profile'), false);
  assert.equal(xml.includes('arcade/website'), false);
});

test('build and static hosts publish robots.txt and sitemap.xml with the right types', () => {
  const build = read('scripts/build.mjs');
  assert.match(build, /writeFile\(resolve\(output, 'robots\.txt'\), robotsTxt\(\)\)/);
  assert.match(build, /writeFile\(resolve\(output, 'sitemap\.xml'\), sitemapXml\(\)\)/);
  for (const server of ['scripts/preview.mjs', 'scripts/serve.mjs']) {
    const source = read(server);
    assert.match(source, /\.xml': 'application\/xml; charset=utf-8'/);
    assert.match(source, /\.txt': 'text\/plain; charset=utf-8'/);
  }
});

test('homepage and listings share verified lodging structured data and twitter cards', () => {
  const expected = JSON.stringify(lodgingJsonLd());
  for (const file of ['index.html', 'listings/index.html']) {
    const html = read(file);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(blocks.length, 1, file);
    assert.equal(blocks[0][1], expected);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(html, /<link rel="canonical" href="https:\/\/www\.amazinggracehl\.org\//);
  }
  const graph = lodgingJsonLd()['@graph'];
  assert.equal(graph.some(node => node.telephone || node.geo || node.aggregateRating), false);
  assert.deepEqual(
    graph.filter(node => node['@type']?.includes?.('LodgingBusiness')).map(node => node.address.streetAddress),
    ['926 E Poinsettia Ave', '118 S San Remo Ave']
  );
});

test('secondary pages publish canonical URLs', () => {
  const pages = {
    'arcade/index.html': `${SITE_ORIGIN}/arcade/`,
    'lms/index.html': `${SITE_ORIGIN}/lms/`,
    'stories/index.html': `${SITE_ORIGIN}/stories/`,
    'src/blog.html': `${SITE_ORIGIN}/src/blog.html`,
    'audio-library/index.html': `${SITE_ORIGIN}/audio-library/`,
    'privacy/index.html': `${SITE_ORIGIN}/privacy/`,
    'faq/index.html': `${SITE_ORIGIN}/faq/`,
    'toolbox/index.html': `${SITE_ORIGIN}/toolbox/`,
    'tools/index.html': `${SITE_ORIGIN}/tools/`,
    'workspace/index.html': `${SITE_ORIGIN}/workspace/`,
    'stories/a-light-in-the-window/index.html': `${SITE_ORIGIN}/stories/a-light-in-the-window/`,
    'stories/the-matrix-of-conscience/index.html': `${SITE_ORIGIN}/stories/the-matrix-of-conscience/`,
  };
  for (const [file, url] of Object.entries(pages)) {
    assert.ok(read(file).includes(`<link rel="canonical" href="${url}">`), file);
  }
});

test('FAQ answers match the visible copy and do not add transit claims', () => {
  const html = read('faq/index.html');
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const items = [...html.matchAll(/<article class="faq-item"[\s\S]*?<h2>([\s\S]*?)<\/h2>\s*<p>([\s\S]*?)<\/p>/g)];
  assert.equal(data['@type'], 'FAQPage');
  assert.equal(items.length, data.mainEntity.length);
  for (let index = 0; index < items.length; index += 1) {
    assert.equal(data.mainEntity[index].name, items[index][1].trim());
    assert.equal(data.mainEntity[index].acceptedAnswer.text, items[index][2].trim());
  }
  const locationCopy = html + read('index.html');
  assert.match(locationCopy, /10 minutes to the beach/);
  assert.doesNotMatch(locationCopy, /\b(bus|metro|I-\d+|minutes by car|minutes by bus)\b/i);
  assert.doesNotMatch(html, /ApplyNow|reserve a room today/i);
});

test('availability inquiry uses the published email and stores nothing on the site', () => {
  for (const file of ['listings/index.html', 'faq/index.html']) {
    const html = read(file);
    assert.match(html, /data-availability-inquiry/);
    assert.match(html, /action="mailto:info@amazinggracehl\.org"/);
    assert.match(html, /does not reserve a room/);
    assert.match(html, /Nothing is stored on this website/);
    assert.match(html, /src="\/src\/availability-inquiry\.js"/);
  }
  assert.match(read('privacy/index.html'), /does not store that message/);
});

test('public footers credit the designer at the current portfolio', () => {
  const destination = 'https://opendoorsdigital.org/about';
  for (const file of [
    'index.html', 'listings/index.html', 'faq/index.html', 'arcade/index.html', 'lms/index.html',
    'src/blog.html', 'stories/index.html', 'vacancies/index.html', 'audio-library/index.html', 'tools/index.html',
  ]) {
    const html = read(file);
    assert.ok(html.includes('Web design by <a href="' + destination + '"'), file);
    assert.doesNotMatch(html, /https?:\/\/nicholai\.online\b/i, file);
  }
});

test('legacy profile routes and static fallbacks use the current portfolio', () => {
  const destination = 'https://opendoorsdigital.org/about';
  const redirects = JSON.parse(read('vercel.json')).redirects;
  for (const source of ['/profile', '/profile/', '/nicholai', '/nicholai/']) {
    assert.deepEqual(redirects.find(redirect => redirect.source === source), { source, destination, permanent: true });
  }
  for (const file of ['profile/index.html', 'profile/nicholai/index.html']) {
    const html = read(file);
    assert.ok(html.includes('url=' + destination + '"'), file);
    assert.ok(html.includes('href="' + destination + '"'), file);
    assert.doesNotMatch(html, /https?:\/\/nicholai\.online\b/i, file);
  }
});

test('the loaded logo is a same-size WebP smaller than the PNG', () => {
  const webp = statSync(new URL('../assets/logo.webp', import.meta.url)).size;
  const png = statSync(new URL('../assets/logo.png', import.meta.url)).size;
  assert.ok(webp > 0 && webp < 450_000, `webp is ${webp}`);
  assert.ok(png < 1_400_000 && webp < png);
  for (const file of [
    'privacy/index.html',
    'src/game/star-matrix/index.html',
    'src/game/tower-defense/index.html',
    'arcade/matrix-of-conscience/fractured/index.html',
  ]) {
    const html = read(file);
    assert.match(html, /\/assets\/logo\.webp/);
    assert.doesNotMatch(html, /\/assets\/logo\.png/);
  }
});

test('the public build leaves out the archived recordings and retired sections redirect', () => {
  const build = read('scripts/build.mjs');
  assert.match(build, /'assets\/audio', 'assets\/music', 'assets\/Apps'/);
  assert.doesNotMatch(build.match(/for \(const path of \[([^\]]+)\]/)[1], /audio-library/);
  const sources = new Set(JSON.parse(read('vercel.json')).redirects.map(redirect => redirect.source));
  for (const section of ['arcade', 'code-matrix', 'lms', 'stories', 'iagg', 'toolbox', 'tools', 'workspace', 'audio-library', 'src/game']) {
    assert.ok(sources.has(`/${section}/:path(.*)`), section);
  }
});
