/**
 * Renders the README screenshots from the production build in headless
 * Chromium. Start `npx vite preview --port 4173` first, then:
 *
 *   CHROMIUM_PATH=/path/to/chromium node scripts/screenshots.ts
 */
import { chromium, devices, type Page } from '@playwright/test';

const base = process.env.BASE_URL ?? 'http://localhost:4173/';
const out = new URL('../docs/images/', import.meta.url).pathname;
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function open(page: Page, id: string): Promise<void> {
  await page.click('#btn-library');
  await page.click(`[data-id="${id}"]`);
  await page.waitForSelector('#verdict:not(.pending)');
}

async function fold(page: Page, pct: number, ms = 6000): Promise<void> {
  await page.locator('#fold').fill(String(pct));
  await page.locator('#fold').dispatchEvent('input');
  await page.waitForTimeout(ms);
}

const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await page.goto(base);
await page.evaluate(() => {
  localStorage.clear();
});
await page.goto(base);
await page.waitForSelector('#verdict:not(.pending)');
await page.waitForFunction(
  () =>
    (
      window as unknown as { foldwise: { foldStateForTests: () => { done: boolean } } }
    ).foldwise.foldStateForTests().done,
  null,
  { timeout: 60_000 },
);
await fold(page, 88, 2500);
await page.screenshot({ path: `${out}hero.jpg`, type: 'jpeg', quality: 86 });
await page.check('#show-layers');
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}layers.jpg`, type: 'jpeg', quality: 86 });
await page.uncheck('#show-layers');
await page.click('#tab-flat');
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}flat.jpg`, type: 'jpeg', quality: 86 });
await open(page, 'bad-twist');
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}bad-twist.jpg`, type: 'jpeg', quality: 86 });
await open(page, 'blb-fail');
await page.hover('#issues .issue');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}vertex.jpg`, type: 'jpeg', quality: 86 });
await page.click('#tab-3d');
await open(page, 'miura');
await fold(page, 65);
await page.screenshot({ path: `${out}miura.jpg`, type: 'jpeg', quality: 86 });
await page.click('#btn-library');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}library.jpg`, type: 'jpeg', quality: 86 });

const phone = await browser.newPage({ ...devices['Pixel 7'] });
await phone.goto(base);
await phone.evaluate(() => {
  localStorage.clear();
});
await phone.goto(base);
await phone.waitForSelector('#verdict:not(.pending)');
await fold(phone, 85);
await phone.screenshot({ path: `${out}phone.jpg`, type: 'jpeg', quality: 86 });
await browser.close();
console.info('Screenshots written to docs/images/');
