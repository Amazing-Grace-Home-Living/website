import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
const pages = ['index.html','listings/index.html','src/blog.html','arcade/index.html','arcade/tools/index.html','lms/index.html','toolbox/index.html','audio-library/index.html','privacy/index.html','stories/index.html'];
const optimizedPages = new Set(['index.html','listings/index.html','src/blog.html','lms/index.html','lms/microsoft-intune/index.html','audio-library/index.html']);
test('primary public pages carry the same Amazing Grace site logo', () => {
 for (const path of new Set([...pages, ...optimizedPages])) {
  const html = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const logoPath = optimizedPages.has(path) ? '/assets/home/brand-sheet.webp' : '/assets/brand-sheet.png';
  assert.ok(html.includes(logoPath), path + ' missing logo asset');
  assert.ok(html.includes('aria-label="Amazing Grace Home Living homepage"'), path + ' missing accessible home link');
  assert.ok(!html.includes('AmazingGraceHomeLivingLogo.png'), path + ' uses retired logo path');
 }
});

test('homepage uses lightweight derivatives without changing full-size gallery assets', () => {
 const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
 for (const [asset, cap] of Object.entries({
  'brand-sheet.webp': 900_000,
  'site-icon.webp': 12_000,
  'tampa-backyard.webp': 120_000
 })) {
  assert.ok(html.includes('/assets/home/' + asset), asset + ' missing on home');
  const { size } = statSync(new URL('../assets/home/' + asset, import.meta.url));
  assert.ok(size > 0 && size < cap, asset + ' is missing or exceeds the home asset budget');
 }
});
