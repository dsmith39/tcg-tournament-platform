const { test, expect } = require('@playwright/test');
const { installMockApi } = require('./helpers/mock-api');

// Contrast between the first color in each of two computed style strings.
function ratio(a, b) {
  const lum = (s) => s.match(/rgba?\([^)]*\)/)[0].match(/[\d.]+/g).slice(0, 3).map(Number)
    .map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test.beforeEach(async ({ page }) => {
  await installMockApi(page);
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
});

test('selected mode and admin tabs keep readable text in dark mode', async ({ page }) => {
  await page.goto('/tools/lp-calculator');
  for (const tab of ['.lp-mode-btn.active', '.admin-tab-btn.active']) {
    const [color, background] = await page.locator(tab).evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.color, style.backgroundColor];
    });
    // White on the brand purple is 4.47, so 4.4 guards what is live today.
    expect(ratio(color, background), tab).toBeGreaterThanOrEqual(4.4);
  }
});

test('keyboard focus shows on the public checkbox in dark mode', async ({ page }) => {
  await page.goto('/decklists/new');
  await page.addStyleTag({ content: '* { transition: none !important; }' });
  await page.locator('#decklist-notes').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#decklist-public')).toBeFocused();
  // The outline is off, so the ring (a box shadow) is the only focus cue.
  const [ring, card] = await page.locator('#decklist-public').evaluate((el) => [
    getComputedStyle(el).boxShadow,
    getComputedStyle(el.closest('.decklist-builder-page')).backgroundColor
  ]);
  expect(ratio(ring, card)).toBeGreaterThanOrEqual(3);
});
