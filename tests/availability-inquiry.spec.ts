import { expect, test } from '@playwright/test';

const properties = [
  ['Ask about the Tampa room', '926 E Poinsettia Ave, Tampa'],
  ['Ask about the Clearwater room', '118 S San Remo Ave, Clearwater'],
  ['Ask about 1142 in Largo', '1142 · Largo (upcoming)'],
  ['Ask about 1144 in Largo', '1144 · Largo'],
];

for (const width of [375, 1280]) {
  test(`Rooms CTA keeps each exact property and existing form draft at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/listings/#availability');
    const residence = page.getByLabel('Residence');
    const form = page.locator('[data-availability-inquiry]');
    await expect(residence).toHaveValue('');
    await form.getByLabel('Name', { exact: true }).fill('QA Example');
    await form.getByLabel('Note (optional)').fill('Synthetic test note');
    for (const [label, value] of properties) {
      const link = page.getByRole('link', { name: label, exact: true });
      await expect(link).toHaveAttribute('href', '#availability');
      await link.focus();
      await page.keyboard.press('Enter');
      await expect(residence).toHaveValue(value);
      await expect(residence).toBeFocused();
      await expect(page).toHaveURL(/#availability$/);
      await expect(form.getByLabel('Name', { exact: true })).toHaveValue('QA Example');
      await expect(form.getByLabel('Note (optional)')).toHaveValue('Synthetic test note');
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const bounds = await form.getByRole('button', { name: 'Copy inquiry' }).boundingBox();
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
  });

  test(`Room inquiry copy and manual fallback at ${width}px never sends email`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript(() => {
      let shouldReject = false;
      let lastCopy = '';
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            if (shouldReject) throw new Error('Clipboard denied for synthetic test');
            lastCopy = text;
          },
        },
      });
      Object.assign(window, { qaCopy: { read: () => lastCopy, reject: () => { shouldReject = true; } } });
    });
    await page.goto('/listings/#availability');
    const form = page.locator('[data-availability-inquiry]');
    const copy = form.getByRole('button', { name: 'Copy inquiry' });
    await copy.click();
    await expect(form.getByRole('status')).toHaveText('');
    await expect(form.locator('[data-inquiry-draft]')).toBeHidden();
    await form.getByLabel('Name', { exact: true }).fill('QA Example');
    await form.getByLabel('Email', { exact: true }).fill('qa@example.invalid');
    await page.getByRole('link', { name: 'Ask about 1144 in Largo' }).click();
    await form.getByLabel('Timing you have in mind').selectOption('As soon as possible');
    await form.getByLabel('Note (optional)').fill('A & B\nCafé');
    await form.getByLabel('I understand availability', { exact: false }).check();
    await copy.click();
    await expect(form.getByRole('status')).toContainText('Inquiry copied');
    const clipboardText = await page.evaluate(() => (window as unknown as { qaCopy: { read(): string } }).qaCopy.read());
    expect(clipboardText).toContain('To: info@amazinggracehl.org\r\nSubject: Room availability inquiry');
    expect(clipboardText).toContain('Property: 1144 · Largo');
    expect(clipboardText).toContain('A & B\r\nCafé');
    const href = await page.locator('[data-inquiry-email-link]').getAttribute('href');
    expect(new URL(href!).searchParams.get('body')).toContain('Property: 1144 · Largo');
    expect(new URL(href!).searchParams.get('body')).toContain('A & B\r\nCafé');
    await page.evaluate(() => (window as unknown as { qaCopy: { reject(): void } }).qaCopy.reject());
    await page.getByRole('link', { name: 'Ask about 1142 in Largo' }).click();
    await copy.click();
    await expect(form.getByRole('status')).toContainText('Could not copy automatically');
    const draft = form.getByLabel('Copy this draft into your email or webmail');
    await expect(draft).toBeVisible();
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(/Property: 1142 · Largo \(upcoming\)/);
    expect(await draft.evaluate((node: HTMLTextAreaElement) => node.readOnly && node.selectionStart === 0 && node.selectionEnd === node.value.length)).toBe(true);
    await form.getByLabel('Note (optional)').fill('Edited note');
    await expect(draft).toBeHidden();
    await expect(draft).toHaveValue('');
    await expect(page.locator('[data-inquiry-email-link]')).toHaveAttribute('href', 'mailto:info@amazinggracehl.org?subject=Room%20availability%20inquiry');
    await expect(page).toHaveURL(/\/listings\/#availability$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('FAQ uses shared copy UI; direct anchor stays blank', async ({ page }) => {
  await page.goto('/faq/#availability');
  await expect(page.getByLabel('Residence')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Copy inquiry' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Email an availability inquiry' })).toBeVisible();
  await expect(page.locator('[data-availability-inquiry]')).toHaveAttribute('action', 'mailto:info@amazinggracehl.org');
});

test('Rooms with JS disabled retains ordinary anchors and native mailto form', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto('/listings/');
  await page.getByRole('link', { name: 'Ask about 1144 in Largo' }).click();
  await expect(page).toHaveURL(/#availability$/);
  await expect(page.getByLabel('Residence')).toHaveValue('');
  await expect(page.locator('[data-inquiry-copy]')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Email an availability inquiry' })).toBeVisible();
  await context.close();
});
