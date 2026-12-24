import { expect, test } from '@playwright/test';

const room = { id: 'synthetic', title: 'Synthetic room', address: 'Example address', city: 'Test', region: 'FL', rentCents: 97500, description: '', photos: [] };

for (const width of [375, 1280]) {
  test(`vacancy fallback with unavailable feed at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    let posts = 0;
    await page.route('**/api/pms/public/vacancies', route => route.fulfill({ status: 404, body: 'Unavailable' }));
    await page.route('**/api/pms/public/inquiries', route => { posts++; return route.abort(); });
    await page.goto('/vacancies/');
    await expect(page.locator('#vacancy-list')).toContainText('unavailable right now');
    await expect(page.locator('#vacancy-form')).toBeHidden();
    await expect(page.locator('#vacancy-form button[type="submit"]')).toBeDisabled();
    await expect(page.locator('#inquiry-fallback a')).toHaveAttribute('href', '/listings/#availability');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.locator('#inquiry-fallback a').click();
    await expect(page).toHaveURL(/listings\/#availability$/);
    await expect(page.getByRole('heading', { name: 'Ask about availability.' })).toBeVisible();
    expect(posts).toBe(0);
  });

  for (const outcome of ['HTML', 'empty JSON', 'confirmed JSON']) {
    test(`vacancy inquiry ${outcome} at ${width}px preserves or resets text correctly`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.route('**/api/pms/public/vacancies', route => route.fulfill({ json: { configured: true, listings: [room] } }));
      let posts = 0;
      await page.route('**/api/pms/public/inquiries', route => {
        posts++;
        if (outcome === 'HTML') return route.fulfill({ contentType: 'text/html', body: '<p>Fallback</p>' });
        return route.fulfill({ json: outcome === 'confirmed JSON' ? { ok: true } : {} });
      });
      await page.goto('/vacancies/');
      const form = page.locator('#vacancy-form');
      await expect(form).toBeVisible();
      await form.locator('#inquiry-name').fill('Synthetic');
      await form.locator('#inquiry-email').fill('synthetic@example.invalid');
      await form.locator('#inquiry-message').fill('Synthetic test only');
      await form.locator('#inquiry-consent').check();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await form.getByRole('button', { name: 'Send inquiry' }).click();
      const status = form.locator('#inquiry-status');
      if (outcome === 'confirmed JSON') {
        await expect(status).toContainText('Inquiry received.');
        await expect(form.locator('#inquiry-message')).toHaveValue('');
      } else {
        await expect(status).toContainText('could not confirm receipt');
        await expect(status).not.toContainText('Inquiry received.');
        await expect(form.locator('#inquiry-message')).toHaveValue('Synthetic test only');
        await expect(page.locator('#inquiry-fallback a')).toBeVisible();
      }
      expect(posts).toBe(1);
    });
  }
}
