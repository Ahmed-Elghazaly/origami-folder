import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

/** Collect page errors and any request that leaves the page's own origin. */
function watch(page: Page): { errors: string[]; outside: string[] } {
  const errors: string[] = [];
  const outside: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (
      !['localhost', '127.0.0.1'].includes(u.hostname) &&
      !u.protocol.startsWith('data') &&
      !u.protocol.startsWith('blob')
    )
      outside.push(r.url());
  });
  return { errors, outside };
}

async function openPattern(page: Page, id: string): Promise<void> {
  await page.click('#btn-library');
  await page.click(`[data-id="${id}"]`);
}

/** Paper coordinates (unit square) → page coordinates on the editor canvas. */
async function paperPoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([px, py]) => {
      const app = (
        window as unknown as {
          foldwise: { cpViewForTests: () => { toScreen: (p: [number, number]) => [number, number] } };
        }
      ).foldwise;
      const c = document.querySelector('#cp-canvas') as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      const s = app.cpViewForTests().toScreen([px as number, py as number]);
      return { x: r.left + s[0], y: r.top + s[1] };
    },
    [x, y],
  );
}

async function drag(page: Page, a: [number, number], b: [number, number]): Promise<void> {
  const p = await paperPoint(page, ...a);
  const q = await paperPoint(page, ...b);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 });
  await page.mouse.move(q.x, q.y, { steps: 4 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.goto('/');
});

test('opens on the crane and finds its five flat-folded states', async ({ page }) => {
  const w = watch(page);
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  await expect(page.locator('#verdict-sub')).toContainText('5 ways');
  await expect(page.locator('#stats')).toContainText('892');
  await page.click('#tab-flat');
  await expect(page.locator('#state-label')).toHaveText('State 1 of 5');
  await page.click('#state-next');
  await expect(page.locator('#state-label')).toHaveText('State 2 of 5');
  expect(w.errors).toEqual([]);
  expect(w.outside).toEqual([]);
});

test('drawing: a valley folds flat, a crossing mountain breaks Maekawa', async ({ page }) => {
  await page.click('#btn-new');
  await page.click('[data-tool="V"]');
  await drag(page, [0.5, 0], [0.5, 1]);
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  await page.click('[data-tool="M"]');
  await drag(page, [0, 0.5], [1, 0.5]);
  await expect(page.locator('#verdict-title')).toHaveText('Can’t fold flat');
  await expect(page.locator('#issues')).toContainText('Maekawa');
  // Swap one half of the mountain: 3 mountains and 1 valley fold flat.
  await page.click('[data-tool="flip"]');
  const p = await paperPoint(page, 0.25, 0.5);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  await page.click('#btn-undo');
  await expect(page.locator('#verdict-title')).toHaveText('Can’t fold flat');
});

test('the bad twist passes every vertex test but its layers can’t be stacked', async ({ page }) => {
  await openPattern(page, 'bad-twist');
  await expect(page.locator('#verdict-title')).toHaveText('Can’t fold flat');
  await expect(page.locator('#checks li').nth(0)).toContainText('Every vertex folds flat');
  await expect(page.locator('#issues')).toContainText('These 5 faces can’t be stacked');
});

test('a Kawasaki failure names the angles', async ({ page }) => {
  await openPattern(page, 'kawasaki-fail');
  await expect(page.locator('#issues')).toContainText('181.40°');
  await page.click('#tab-flat');
  await expect(page.locator('#flat-msg')).toBeVisible();
});

test('the 3D view folds when the slider moves', async ({ page }) => {
  await openPattern(page, 'bird-base');
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  const canvas = page.locator('#three-wrap canvas');
  await page.waitForTimeout(800);
  const before = await canvas.screenshot();
  await page.locator('#fold').fill('80');
  await page.locator('#fold').dispatchEvent('input');
  await expect(page.locator('#fold-out')).toHaveText('80%');
  await page.waitForTimeout(3000);
  const after = await canvas.screenshot();
  expect(Buffer.compare(before, after)).not.toBe(0);
});

interface FoldState {
  done: boolean;
  reach: number;
  reachedExact: boolean | null;
  shown: number;
  maxZ: number;
  x: number[];
}
const foldState = (page: Page): Promise<FoldState> =>
  page.evaluate(() =>
    (window as unknown as { foldwise: { foldStateForTests: () => FoldState } }).foldwise.foldStateForTests(),
  );

async function foldTo(page: Page, percent: number): Promise<FoldState> {
  await page.locator('#fold').fill(String(percent));
  await page.locator('#fold').dispatchEvent('input');
  await expect
    .poll(async () => (await foldState(page)).shown, { timeout: 10_000 })
    .toBeCloseTo(percent / 100, 6);
  return foldState(page);
}

// Regression: the crane used to shake and tangle in the 3D view when it was folded and unfolded.
test('the crane folds to its flat shape and back to flat, the same way both ways, without shaking', async ({
  page,
}) => {
  await expect(page.locator('#cp-title')).toContainText('crane', { ignoreCase: true });
  await expect.poll(async () => (await foldState(page)).done, { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#sim-status')).toContainText('exactly on the flat-folded shape');
  const up = await foldTo(page, 50);
  const full = await foldTo(page, 100);
  expect(full.reachedExact).toBe(true);
  await page.waitForTimeout(400);
  expect((await foldState(page)).x).toEqual(full.x); // at rest: nothing moves
  const down = await foldTo(page, 50);
  expect(down.x).toEqual(up.x); // unfolding retraces folding
  const flat = await foldTo(page, 0);
  expect(flat.maxZ).toBeLessThan(1e-5);
});

test('shows the solved layers apart in 3D', async ({ page }) => {
  const w = watch(page);
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  await expect(page.locator('#show-layers')).toBeEnabled();
  const canvas = page.locator('#three-wrap canvas');
  await page.waitForTimeout(500);
  const before = await canvas.screenshot();
  await page.check('#show-layers');
  await expect(page.locator('#layers-note')).toContainText('State 1');
  await expect(page.locator('#fold')).toBeDisabled();
  await page.waitForTimeout(1500);
  const after = await canvas.screenshot();
  expect(Buffer.compare(before, after)).not.toBe(0);
  await page.uncheck('#show-layers');
  await expect(page.locator('#fold')).toBeEnabled();
  expect(w.errors).toEqual([]);
});

test('a share link opens the same pattern', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await openPattern(page, 'bird-base');
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  await page.click('#btn-share');
  await expect(page.locator('#share-link')).toHaveValue(/#p=z[A-Za-z0-9_-]+$/);
  const link = await page.locator('#share-link').inputValue();
  const hash = link.slice(link.indexOf('#'));
  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.goto('/' + hash);
  await expect(page.locator('#cp-title')).toHaveText('Bird base');
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  await page.goto('/#p=zBROKEN');
  await expect(page.locator('#verdict-title')).toHaveText('Couldn’t open that link');
});

test('saves a FOLD file and opens it again', async ({ page }) => {
  await openPattern(page, 'miura');
  await page.click('#btn-export');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="fold"]')]);
  const path = await download.path();
  expect(download.suggestedFilename()).toBe('miura-ori.fold');
  await page.click('#btn-new');
  await expect(page.locator('#cp-title')).toHaveText('Blank square');
  await page.setInputFiles('#file-input', {
    name: 'saved.fold',
    mimeType: 'application/json',
    buffer: readFileSync(path),
  });
  await expect(page.locator('#cp-title')).toHaveText('Miura-ori');
  await expect(page.locator('#verdict-title')).toHaveText('Folds flat');
  await expect(page.locator('#stats')).toContainText('645');
});

test('fits the screen without sideways scrolling', async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('works inside a sandboxed frame (as on the demo page)', async ({ page }) => {
  await page.setContent(
    '<iframe id="f" sandbox="allow-scripts" src="http://localhost:4173/" style="width:1200px;height:900px"></iframe>',
  );
  const frame = page.frameLocator('#f');
  await expect(frame.locator('#verdict-title')).toHaveText('Folds flat', { timeout: 40_000 });
});
