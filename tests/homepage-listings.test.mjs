import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const homepage = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const listings = readFileSync(new URL('../listings/index.html', import.meta.url), 'utf8');

test('single-column hero has a clear room-listings call to action without duplicate photographs', () => {
  const hero = homepage.split('<section class="hero">')[1]?.split('</section>')[0];
  assert.ok(hero, 'homepage hero exists');
  assert.match(hero, /class="hero-content"/);
  assert.match(hero, /Room to live\./);
  assert.match(hero, /Explore our Tampa, Clearwater and Largo properties/);
  assert.match(hero, /href="\/listings\/"/, 'hero directs visitors to room listings');
  assert.doesNotMatch(hero, /<img\s|class="hero-visual/, 'no duplicate photos or removed promotional tile in hero');
  const styles = readFileSync(new URL('../src/home.css', import.meta.url), 'utf8');
  assert.match(styles, /\.hero\{grid-template-columns:minmax\(0,1fr\);text-align:center\}/, 'hero layout is centered without empty second column');
  const allImages = [...homepage.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]);
  assert.equal(allImages.length, new Set(allImages).size, 'homepage must not reuse photo assets');
  assert.ok(homepage.includes('/assets/Tampa/IMG_5972.jpg'), 'featured Tampa image remains');
});

test('Clearwater uses kitchen as lead and excludes unverified exterior everywhere', () => {
  assert.doesNotMatch(homepage + listings, /COYV1031\.JPG/);
  const featured = homepage.match(/<section class="featured" id="clearwater-featured"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(featured);
  const featuredImages = [...featured.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(featuredImages, [
    '/assets/Clearwater/Kitchen.jpg',
    '/assets/Clearwater/Room.jpg',
    '/assets/Clearwater/bathroom.jpg',
  ]);
  const gallery = listings.match(/<!-- CLEARWATER_SECTION_START -->([\s\S]*?)<!-- CLEARWATER_SECTION_END -->/)?.[1];
  assert.ok(gallery);
  assert.match(gallery, /3 photos/);
  const galleryImages = [...gallery.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(galleryImages, featuredImages);
  assert.deepEqual([...gallery.matchAll(/data-photo="(\d+)"/g)].map(match => Number(match[1])), [0, 1, 2]);
});

test('build reads curated Clearwater gallery rather than including every asset', () => {
  const manifest = JSON.parse(readFileSync(new URL('../listings/clearwater-gallery.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest, ['Kitchen.jpg', 'Room.jpg', 'bathroom.jpg']);
  const generator = readFileSync(new URL('../scripts/sync-property-galleries.mjs', import.meta.url), 'utf8');
  assert.match(generator, /readFile\(`listings\/\$\{city\.toLowerCase\(\)\}-gallery\.json`/);
  assert.match(generator, /clearwater-gallery/);
});


test('current vacancies show their status and move-in costs', () => {
  const tampaHome = homepage.match(/<section class="featured" aria-labelledby="featured-title">([\s\S]*?)<\/section>/)?.[1];
  const clearwaterHome = homepage.match(/<section class="featured" id="clearwater-featured"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  const tampaListing = listings.match(/<article class="listing" id="tampa">([\s\S]*?)<!-- TAMPA_SECTION_START -->/)?.[1];
  const clearwaterListing = listings.match(/<article class="listing" id="clearwater">([\s\S]*?)<!-- CLEARWATER_SECTION_START -->/)?.[1];
  const largo1142 = listings.match(/<article class="listing" id="largo-1142">([\s\S]*?)<\/article>/)?.[1];
  const largo1144 = listings.match(/<article class="listing" id="largo">([\s\S]*?)<\/article>/)?.[1];
  const faq = readFileSync(new URL('../faq/index.html', import.meta.url), 'utf8');

  assert.match(homepage, /Three rooms and a house available now/);
  assert.doesNotMatch(homepage + listings + faq, /upcoming|available December 30/i);
  for (const [html, monthly, total] of [
    [tampaHome, '800', '1,600'], [tampaListing, '800', '1,600'],
    [clearwaterHome, '750', '1,165'], [clearwaterListing, '750', '1,165'],
  ]) {
    assert.ok(html);
    assert.match(html, /Room available now/);
    assert.ok(html.includes('$' + monthly), 'show monthly rent');
    assert.ok(html.includes('$' + total), 'show total move-in cost');
    assert.match(html, /security deposit/);
  }
  assert.ok(largo1142 && largo1144);
  assert.match(largo1142, /1142 · Largo[\s\S]*?Room available now[\s\S]*?\$975[\s\S]*?\$1,950/);
  assert.match(largo1144, /House available now/);
  assert.match(largo1144, /1144 7th St · Largo/);
  assert.match(largo1144, /\$2,100[\s\S]*?Application fee: \$50[\s\S]*?\$4,200[\s\S]*?\$2,100 security deposit/);
  assert.match(largo1144, /application fee is separate/i);
  for (const html of [listings, faq]) {
    assert.match(html, /<option>1142 · Largo<\/option>/);
    assert.match(html, /<option>As soon as possible<\/option>/);
  }
  assert.match(faq, /In Clearwater move-in is \$1,165: \$750 first month’s rent, a \$375 deposit \(half a month’s rent\), and a \$40 screening fee/);
  assert.match(faq, /In Tampa and at 1142 the deposit equals one month’s rent, so move-in is \$1,600 and \$1,950/);
  assert.doesNotMatch(homepage + listings + faq, /previously advertised rate|ApplyNow\.aspx|Apply for Tampa/);
});
