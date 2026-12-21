import { test, expect } from '@playwright/test';
import { READY_TOOLS } from './tools';

test('home lists tools and opens molarity with a shareable state', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('searchbox')).toBeVisible();
  await page.getByRole('button', { name: /Molarity & Dilution/ }).click();
  await expect(page).toHaveURL(/#\/t\/molarity/);
  await expect(page.getByTestId('result')).toContainText('292.2 mg');
  await page.getByLabel('Target concentration', { exact: true }).fill('1 M');
  await expect(page.getByTestId('result')).toContainText('29.22 g');
  await expect(page).toHaveURL(/\?s=/);
  const url = page.url();
  await page.goto('/');
  await page.goto(url);
  await expect(page.getByTestId('result')).toContainText('29.22 g');
  expect(errors).toEqual([]);
});

test('dark mode toggle persists', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle dark mode' }).click();
  const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(dark);
});

test('plasmid workspace navigation keeps the sequence viewport stable while selecting a base', async ({ page }) => {
  await page.goto('/#/t/plasmid');
  await expect(page.getByRole('heading', { name: /Plasmid Editor & Map/ })).toBeVisible();
  await expect(page.getByTestId('plasmid-orf-summary')).toHaveText('7 ORFs · 50.7% GC');

  await page.getByRole('tab', { name: 'Sequence', exact: true }).click();
  const viewport = page.getByTestId('plasmid-sequence-viewport');
  await expect(viewport).toBeVisible();
  await viewport.evaluate(element => { element.scrollTop = 160; });
  await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBe(160);

  await viewport.click({ position: { x: 80, y: 40 } });
  await expect(page.getByTestId('sequence-status')).toContainText(/Caret before base|selected/);
  await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBe(160);

  // Typing is refused while editing is locked and works after unlocking.
  await page.keyboard.press('A');
  await expect(page.getByRole('alert')).toContainText(/locked/i);
  await page.getByRole('button', { name: 'Unlock editing' }).click();
  await page.getByLabel('Sequence input').focus();
  const before = await page.getByRole('heading', { level: 2 }).first().locator('xpath=following-sibling::p').textContent();
  await page.keyboard.press('G');
  const after = await page.getByRole('heading', { level: 2 }).first().locator('xpath=following-sibling::p').textContent();
  expect(after).not.toBe(before);
});

test('service worker registers for offline use', async ({ page }) => {
  await page.goto('/');
  const ok = await page.evaluate(() => Promise.race([
    navigator.serviceWorker.ready.then(() => true),
    new Promise<boolean>(r => setTimeout(() => r(false), 8000)),
  ]));
  expect(ok).toBe(true);
});

test('methods index and study planner avoid horizontal overflow on phone and desktop', async ({ page }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/#/assurance');
    await expect(page.getByRole('heading', { name: /methods & assurance/i })).toBeVisible();
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
    await page.goto('/#/t/study-design');
    await expect(page.getByText('Planning estimate', { exact: true })).toBeVisible();
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
  }
});

test('all ready tools open without page errors', async ({ page }) => {
  for (const id of READY_TOOLS) {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`/#/t/${id}`);
    await expect(page.locator('h1')).toBeVisible();
    expect(errors, `Tool ${id} produced page errors`).toEqual([]);
  }
});

test('a saved protocol run reopens from Recent projects with its progress', async ({ page }) => {
  await page.goto('/#/t/protocols');
  await page.getByRole('checkbox', { name: 'Step 1 complete' }).check();
  await page.getByRole('checkbox', { name: 'Step 2 complete' }).check();
  await page.getByRole('button', { name: 'Save project' }).click();
  await expect(page.getByText(/on this device/)).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: /\(2\/\d+ steps\)/ }).first().click();
  await expect(page.getByText(/Opened saved project/)).toBeVisible();
  await expect(page.getByTestId('progress-text')).toContainText('2 /');
});

test('plasmid sequence pane stays put when a selection appears', async ({ page }) => {
  await page.goto('/#/t/plasmid');
  const viewport = page.getByTestId('plasmid-sequence-viewport');
  await viewport.waitFor();
  const before = (await viewport.boundingBox())!.y;
  await viewport.click({ position: { x: 120, y: 40 } });
  await page.mouse.down();
  await page.mouse.move((await viewport.boundingBox())!.x + 400, (await viewport.boundingBox())!.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('selection-bar')).toBeVisible();
  expect((await viewport.boundingBox())!.y).toBe(before);
});
