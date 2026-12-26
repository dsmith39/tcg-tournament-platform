const { test, expect } = require('@playwright/test');
const { installMockApi } = require('./helpers/mock-api');

// Lowest contrast between an element's text color and any color painted behind
// it (every gradient stop counts). Good for opaque text on opaque surfaces.
function contrast(el) {
  const parse = (s) => (s.match(/rgba?\([^)]*\)/g) || [])
    .map((c) => c.match(/[\d.]+/g).map(Number))
    .filter((c) => (c[3] ?? 1) === 1);
  const lum = (c) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const v = c[i] / 255;
    return sum + weight * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);

  let backgrounds = [];
  for (let node = el; node && !backgrounds.length; node = node.parentElement) {
    const style = getComputedStyle(node);
    backgrounds = parse(style.backgroundImage);
    if (!backgrounds.length) backgrounds = parse(style.backgroundColor);
  }

  const text = lum(parse(getComputedStyle(el).color)[0]);
  return Math.min(...backgrounds.map((bg) => {
    const behind = lum(bg);
    return (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05);
  }));
}

for (const theme of ['light', 'dark']) {
  test(`toasts are readable in ${theme} mode`, async ({ page }) => {
    await installMockApi(page);
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.goto('/');

    for (const type of ['info', 'success', 'warning']) {
      await page.evaluate((value) => showNotificationToast(`A ${value} message`, value), type);
      const ratio = await page.locator(`.notification-toast.${type}`).evaluate(contrast);
      expect(ratio, `${type} toast`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test('the home page sentence is readable in dark mode', async ({ page }) => {
  await installMockApi(page);
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
  await page.goto('/');

  const sentence = page.locator('.landing-hero p');
  await expect(sentence).toBeVisible();
  expect(await sentence.evaluate(contrast)).toBeGreaterThanOrEqual(4.5);
});
