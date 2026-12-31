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
    [tampaHome, '800', '1,240'], [tampaListing, '800', '1,240'],
    [clearwaterHome, '750', '1,165'], [clearwaterListing, '750', '1,165'],
  ]) {
    assert.ok(html);
    assert.match(html, /Room available now/);
    assert.ok(html.includes('$' + monthly), 'show monthly rent');
    assert.ok(html.includes('$' + total), 'show total move-in cost');
    assert.match(html, /security deposit/);
  }
  assert.ok(largo1142 && largo1144);
  assert.match(largo1142, /1142 · Largo[\s\S]*?Room available now[\s\S]*?\$975[\s\S]*?\$1,503[\s\S]*?\$488 security deposit/);
  assert.match(largo1142, /Open from January 1, 2027/);
  assert.match(largo1142, /its own bathroom, in a home with 2 bathrooms/);
  assert.match(largo1144, /House available now/);
  assert.match(largo1144, /1144 7th St · Largo/);
  assert.match(largo1144, /\$2,100[\s\S]*?Application fee: \$50[\s\S]*?\$3,200[\s\S]*?\$1,050 security deposit \+ \$50 application fee/);
  assert.doesNotMatch(largo1144, /application fee is separate/i);
  for (const html of [listings, faq]) {
    assert.match(html, /<option>1142 · Largo<\/option>/);
    assert.match(html, /<option>As soon as possible<\/option>/);
  }
  assert.match(faq, /security deposit of half a month’s rent, and a \$40 screening fee: \$1,165, \$1,240, and \$1,503/);
  assert.match(faq, /\$3,200 to move in, which includes a \$1,050 deposit and a \$50 application fee/);
  for (const html of [tampaListing, clearwaterListing, largo1142, largo1144]) {
    assert.match(html, /Each pet is an extra \$250, nonrefundable\./);
  }
  assert.equal(faq.match(/Dogs and cats are allowed at all four residences\. Each pet is an extra \$250, nonrefundable/g)?.length, 2);
  assert.doesNotMatch(listings + faq, /equal(s)? (to )?one month’s rent/);
  assert.doesNotMatch(homepage + listings + faq, /previously advertised rate|ApplyNow\.aspx|Apply for Tampa/);
});
