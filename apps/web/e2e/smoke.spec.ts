import { test, expect } from '@playwright/test';

test.describe('Prisma POS — Smoke E2E', () => {
  test('Healthcheck /api/health responde 200 ok', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
  });

  test('Landing principal carga sin errores críticos ni <select> nativos', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveTitle(/Prisma POS/i);

    const nativeSelects = await page.locator('select').count();
    expect(nativeSelects).toBe(0);
    expect(pageErrors).toEqual([]);
  });

  test('Página de Login carga y muestra accesos demo', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
  });

  test('Página /offline responde correctamente', async ({ page }) => {
    await page.goto('/offline', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/conexi|offline/i);
  });
});
