import { expect, test } from '@playwright/test';

test('single book opens the sample and its first page', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('h1')).toContainText('初等数论拾趣');
  await page.getByRole('link', { name: /开始阅读/ }).click();
  await expect(page.locator('.eb-prose')).toContainText('一张长');
});

test('native MathML and cross-chapter references work with the reading profile', async ({page}) => {
  await page.goto('/books/sample-guide/ch-02/s-01/');
  await expect(page.locator('.eb-prose math').first()).toBeAttached();
  await expect(page.locator('#math-reading')).toHaveAttribute('data-readings', /readings-/);
  const target = await page.locator('.eb-prose a[href*="/ch-01/s-01/#"]').first().getAttribute('href');
  await page.goto(target!);
  expect(await page.evaluate(() => !!document.getElementById(decodeURIComponent(location.hash.slice(1))))).toBe(true);
});

test('number theory symbols have Chinese readings', async ({page}) => {
  for (const [section, meaning] of [['ch-01/s-01','整除'],['ch-02/s-01','最大公因数'],['ch-03/s-01','同余于']]) {
    await page.goto('/books/sample-guide/'+section+'/');
    const name = await page.locator('#math-reading').getAttribute('data-readings');
    const response = await page.request.get(new URL(name!,page.url()).href);
    const readings = (await response.json()).flat().join(' ');
    expect(readings).toContain(meaning);
    expect(readings).not.toMatch(/竖线|gcd|≡|m o d|点乘/);
    if (section === 'ch-03/s-01') expect(readings).toContain('模');
  }
});

test('the diagram and calculation table have text alternatives', async ({page}) => {
  await page.goto('/books/sample-guide/ch-02/');
  const diagram = page.getByRole('img',{name:/四个边长6的正方形/});
  await expect(diagram).toBeVisible();
  expect(await diagram.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await page.goto('/books/sample-guide/ch-02/s-01/');
  await expect(page.getByRole('table',{name:/三次带余除法/}).getByRole('row')).toHaveCount(4);
});
