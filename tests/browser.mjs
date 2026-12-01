import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const server = spawn(process.execPath, ['scripts/serve.mjs', process.env.SITE_ROOT || 'dist'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: '4174' } });
let browser;
try {
  await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('error', reject); server.once('exit', code => reject(new Error(`Server exited ${code}`))); });
  const browserCandidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  const executablePath = browserCandidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.addInitScript(() => { let seed = 123456; Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296); });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto('http://127.0.0.1:4174/');
  assert.match(await page.title(), /Amazing Grace Home Living/);
  assert.equal(await page.locator('.site-header .logo .brand-horizontal image').getAttribute('href'), '/assets/home/brand-sheet.webp');
  assert.equal(await page.locator('.site-header .logo .brand-horizontal').isVisible(), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 320, height: 740 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('http://127.0.0.1:4174/toolbox/');
  assert.equal(await page.getByRole('link', { name: /Setup Assistant/ }).getAttribute('href'), 'https://grace-remote-console.gulfnexus.chatgpt.site/');
  assert.equal(await page.getByRole('link', { name: /Download companion/ }).getAttribute('href'), 'https://grace-remote-console.gulfnexus.chatgpt.site/companion.zip');
  // The campaign puzzle now has its own route; the home page is Home Living.
  await page.goto('http://127.0.0.1:4174/arcade/code-matrix/');
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 49);
  await page.locator('#hint').click();
  assert.equal(await page.locator('.hinted').count(), 2);
  const indices = await page.locator('.hinted').evaluateAll(tiles => tiles.map(t => t.dataset.index));
  await page.locator(`[data-index="${indices[0]}"]`).click();
  await page.locator(`[data-index="${indices[1]}"]`).click();
  await page.waitForFunction(() => !document.querySelector('#hint').disabled && Number(document.querySelector('#score').textContent.replaceAll(',', '')) > 0);
  assert.equal(await page.locator('#moves').textContent(), '19');
  const saved = await page.evaluate(() => localStorage.getItem('amazing-grace-matchmaker-v1'));
  await page.reload(); await page.waitForSelector('.tile');
  assert.equal(await page.evaluate(() => localStorage.getItem('amazing-grace-matchmaker-v1')), saved);
  const invalid = await page.evaluate(async () => {
    const { canSwap, applySwap, findMatches } = await import('/src/game/engine/matchmaker.js');
    const s = JSON.parse(localStorage.getItem('amazing-grace-matchmaker-v1'));
    for (let r = 0; r < 7; r++) for (let c = 0; c < 6; c++) if (canSwap(s.grid, r, c, r, c + 1) && !findMatches(applySwap(s.grid, r, c, r, c + 1)).matches.length) return [r * 7 + c, r * 7 + c + 1];
  });
  await page.locator(`[data-index="${invalid[0]}"]`).click(); await page.locator(`[data-index="${invalid[1]}"]`).click();
  assert.match(await page.locator('#message').textContent(), /no move used/);
  assert.equal(await page.locator('#moves').textContent(), '19');
  await page.locator('[data-index="0"]').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.index), '1');
  // Seed a valid nearly-complete save, then finish through real user input.
  await page.evaluate(async () => { const { LEVELS } = await import('/src/game/progress.js'); const k = 'amazing-grace-matchmaker-v1', s = JSON.parse(localStorage.getItem(k)); s.score = LEVELS[s.level - 1].target - 50; s.total = s.score; localStorage.setItem(k, JSON.stringify(s)); });
  await page.reload(); await page.locator('#hint').click();
  const winning = await page.locator('.hinted').evaluateAll(tiles => tiles.map(t => t.dataset.index));
  await page.locator(`[data-index="${winning[0]}"]`).click(); await page.locator(`[data-index="${winning[1]}"]`).click();
  await page.waitForSelector('#next:not([hidden])'); await page.locator('#next').click();
  assert.match(await page.locator('#level-title').textContent(), /Level 2/); assert.equal(await page.locator('#score').textContent(), '0');
  await mkdir('artifacts', { recursive: true }); await page.screenshot({ path: 'artifacts/desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok((await page.locator('.tile').first().boundingBox()).width >= 35);
  await page.screenshot({ path: 'artifacts/mobile.png', fullPage: true });
  // Exhaustion, restart, and final-level completion.
  await page.evaluate(() => { const k = 'amazing-grace-matchmaker-v1', s = JSON.parse(localStorage.getItem(k)); s.moves = 1; s.score = 0; s.total = 0; s.status = 'playing'; localStorage.setItem(k, JSON.stringify(s)); });
  await page.reload(); await page.locator('#hint').click();
  let pair = await page.locator('.hinted').evaluateAll(t => t.map(x => x.dataset.index));
  // Exercise swipe input with a real pointer gesture.
  const firstBox = await page.locator(`[data-index="${pair[0]}"]`).boundingBox();
  const secondBox = await page.locator(`[data-index="${pair[1]}"]`).boundingBox();
  await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2);
  await page.mouse.down(); await page.mouse.move(secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height / 2); await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('#moves').textContent === '0' && !document.querySelector('#restart').disabled);
  assert.match(await page.locator('#message').textContent(), /Out of moves|Level complete/);
  await page.locator('#restart').click(); assert.equal(await page.locator('#moves').textContent(), '22');
  await page.evaluate(async () => { const { LEVELS } = await import('/src/game/progress.js'); const k = 'amazing-grace-matchmaker-v1', s = JSON.parse(localStorage.getItem(k)); s.level = 5; s.moves = LEVELS[4].moves; s.score = LEVELS[4].target - 50; s.total = s.score; s.status = 'playing'; localStorage.setItem(k, JSON.stringify(s)); });
  await page.reload(); await page.locator('#hint').click();
  pair = await page.locator('.hinted').evaluateAll(t => t.map(x => x.dataset.index));
  await page.locator(`[data-index="${pair[0]}"]`).click(); await page.locator(`[data-index="${pair[1]}"]`).click();
  await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Code Matrix level complete'));
  assert.match(await page.locator('#badges').textContent(), /Seven Stars champion · earned/);
  // Restore a known dead board and verify automatic recovery without a penalty.
  await page.evaluate(async () => {
    const { newGame } = await import('/src/game/progress.js');
    const { findLegalMoves } = await import('/src/game/engine/matchmaker.js');
    const s = newGame(); const kinds = ['heart', 'star', 'cross', 'flame', 'drop'];
    s.grid = Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => ({ type: kinds[(r+c)%5], kind: kinds[(r+c)%5], special: null, createdBy: null })));
    if (findLegalMoves(s.grid).length) throw new Error('Fixture must be a dead board');
    localStorage.setItem('amazing-grace-matchmaker-v1', JSON.stringify(s));
  });
  await page.reload(); await page.waitForSelector('.tile');
  assert.match(await page.locator('#message').textContent(), /No moves remained/);
  assert.equal(await page.locator('#moves').textContent(), '20');
  await page.locator('#hint').click(); assert.equal(await page.locator('.hinted').count(), 2);
  // Corrupt saves must not prevent booting.
  await page.evaluate(() => localStorage.setItem('amazing-grace-matchmaker-v1', '{broken'));
  await page.reload(); await page.waitForSelector('.tile'); assert.equal(await page.locator('#moves').textContent(), '20');
  await page.goto('http://127.0.0.1:4174/src/game/star-matrix/index.html');
  await page.waitForSelector('.star-cell');
  assert.equal(await page.locator('.star-cell').count(), 49);
  await page.locator('#reset-btn').click();
  assert.equal(await page.locator('#score').textContent(), '0');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto('http://127.0.0.1:4174/stories/');
  assert.equal(await page.locator('main li').count(), 2);
  for (const href of await page.locator('main li a').evaluateAll(a => a.map(x => x.href))) {
    await page.goto(href); assert.equal(await page.locator('article section').count(), href.includes('the-matrix-of-conscience') ? 1 : 6);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.goto('http://127.0.0.1:4174/audio-library/');
  assert.equal(await page.locator('audio').count(), 6);
  assert.equal(await page.locator('a[download]').count(), 20);
  for (const href of await page.locator('a[download]').evaluateAll(a => a.map(x => x.href))) {
    const response = await page.request.get(href); assert.equal(response.status(), 200);
    assert.ok(response.headers()['content-type'].startsWith('audio/'));
  }
  const downloadReady = page.waitForEvent('download');
  await page.locator('a[download]').first().click(); const download = await downloadReady;
  assert.match(download.suggestedFilename(), /\.mp3$/); await download.cancel();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto('http://127.0.0.1:4174/listings/');
  assert.equal(await page.locator('.listing').count(), 2);
  assert.equal(await page.locator('#clearwater').count(), 1);
  assert.match(await page.locator('meta[name="description"]').getAttribute('content'), /currently fully booked/i);
  assert.match(await page.locator('#tampa .booking-status').textContent(), /Booked for the next three months/);
  assert.match(await page.locator('#clearwater .booking-status').textContent(), /fully booked/i);
  assert.equal(await page.locator('.listing a[href*="pid="]').count(), 0);
  assert.equal(await page.locator('.jump a[href="#tampa"]').count(), 1);
  assert.equal(await page.locator('.jump a[href="#clearwater"]').count(), 1);
  assert.ok(await page.locator('#tampa .gallery-section').count() >= 1);
  assert.equal(await page.locator('#clearwater-gallery').count(), 1);
  const galleryPhotos = await (await page.request.get('http://127.0.0.1:4174/listings/tampa-gallery.json')).json();
  assert.ok(galleryPhotos.length > 0);
  assert.equal(await page.locator('#tampa .gallery-photo').count(), galleryPhotos.length);
  assert.ok((await page.locator('#tampa .gallery-title').textContent()).includes(`${galleryPhotos.length} photos`));
  assert.equal(await page.locator('#tampa .price').innerText(), '$850\n/ month · previously advertised rate · utilities included');
  await page.locator('.gallery-photo').first().click();
  assert.ok(await page.locator('#photo-viewer').evaluate(d => d.open));
  await page.waitForFunction(() => document.querySelector('#full-photo').naturalWidth > 0);
  await page.keyboard.press('Escape'); assert.equal(await page.locator('#photo-viewer').evaluate(d => d.open), false);
  await page.locator('#tampa .gallery-photo').last().click();
  await page.locator('#next-photo').click();
  assert.equal(await page.locator('#photo-caption').textContent(), `Tampa · 1 of ${galleryPhotos.length}`);
  await page.keyboard.press('Escape');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator('.gallery img').evaluateAll(async images => { await Promise.all(images.map(async img => { img.loading = 'eager'; await img.decode(); })); });
  await page.screenshot({ path: 'artifacts/listings-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: 'artifacts/listings-desktop.png', fullPage: true });
  for (const href of await page.locator('.gallery-photo').evaluateAll(a => a.map(x => x.href))) {
    const response = await page.request.get(href); assert.equal(response.status(), 200);
    const extension = new URL(href).pathname.split('.').at(-1).toLowerCase();
    const contentTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
    assert.ok(contentTypes[extension], `Unexpected gallery image extension: ${extension}`);
    assert.equal(response.headers()['content-type'], contentTypes[extension]);
  }
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: render, hint, swap, cascade, invalid swap, save/reload, keyboard, level progression, mobile layout, swipes, restart, campaign completion, dead-board recovery, corrupt-save recovery; no console/network errors.');
} catch (error) { if (browser) { for (const context of browser.contexts()) for (const page of context.pages()) console.error(await page.locator('body').innerText()); } throw error; } finally { await browser?.close(); server.kill(); }
