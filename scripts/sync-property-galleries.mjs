import { readFile, writeFile, stat } from 'node:fs/promises';

const properties = [
  { city: 'Tampa', address: '926 E Poinsettia Ave' },
  { city: 'Clearwater', address: '118 S San Remo Ave' },
];

// What each photo shows, for screen readers and image search.
const photoAlts = {
  Tampa: {
    '20240113_202230.jpg': 'dining table beside an iron room divider',
    '20240113_202348.jpg': 'living room with a sofa, TV, and dining table',
    'Backyard BBQ.jpg': 'fenced backyard with a gas grill and shade tree',
    'Bathroom.jpg': 'hallway view into the bathroom',
    'Bedroom.webp': 'empty bedroom with two windows and a closet',
    'Dining.jpg': 'dining area with a round table and four chairs',
    'Fenced Backyard.jpg': 'side yard with a white privacy fence',
    'Free Street Parking.jpg': 'tree-lined street beside the property',
    'Front door.jpg': 'front door and living room with a sofa and TV',
    'IMG_20241117_143634072_HDR.jpg': 'white privacy fence along the side of the house',
    'IMG_20241117_143636939_HDR.jpg': 'corner lot with a white privacy fence',
    'IMG_20241117_143648902.jpg': 'wide view of the street and fenced yard',
    'IMG_5962.jpg': 'bedroom closet with double doors and a TV cabinet',
    'IMG_5963.jpg': 'furnished bedroom with a window and nightstand',
    'IMG_5972.jpg': 'living room with a sofa and wood coffee table',
    'Living Room.jpg': 'living room open to the dining area',
  },
  Clearwater: {
    'Kitchen.jpg': 'shared kitchen',
    'Room.jpg': 'unfurnished private room',
    'bathroom.jpg': 'bathroom',
  },
};

let html = await readFile('dist/listings/index.html', 'utf8');
for (const { city, address } of properties) {
  // The curated manifests are the authoritative photo lists and display order.
  // Do not publish every file from an assets folder: unverified property images
  // may be present there and must not silently reappear during a site build.
  const names = JSON.parse(await readFile(`listings/${city.toLowerCase()}-gallery.json`, 'utf8'));
  if (!Array.isArray(names) || names.length === 0 || new Set(names).size !== names.length) {
    throw new Error(`${city} gallery manifest must contain unique photo filenames`);
  }
  for (const name of names) {
    if (typeof name !== 'string' || name.startsWith('.') || name.includes('/') || name.includes(String.fromCharCode(92)) || !['.jpg', '.jpeg', '.png', '.webp'].some(ext => name.toLowerCase().endsWith(ext))) {
      throw new Error(`Invalid ${city} gallery filename: ${name}`);
    }
    if (!(await stat(`assets/${city}/${name}`)).isFile()) {
      throw new Error(`Missing ${city} gallery image: ${name}`);
    }
  }
  const items = names.map((name, i) => {
    const src = `/assets/${city}/` + encodeURIComponent(name);
    const alt = photoAlts[city]?.[name] ? `${address}, ${city}: ${photoAlts[city][name]}` : `${address} property photo ${i + 1}`;
    return `<a href="${src}" class="gallery-photo" data-photo="${i}" aria-label="Open ${city} property photo ${i + 1} of ${names.length}"><img src="${src}" alt="${alt}" loading="lazy" decoding="async"><span>${String(i + 1).padStart(2, '0')}</span></a>`;
  }).join('');
  const start = `<!-- ${city.toUpperCase()}_SECTION_START -->`, end = `<!-- ${city.toUpperCase()}_SECTION_END -->`;
  if (!html.includes(start) || !html.includes(end)) throw new Error(`${city} gallery markers missing`);
  const id = city === 'Clearwater' ? ' id="clearwater-gallery"' : '';
  const section = `<section class="gallery-section"${id} data-city="${city}" aria-label="${city} property gallery"><div class="gallery-title"><h3>A look around the property</h3><span>${names.length} photos &#183; Select to enlarge</span></div><p class="photo-note">Property photos may show furnishings. The room is offered unfurnished.</p><div class="gallery">${items}</div></section>`;
  html = html.slice(0, html.indexOf(start) + start.length) + section + html.slice(html.indexOf(end));
  await writeFile(`dist/listings/${city.toLowerCase()}-gallery.json`, JSON.stringify(names, null, 2) + String.fromCharCode(10));
  console.log(`Updated ${city} gallery from curated manifest: ${names.length} photos`);
}
await writeFile('dist/listings/index.html', html);
