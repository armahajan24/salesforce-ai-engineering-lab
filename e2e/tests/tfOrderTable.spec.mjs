// E2E checks of tfOrderTable on the TF_Orders app page, in a real Lightning runtime.
// This is where LWC-01 (combobox options as strings) becomes visible: the real
// lightning-combobox renders empty option labels, which the default Jest stubs never show.
import { test, expect } from '@playwright/test';

test.skip(!process.env.TF_E2E_BASE_URL || !process.env.TF_E2E_STORAGE, 'set TF_E2E_BASE_URL and TF_E2E_STORAGE (see docs/setup.md)');

test.beforeEach(async ({ page }) => {
    await page.goto('/lightning/n/TF_Orders');
    await expect(page.getByText('TF Orders', { exact: true }).first()).toBeVisible({ timeout: 30000 });
});

test('tier filter lists Bronze, Silver and Gold by label (R7.1)', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Customer tier' }).click();
    const options = page.getByRole('option');
    await expect(options.filter({ hasText: 'Bronze' })).toHaveCount(1);
    await expect(options.filter({ hasText: 'Silver' })).toHaveCount(1);
    await expect(options.filter({ hasText: 'Gold' })).toHaveCount(1);
});

test('shows a total once data has loaded (R7.4)', async ({ page }) => {
    await expect(page.getByText(/^Total: /)).toBeVisible({ timeout: 30000 });
});

test('selecting Gold shows only Gold orders (R7.2)', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Customer tier' }).click();
    await page.getByRole('option', { name: 'Gold' }).click();
    const tierCells = page.locator('lightning-datatable td[data-label="Tier"]');
    const n = await tierCells.count();
    for (let i = 0; i < n; i++) await expect(tierCells.nth(i)).toHaveText('Gold');
});
