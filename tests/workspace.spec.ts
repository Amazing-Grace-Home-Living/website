import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const workspacePath = process.env.WORKSPACE_PATH || '/workspace/index.html';
const directoryPath = process.env.WORKSPACE_DIRECTORY || '/toolbox/';

test('workspace keeps notes, analyzes them, and preserves JSON numbers', async ({ page }) => {
  await page.addInitScript(() => { if (localStorage.getItem('voj-study-notes-v1') === null) localStorage.setItem('voj-study-notes-v1', 'Existing note'); });
  await page.goto(workspacePath);
  await expect(page.locator('#notes-input')).toHaveValue('Existing note');
  await page.locator('#notes-input').fill('A short note. Another sentence.');
  await expect(page.locator('#notes-status')).toContainText('Saved');
  await page.reload();
  await expect(page.locator('#notes-input')).toHaveValue('A short note. Another sentence.');
  await page.getByRole('button', { name: 'Analyze notes' }).click();
  await expect(page.locator('#words')).toHaveText('5');
  await expect(page.locator('#sentences')).toHaveText('2');
  await page.locator('#json-input').fill('{"id":9007199254740993,"id":2}');
  await page.getByRole('button', { name: 'Format JSON' }).click();
  await expect(page.locator('#json-output')).toHaveValue(/9007199254740993/);
  await page.getByRole('button', { name: 'Minify' }).click();
  await expect(page.locator('#json-output')).toHaveValue('{"id":9007199254740993,"id":2}');
  await page.locator('#json-input').fill('{broken}');
  await page.getByRole('button', { name: 'Format JSON' }).click();
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#json-output')).toHaveValue('');
});

test('imports, backups, and unavailable storage remain usable', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('blocked'); }; });
  await page.goto(workspacePath);
  await page.locator('#notes-file').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('Imported note') });
  await expect(page.locator('#notes-input')).toHaveValue('Imported note');
  await expect(page.locator('#notes-status')).toContainText('Couldn’t save locally');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .txt' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe('my-notes.txt');
  expect(await readFile(await saved.path(), 'utf8')).toBe('Imported note');
  await page.locator('#json-file').setInputFiles({ name: 'input.json', mimeType: 'application/json', buffer: Buffer.from('{"ok":true}') });
  await page.getByRole('button', { name: 'Format JSON' }).click();
  await expect(page.locator('#json-output')).toHaveValue(/\"ok\": true/);
});

test('workspace is usable at a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(workspacePath);
  await expect(page.getByRole('heading', { name: 'Think, write, and build.' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('link', { name: 'JSON workbench' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#json$/);
});


test('another tab does not overwrite an unsaved draft silently', async ({ page, context }) => {
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => original(handler, delay === 300 ? 60000 : delay, ...args)) as typeof window.setTimeout;
  });
  await page.goto(workspacePath);
  await page.locator('#notes-input').fill('My unsaved draft');
  const other = await context.newPage();
  await other.goto(workspacePath);
  await other.evaluate(() => localStorage.setItem('voj-study-notes-v1', 'Another tab version'));
  await expect(page.locator('#notes-conflict')).toBeVisible();
  await expect(page.locator('#notes-input')).toHaveValue('My unsaved draft');
  await page.getByRole('button', { name: 'Keep this draft' }).click();
  await expect.poll(() => other.evaluate(() => localStorage.getItem('voj-study-notes-v1'))).toBe('My unsaved draft');
  await page.locator('#notes-input').fill('Another draft');
  await other.evaluate(() => localStorage.setItem('voj-study-notes-v1', 'Newer other-tab note'));
  await expect(page.locator('#notes-conflict')).toBeVisible();
  await page.getByRole('button', { name: 'Use other tab’s notes' }).click();
  await expect(page.locator('#notes-input')).toHaveValue('Newer other-tab note');
  await other.close();
});


test('the tools directory opens the shared workspace', async ({ page }) => {
  await page.goto(directoryPath);
  const link = page.getByRole('link', { name: /Browser Workspace/ }).first();
  await expect(link).toHaveAttribute('href', '/workspace/index.html');
  await link.click();
  await expect(page).toHaveURL(/\/workspace\/index\.html$/);
  await expect(page.getByRole('heading', { name: 'Think, write, and build.' })).toBeVisible();
});
