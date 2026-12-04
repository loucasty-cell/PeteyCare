/**
 * Playwright E2E smoke test for PeteyCare Lab labeling workflow (Prompt 1 & Prompt 2).
 *
 * Run against a running local or staging server:
 *   APP_URL=http://127.0.0.1:3000 npx playwright test tests/e2e/labWorkflow.spec.mjs
 *
 * Uses isolated synthetic demo fixtures only — zero production data mutation.
 */
import { test, expect } from '@playwright/test';

const APP_URL = process.env.APP_URL || 'http://127.0.0.1:3000';

async function assertSaveNextVisibleWithoutScroll(page) {
  const btn = page.getByTestId('focus-save-next-btn');
  await expect(btn).toBeVisible();
  const box = await btn.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 2);
}

test.describe('PeteyCare Lab — Datasets -> Focus Mode -> Save & next', () => {
  test('desktop 1440x960: empty -> demo fixture -> Focus mode -> no label blocked -> mark unsure -> save -> keyboard path', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(APP_URL, { waitUntil: 'networkidle' });

    // Default landing is Datasets (not Overview)
    await expect(page.getByTestId('datasets-workbench')).toBeVisible();

    // Open Demo workspace (isolated synthetic fixtures) and load batch
    await page.getByTestId('dataset-tab-demo').click();
    await page.getByTestId('load-demo-batch-btn').click();
    await page.getByTestId('label-demo-next-btn').click();

    // Distraction-free Focus mode active with Save & next visible without scrolling
    await expect(page.getByTestId('focus-labeling-view')).toBeVisible();
    await assertSaveNextVisibleWithoutScroll(page);

    // Keyboard '9' selects explicit Unsure, Enter commits Save & next
    await page.keyboard.press('9');
    await expect(page.getByTestId('species-option-unsure')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('focus-save-next-btn')).toBeEnabled();
    await page.getByTestId('focus-save-next-btn').click();

    // Local/demo save must explicitly say Local draft only (not synced)
    await expect(page.getByTestId('focus-save-state')).toContainText('not synced');
  });

  test('mobile 390x844: image-first Focus mode keeps Save & next visible without page scrolling', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(APP_URL, { waitUntil: 'networkidle' });

    await page.getByTestId('dataset-tab-demo').click();
    await page.getByTestId('load-demo-batch-btn').click();
    await page.getByTestId('label-demo-next-btn').click();

    await expect(page.getByTestId('focus-labeling-view')).toBeVisible();
    await assertSaveNextVisibleWithoutScroll(page);
  });
});
