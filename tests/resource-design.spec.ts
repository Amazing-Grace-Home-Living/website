import { expect, test } from '@playwright/test';

test('landscape photo viewer keeps controls visible and returns keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 300 });
  await page.goto('/listings/');
  const photos = page.locator('#clearwater .gallery-photo');
  const opener = photos.first();
  const lastAlt = await photos.last().locator('img').getAttribute('alt');
  expect(lastAlt).toBeTruthy();
  await opener.focus();
  await opener.press('Enter');

  const viewer = page.getByRole('dialog', { name: 'Property photo viewer' });
  await expect(viewer.getByRole('button', { name: 'Close photo viewer' })).toBeFocused();
  await expect(viewer.getByRole('status')).toHaveText('Clearwater · 1 of 3');
  await page.keyboard.press('ArrowLeft');
  await expect(viewer.getByRole('status')).toHaveText('Clearwater · 3 of 3');
  await expect(viewer.getByRole('img')).toHaveAttribute('alt', lastAlt!);
  const next = await viewer.getByRole('button', { name: /Next/ }).boundingBox();
  expect(next!.y + next!.height).toBeLessThanOrEqual(300);
  expect(next!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(opener).toBeFocused();
});

test('learning hub jump links and Intune mobile navigation remain keyboard accessible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/lms/');
  const skip = page.getByRole('link', { name: 'Skip to learning content' });
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#learning-content')).toBeFocused();

  const jump = page.getByRole('navigation', { name: 'On this learning page' });
  await jump.getByRole('link', { name: 'Intune training' }).click();
  await expect(page).toHaveURL(/#endpoint-training$/);
  await page.getByRole('link', { name: /Explore the Intune learning path/ }).click();
  const nav = page.getByRole('navigation', { name: 'Mobile navigation' });
  await expect(nav.getByRole('link', { name: 'Back to LMS' })).toBeVisible();
  await nav.getByLabel('Open navigation menu').press('Enter');
  await expect(nav.getByRole('link', { name: 'Library' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('archived recordings and console drafts are not published', async ({ page }) => {
  for (const path of ['/audio-library/', '/audio-library/catalog.json', '/assets/audio/victory.mp3', '/assets/audio/badge.mp3', '/assets/Apps/Firebase-sync.js']) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
  // The pictures the rental pages use are still published.
  for (const path of ['/assets/home/site-icon.webp', '/assets/Tampa/Bedroom.webp', '/assets/Clearwater/Room.jpg']) {
    expect((await page.request.get(path)).ok(), path).toBe(true);
  }
});
