import { expect, test } from '@playwright/test';

test('home navigation stays focused on rooms and rental information', async ({ page }) => {
  const home = await page.goto('/');
  expect(home?.status()).toBe(200);
  await expect(page).toHaveTitle(/Amazing Grace Home Living/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Space to belong.');
  await expect(page.locator('.hero').getByRole('link', { name: /Explore rooms/ })).toHaveAttribute('href', '/listings/');
  await expect(page.locator('#clearwater-featured img').first()).toHaveAttribute('src', '/assets/Clearwater/Kitchen.jpg');
  await expect(page.getByRole('heading', { name: /Explore. Compare./ })).toHaveCount(0);

  const mainNavigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(mainNavigation.getByRole('link', { name: 'Rooms' })).toBeVisible();
  await expect(mainNavigation.getByRole('link', { name: 'FAQ' })).toBeVisible();
  await expect(mainNavigation.getByRole('link', { name: 'Arcade' })).toHaveCount(0);
  await expect(mainNavigation.getByRole('link', { name: 'Blog' })).toHaveCount(0);
  await mainNavigation.getByRole('link', { name: 'Rooms' }).click();
  await expect(page).toHaveURL(/listings/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Three rooms and a house');
});

test('mobile menu contains only property site sections', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Mobile navigation' });
  const toggle = menu.getByLabel('Open navigation menu');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('link', { name: 'Rooms' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'FAQ' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Blog' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Library' })).toHaveCount(0);
  const aboutLink = menu.getByRole('link', { name: 'About Us' });
  await aboutLink.focus();
  await page.keyboard.press('Escape');
  await expect(aboutLink).toBeHidden();
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Enter');
  await aboutLink.click();
  await expect(aboutLink).toBeHidden();
  await expect(page.locator('#about')).toBeFocused();
  await expect(page).toHaveURL(/#about$/);
});

for (const route of ['/arcade/', '/lms/', '/toolbox/', '/faq/']) {
  test(`${route} renders on a narrow viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    if (route === '/lms/') {
      await expect(page.locator('[data-lesson="foundations"]')).toBeEnabled();
      await expect(page.locator('[data-lesson="tactics"]')).toBeDisabled();
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(375);
  });
}

test('sitemap, robots, neighborhood notes, and the availability inquiry are available', async ({ page }) => {
  const robots = await page.request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(robots.headers()['content-type'] || '').toContain('text/plain');
  const robotsText = await robots.text();
  expect(robotsText).toContain('Sitemap: https://www.amazinggracehl.org/sitemap.xml');
  expect(robotsText).toContain('Allow: /');
  expect(robotsText).not.toMatch(/^Disallow:/m);

  const sitemap = await page.request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()['content-type'] || '').toContain('xml');
  expect(await sitemap.text()).toContain('https://www.amazinggracehl.org/faq/');

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Where the rooms are.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Read the room FAQ' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await page.goto('/listings/#availability');
  const form = page.locator('[data-availability-inquiry]');
  await expect(page.getByRole('heading', { name: 'Ask about availability.' })).toBeVisible();
  await form.locator('#inquiry-name').fill('Ada Lovelace');
  await form.locator('#inquiry-email').fill('ada@example.com');
  await form.locator('#inquiry-property').selectOption({ label: '926 E Poinsettia Ave, Tampa' });
  await form.locator('#inquiry-timing').selectOption({ label: 'As soon as possible' });
  await form.locator('#inquiry-message').fill('Asking about the available Tampa room.');
  await form.locator('#inquiry-confirm').check();
  expect(await form.evaluate(node => (node as HTMLFormElement).checkValidity())).toBe(true);
  await expect(form).toHaveAttribute('action', 'mailto:info@amazinggracehl.org');

  await page.goto('/faq/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Questions about the rooms');
  await expect(page.getByRole('heading', { name: 'Which rooms are available?' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('both Tampa and Clearwater property sections and galleries are available', async ({ page }) => {
  await page.goto('/listings/');
  await expect(page.getByRole('heading', { name: '926 E Poinsettia Ave' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '118 S San Remo Ave' })).toBeVisible();
  const clearwater = page.locator('#clearwater');
  const photos = clearwater.locator('[data-city="Clearwater"] .gallery-photo');
  await expect(photos).toHaveCount(3);
  await expect(photos.first().locator('img')).toHaveAttribute('src', '/assets/Clearwater/Kitchen.jpg');
  await clearwater.locator('.gallery-photo').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /Close photo viewer/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('only curated Clearwater photos are published to the static site', async ({ page }) => {
  const kitchen = await page.request.get('/assets/Clearwater/Kitchen.jpg');
  expect(kitchen.status()).toBe(200);
  for (const file of ['COYV1031.JPG', 'RXKW9348.JPG']) {
    const response = await page.request.get('/assets/Clearwater/' + file);
    expect(response.status()).toBe(404);
  }
});

test('Matrix Defense opens Act IV directly on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/src/game/tower-defense/index.html?stage=sovereign');
  await expect(page.locator('#mission-status')).toContainText('Mission ready');
  await expect(page.locator('#stage-title')).toContainText('Act IV');
  await page.getByRole('button', { name: /Diplomacy/ }).click();
  await page.locator('#btn-wave').click();
  await expect(page.locator('#btn-wave')).toBeDisabled();
  await expect(page.locator('#wave')).toHaveText('10 / 12');
  await expect(page.getByRole('button', { name: 'Stage 1: Nexus' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('Signalkeepers role selection, journal navigation and active quest continuity work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto('/arcade/matrix-of-conscience/');
  expect(response?.status()).toBe(200);

  const start = page.getByRole('link', { name: 'Choose your role' });
  await expect(start).toBeVisible();
  await expect(page.locator('#journal-link')).toBeHidden();
  await start.click();
  await expect(page.locator('#role-title')).toBeFocused();

  await page.locator('[data-role="navigator"]').click();
  await expect(page.locator('#adventure')).toBeVisible();
  await expect(page.locator('#journal-link')).toBeVisible();

  await page.locator('[data-quest="echo-trail"]').click();
  await expect(page.locator('#quest-panel')).toBeVisible();
  await page.getByRole('link', { name: 'Continue adventure' }).click();
  await expect(page.locator('#quest-panel')).toBeVisible();
  await expect(page.locator('#quest-title')).toBeFocused();

  await page.locator('#journal-link').click();
  await expect(page.locator('#journal-title')).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
});


test('Intune course is discoverable and local progress survives a reload', async ({ page }) => {
  await page.goto('/lms/');
  await page.getByRole('link', { name: /Explore the Intune learning path/ }).click();
  await expect(page).toHaveURL(/\/lms\/microsoft-intune\//);
  await expect(page.getByRole('heading', { name: 'Make Intune operationally ready.' })).toBeVisible();
  await expect(page.locator('.module-card')).toHaveCount(3);
  await expect(page.getByText('0 of 3 modules marked complete')).toBeVisible();
  await page.locator('input[data-complete="reporting"]').check();
  await expect(page.getByText('1 of 3 modules marked complete')).toBeVisible();
  await page.reload();
  await expect(page.locator('input[data-complete="reporting"]')).toBeChecked();
  await page.locator('input[name="q1"][value="b"]').check();
  await page.locator('input[name="q2"][value="b"]').check();
  await page.locator('input[name="q3"][value="a"]').check();
  await page.getByRole('button', { name: 'Check my answers' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Score: 3/3' })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});


test('mobile room listings show current vacancies without an application link', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.locator('.hero .booking-status')).toContainText('Three rooms and a house available now.');
  await expect(page.locator('#clearwater-featured .booking-status')).toContainText('Room available now.');
  await page.getByRole('link', { name: /Explore rooms & photos/ }).click();
  await expect(page).toHaveURL(/listings/);
  await expect(page.locator('.home-card')).toHaveCount(4);
  const tampaPhotos = page.locator('#tampa .gallery-photo:visible');
  await expect(tampaPhotos).toHaveCount(5);
  await page.getByRole('button', { name: 'Show all 16 photos' }).click();
  await expect(tampaPhotos).toHaveCount(16);
  await expect(page.locator('#largo .subtitle')).toContainText('House for rent');
  await expect(page.locator('#largo-1142 .subtitle')).toContainText('Room for rent');
  await expect(page.locator('#largo-1142')).toContainText('$1,503 to move in');
  await expect(page.locator('#tampa')).toContainText('$1,240 to move in');
  await expect(page.locator('#clearwater')).toContainText('$1,165 to move in');
  await expect(page.locator('#tampa .booking-status')).toContainText('Room available now.');
  await expect(page.locator('#clearwater .booking-status')).toContainText('Room available now.');
  await expect(page.getByRole('link', { name: /Apply for Tampa/ })).toHaveCount(0);
  await expect(page.locator('a[href*="ApplyNow.aspx"]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(375);
});
