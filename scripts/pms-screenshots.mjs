import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const outDir = '/opt/cursor/artifacts';
const port = 4181;
const qwenPort = 4199;
const dataFile = join(tmpdir(), `pms-screenshots-${process.pid}.json`);

const qwen = createServer((request, response) => {
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    let user = '';
    try {
      const body = JSON.parse(raw || '{}');
      user = body.messages?.filter(message => message.role === 'user').map(message => message.content).join('\n') || '';
    } catch {
      user = '';
    }
    const rent = user.match(/\$\d[\d,]*/);
    const content = user.includes('"urgency"')
      ? '{"urgency":"normal","note":"Sample triage. A person still chooses the urgency."}'
      : `Draft for staff review. ${rent ? `Keep the recorded rent of ${rent[0]} per month.` : 'Use only the facts already on the listing.'} Utilities and terms stay as recorded. Do not publish this until a person saves it.`;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
});

await new Promise(resolve => qwen.listen(qwenPort, '127.0.0.1', resolve));

const child = spawn(process.execPath, ['scripts/pms-dev.mjs'], {
  env: {
    ...process.env,
    PORT: String(port),
    PMS_DATA_FILE: dataFile,
    PMS_ALLOW_DEV_LOGIN: '1',
    PMS_DEV_LOGIN_SECRET: 'local-demo',
    PMS_STAFF_EMAILS: 'sheila@example.com',
    PMS_SESSION_SECRET: 'local-dev-session-secret',
    PMS_SEED_REMOTE: '',
    DATABASE_URL: '',
    POSTGRES_URL: '',
    QWEN_BASE_URL: `http://127.0.0.1:${qwenPort}/v1`,
    QWEN_MODEL: 'qwen-screenshot-stub',
  },
  stdio: 'inherit',
});

async function stop() {
  child.kill('SIGTERM');
  await new Promise(resolve => qwen.close(resolve));
}

try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/pms/health`);
      if (response.ok) break;
    } catch {
      // Server is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }

  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const board = await fetch(`http://127.0.0.1:${port}/api/pms/public/vacancies`);
  const boardJson = await board.json();
  if (!board.ok || boardJson.listings?.length !== 2) throw new Error('Vacancy board did not return the two published rooms.');
  const vacancyPage = await fetch(`http://127.0.0.1:${port}/vacancies/`);
  if (!vacancyPage.ok) throw new Error('Vacancy page did not load.');
  await page.goto(`http://127.0.0.1:${port}/manage/`, { waitUntil: 'domcontentloaded' });
  await page.fill('#staff-email', 'sheila@example.com');
  await page.fill('#staff-secret', 'local-demo');
  await page.getByRole('button', { name: 'Sign in on this computer' }).click();
  await page.getByTestId('dashboard').waitFor();
  await page.screenshot({ path: join(outDir, 'pms-dashboard.png') });

  await page.goto(`http://127.0.0.1:${port}/manage/#/listings/list_tampa`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Draft description with Qwen' }).click();
  await page.getByTestId('qwen-draft').waitFor();
  await page.getByTestId('qwen-draft').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(outDir, 'pms-listing-qwen.png') });

  await page.getByTestId('marketplace-helper').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(outDir, 'pms-marketplace.png') });

  await page.goto(`http://127.0.0.1:${port}/manage/#/inbox`, { waitUntil: 'networkidle' });
  await page.getByTestId('inbox').waitFor();
  await page.screenshot({ path: join(outDir, 'pms-inbox.png') });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`http://127.0.0.1:${port}/manage/#/dashboard`, { waitUntil: 'networkidle' });
  await page.getByTestId('dashboard').waitFor();
  await page.screenshot({ path: join(outDir, 'pms-dashboard-phone.png') });
  await browser.close();
  console.log(`Screenshots saved in ${outDir}`);
} finally {
  await stop();
}
