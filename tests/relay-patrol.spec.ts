import { expect, test } from '@playwright/test';

test('the arcade opens the story and Relay Patrol directly on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/arcade/');
  await page.getByRole('link', { name: 'Play the Signalkeepers story' }).click();
  await expect(page).toHaveURL(/\/arcade\/matrix-of-conscience\/$/);
  await expect(page.getByRole('link', { name: 'Choose your role' })).toBeVisible();

  await page.goto('/arcade/');
  await page.getByRole('link', { name: 'Play Relay Patrol' }).click();
  await expect(page).toHaveURL(/\/arcade\/relay-patrol\/$/);
  await expect(page.getByRole('heading', { name: 'Relay Patrol' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('Relay Patrol stops held keyboard and pointer movement after focus or input changes', async ({ page }) => {
  await page.clock.install();
  await page.goto('/arcade/relay-patrol/');
  const board = page.locator('canvas');
  await page.getByRole('button', { name: 'Start patrol' }).click();
  await expect(board).toBeFocused();

  const shipX = () => board.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 366, canvas.width, 1).data;
    const ship = [];
    for (let x = 0; x < canvas.width; x++) {
      if (pixels[4 * x] === 126 && pixels[4 * x + 1] === 232 && pixels[4 * x + 2] === 223) ship.push(x);
    }
    return (ship[0] + ship[ship.length - 1]) / 2;
  });

  await page.clock.runFor(32);
  const start = await shipX();
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(128);
  expect(await shipX()).toBeGreaterThan(start);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Left' })).toBeFocused();
  const afterTab = await shipX();
  await page.clock.runFor(128);
  expect(await shipX()).toBeCloseTo(afterTab, 0);
  await page.keyboard.up('ArrowRight');

  const left = page.getByRole('button', { name: 'Left' });
  await left.hover();
  await page.mouse.down();
  await page.clock.runFor(128);
  expect(await shipX()).toBeLessThan(afterTab);
  await page.mouse.up();
  const afterRelease = await shipX();
  await page.clock.runFor(128);
  expect(await shipX()).toBeCloseTo(afterRelease, 0);
});
