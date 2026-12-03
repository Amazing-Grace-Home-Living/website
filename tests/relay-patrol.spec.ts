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

test('Relay Patrol pauses without losing shields or continuing animation in another window', async ({ page }) => {
  await page.clock.install();
  await page.goto('/arcade/relay-patrol/');
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.fillRect;
    (window as any).patrolDraws = 0;
    CanvasRenderingContext2D.prototype.fillRect = function (...args: Parameters<typeof draw>) {
      (window as any).patrolDraws++;
      return draw.apply(this, args);
    };
  });
  await page.getByRole('button', { name: 'Start patrol' }).click();
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(128);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByRole('button', { name: 'Resume patrol' })).toBeVisible();
  const before = await page.locator('#score').textContent();
  const draws = await page.evaluate(() => (window as any).patrolDraws);
  await page.clock.runFor(60_000);
  await expect(page.locator('#score')).toHaveText(before!);
  expect(await page.evaluate(() => (window as any).patrolDraws)).toBe(draws);
  await page.keyboard.up('ArrowRight');
  await page.getByRole('button', { name: 'Resume patrol' }).click();
  await expect(page.locator('canvas')).toBeFocused();
  await page.clock.runFor(128);
  expect(await page.evaluate(() => (window as any).patrolDraws)).toBeGreaterThan(draws);
  await expect(page.locator('#score')).toHaveText(before!);
});

test('arcade tools offer one extension download and the built ZIP is valid', async ({ page }) => {
  await page.goto('/arcade/tools/');
  await expect(page.getByRole('heading', { name: 'Nexus Toolbox Extension (Chrome)' })).toHaveCount(1);
  const response = await page.request.get('/downloads/NexusToolboxExtension.zip');
  expect(response.status()).toBe(200);
  expect((await response.body()).subarray(0, 2).toString()).toBe('PK');
  await page.goto('/toolbox/');
  expect(await page.locator('body').innerText()).not.toMatch(/Ã|Â|â€/);
  await expect(page.locator('a[href*="tealchime"]')).toHaveCount(0);
});

test('Relay Patrol saves a completed-round best and restores it after reload', async ({ page }) => {
  await page.clock.install();
  await page.goto('/arcade/relay-patrol/');
  await page.getByRole('button', { name: 'Start patrol' }).click();
  await page.keyboard.down('Space');
  await page.clock.runFor(2500);
  await page.keyboard.up('Space');
  await expect(page.locator('#score')).not.toContainText('Score 0 ');
  await page.clock.runFor(90_000);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  const best = await page.locator('#best-score').textContent();
  expect(best).not.toBe('Best completed round: 0');
  await page.reload();
  await expect(page.locator('#best-score')).toHaveText(best!);
});

test('Relay Patrol ignores corrupt high scores and still plays with blocked storage', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('amazing-grace-relay-patrol-best-v1', 'Infinity');
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  });
  await page.clock.install();
  await page.goto('/arcade/relay-patrol/');
  await expect(page.locator('#best-score')).toHaveText('Best completed round: 0');
  await page.getByRole('button', { name: 'Start patrol' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Resume patrol' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Pause patrol' })).toBeVisible();
  await page.keyboard.down('Space');
  await page.clock.runFor(2500);
  await page.keyboard.up('Space');
  await page.clock.runFor(90_000);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  await expect(page.locator('#save-status')).toContainText('Could not save');
});

test('Relay Patrol challenge has its own score and locks its mode during a round', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('amazing-grace-relay-patrol-best-v1', '1100');
    localStorage.setItem('amazing-grace-relay-patrol-challenge-best-v1', '4400');
  });
  await page.clock.install();
  await page.goto('/arcade/relay-patrol/');
  const mode = page.getByLabel('Patrol mode');
  await expect(page.locator('#best-score')).toContainText('1100');
  await mode.selectOption('challenge');
  await expect(page.locator('#best-score')).toContainText('4400');
  await expect(page.locator('#score')).toContainText('Shields 2');
  await page.getByRole('button', { name: 'Start patrol' }).click();
  await expect(mode).toBeDisabled();
  await page.clock.runFor(30_000);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  await expect(mode).toBeEnabled();
  await mode.selectOption('standard');
  await expect(page.locator('#score')).toContainText('Shields 3');
  await expect(page.locator('#best-score')).toContainText('1100');
});

test('Relay Patrol Holdout tracks a six-wave best separately', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('amazing-grace-relay-patrol-best-v1', '1100');
    localStorage.setItem('amazing-grace-relay-patrol-holdout-best-v1', '7200');
  });
  await page.goto('/arcade/relay-patrol/');
  const mode = page.getByLabel('Patrol mode');
  await mode.selectOption('holdout');
  await expect(page.locator('#best-score')).toContainText('7200');
  await expect(page.locator('#score')).toContainText('Shields 2');
  await expect(page.locator('#status')).toContainText('6 waves');
  await page.getByRole('button', { name: 'Start patrol' }).click();
  await expect(mode).toBeDisabled();
});
