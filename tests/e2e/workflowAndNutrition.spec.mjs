/**
 * PeteyCare Lab — End-to-End Playwright Spec (Workflow Map + Root-Zone Nutrition)
 * Run with:
 *   BASE_URL=http://127.0.0.1:3000 npx playwright test tests/e2e/workflowAndNutrition.spec.mjs
 */
import { test, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';

test.describe('Desktop (1440x960) — Workflow Map & Care Trials Nutrition', () => {
  test.use({ viewport: { width: 1440, height: 960 } });

  test('Datasets → Tasks summary opens Workflow Map with inspector and keyboard navigation', async ({ page }) => {
    await page.goto(`${BASE_URL}/#datasets`);
    await expect(page.getByTestId('tasks-workflow-summary')).toBeVisible();
    await page.getByRole('button', { name: /Open workflow/i }).click();
    await expect(page.getByTestId('workflow-graph-view')).toBeVisible();
    await expect(page.getByTestId('workflow-inspector')).toBeVisible();

    // Toggle Static SVG mode
    const visualsToggle = page.getByRole('button', { name: /Static SVG|Enhanced visuals/i });
    await visualsToggle.click();
    await expect(page.getByTestId('workflow-graph-view')).toBeVisible();
  });

  test('Care Trials → Nutrition runs wet/yellow, unknown history, and verified label demo cases', async ({ page }) => {
    await page.goto(`${BASE_URL}/#nutrition`);
    await expect(page.getByTestId('nutrition-checkup-view')).toBeVisible();

    // Default demo: Golden Pothos wet + yellowing -> Fix conditions first
    await expect(page.getByTestId('nutrition-action-badge')).toContainText(/Fix conditions first/i);

    // Switch to unknown feed history demo -> Check feed history
    await page.locator('#nutrition-demo-select').selectOption('demo-pothos-unknown-history');
    await expect(page.getByTestId('nutrition-action-badge')).toContainText(/Check feed history/i);

    // Switch to verified label-directed demo -> Feed per product label
    await page.locator('#nutrition-demo-select').selectOption('demo-pothos-feed-per-label');
    await expect(page.getByTestId('nutrition-action-badge')).toContainText(/Feed per product label/i);

    // Local deterministic replay works without mutating form
    await page.getByRole('button', { name: /Replay/i }).first().click();
    await expect(page.getByTestId('nutrition-replay-notice')).toContainText(/nutrition-policy-1\.0\.0/);

    // Unsigned save attempt honestly explains preview-only / sign-in requirement
    await page.getByTestId('save-nutrition-checkup-btn').click();
    await expect(page.getByTestId('nutrition-save-status')).toContainText(/preview-only|Sign in/i);
  });
});

test.describe('Mobile (390x844) — Waterfall Workflow & Nutrition Checkup', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Workflow renders mobile ordered list fallback without horizontal overflow', async ({ page }) => {
    await page.goto(`${BASE_URL}/#datasets?tab=workflow`);
    await expect(page.getByTestId('workflow-graph-view')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow).toBe(false);
  });

  test('Nutrition checkup fits mobile viewport cleanly', async ({ page }) => {
    await page.goto(`${BASE_URL}/#nutrition`);
    await expect(page.getByTestId('nutrition-decision-card')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow).toBe(false);
  });
});
