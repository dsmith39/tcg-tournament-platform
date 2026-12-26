// Pokémon Champions section: routing, team builder, damage, Speed, and Pokédex.
const { expect, test } = require('@playwright/test');
const { installMockApi } = require('./helpers/mock-api');

const PASTE = `Rillaboom @ Assault Vest
Ability: Grassy Surge
EVs: 32 HP / 32 Atk / 2 Spe
Adamant Nature
- Fake Out
- Grassy Glide
- Wood Hammer
- High Horsepower

Heatran @ Heatranite
Ability: Flash Fire
EVs: 32 HP / 32 SpA / 2 SpD
Modest Nature
- Heat Wave
- Earth Power
- Flash Cannon
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
EVs: 32 HP / 17 Def / 17 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Throat Chop
- Parting Shot

Garchomp @ Choice Scarf
Ability: Rough Skin
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Dragon Claw
- Earthquake
- Rock Slide
- Stomping Tantrum`;

test.beforeEach(async ({ page }) => {
  await installMockApi(page);
  await page.route('**/api/auth/me**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"No token provided"}' }));
  // /config.js only exists once deployed; locally the SPA shell answers for it,
  // which logs this one harmless syntax error.
  page.on('pageerror', (error) => { if (error.message !== "Unexpected token '<'") throw error; });
});

async function importTeam(page) {
  await page.goto('/champions/teams');
  await page.getByRole('button', { name: 'Import Text' }).click();
  await page.locator('#champ-paste-text').fill(PASTE);
  await page.getByRole('button', { name: 'Import Team' }).click();
  await expect(page.locator('#champ-legality')).toHaveAttribute('data-status', 'legal');
}

test('opens from the nav without login, and Back works between tools', async ({ page }) => {
  await page.goto('/');
  await page.locator('#champions-btn').click();
  await expect(page).toHaveURL(/\/champions$/);
  const nav = page.getByRole('navigation', { name: 'Pokémon Champions tools' });
  await nav.getByRole('link', { name: 'Speed Tiers' }).click();
  await expect(page).toHaveURL(/\/champions\/speed$/);
  await nav.getByRole('link', { name: 'Pokédex' }).click();
  await page.goBack();
  await expect(nav.getByRole('link', { name: 'Speed Tiers' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByText('What\'s different in Champions')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#landing')).toHaveClass(/active/);
});

test('team builder checks legality as you edit and survives a refresh', async ({ page }) => {
  await importTeam(page);
  await page.locator('[data-slot="2"]').click();
  await page.locator('#team-move-0').fill('Knock Off');
  await page.locator('#team-move-0').press('Tab');
  await expect(page.locator('#champ-legality')).toContainText("Incineroar: can't learn Knock Off in Champions.");
  await page.locator('#team-move-0').fill('Fake Out');
  await page.locator('#team-move-0').press('Tab');
  await expect(page.locator('#champ-legality')).toHaveAttribute('data-status', 'legal');
  await page.locator('#team-spn-1').fill('32');
  await expect(page.locator('#champ-legality')).toContainText('98 Stat Points');
  await page.locator('#team-spn-1').fill('0');
  await page.reload();
  await expect(page.locator('#champ-legality')).toHaveAttribute('data-status', 'legal');
  await expect(page.locator('[data-slot="3"]')).toContainText('Garchomp');
});

test('typing a set by hand keeps focus through the redraw', async ({ page }) => {
  await page.goto('/champions/teams');
  await page.locator('#team-species').pressSequentially('garchomp');
  await page.keyboard.press('Tab');
  await expect(page.locator('#team-species')).toHaveValue('Garchomp');
  await expect(page.locator('#team-types')).toContainText('Dragon');
  await expect(page.locator('#team-ability')).toBeFocused();
  await page.locator('#team-item').pressSequentially('life orb');
  await page.locator('[data-slot="1"]').click();
  await expect(page.locator('[data-slot="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-slot="0"]')).toContainText('Life Orb');
});

test('a share link opens the same team in another browser', async ({ page, browser }) => {
  await importTeam(page);
  const link = await page.evaluate(() => new Promise((resolve) => {
    navigator.clipboard.writeText = async (text) => resolve(text);
    document.querySelector('[data-act="share"]').click();
  }));
  const other = await browser.newContext();
  const guest = await other.newPage();
  await installMockApi(guest);
  await guest.goto(link);
  await expect(guest.locator('#champ-legality')).toHaveAttribute('data-status', 'legal');
  await expect(guest.locator('[data-slot="0"]')).toContainText('Rillaboom');
  await expect(guest).toHaveURL(/\/champions\/teams$/);
  await other.close();
});

test('a hostile share link renders as text', async ({ page }) => {
  const evil = '<img src=x onerror="window.pwned=1">';
  const code = Buffer.from(JSON.stringify([evil, 'doubles', [[evil, evil, evil, evil, [1, 1, 1, 1, 1, 1], [evil]]]])).toString('base64url');
  await page.goto(`/champions/teams#team=${code}`);
  await expect(page.locator('#champ-legality')).toHaveAttribute('data-status', 'illegal');
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  expect(await page.locator('#champions-root img').count()).toBe(0);
});

test('damage calculator loads a saved set and matches the known result', async ({ page }) => {
  await importTeam(page);
  await page.getByRole('link', { name: 'Damage Calculator', exact: true }).click();
  await page.locator('#champ-load-atk').selectOption({ label: 'Rillaboom (Imported team 2)' });
  await page.locator('#champ-move').selectOption('High Horsepower');
  await page.locator('#champ-f-terrain').selectOption('Grassy');
  await page.locator('#def-item').fill('Shuca Berry');
  await page.locator('#def-item').press('Tab');
  await page.locator('#def-ability').selectOption('Flash Fire');
  await page.locator('#def-nature').selectOption('Modest');
  await page.locator('#def-spn-0').fill('32');
  await expect(page.locator('#champ-result .champ-damage')).toHaveText('56.5% to 66.6%');
  await page.locator('#def-species').fill('Heatran-Mega');
  await page.locator('#def-species').press('Tab');
  await expect(page.locator('#def-item')).toHaveValue('Heatranite');
  // Editing a field and going straight to a move must not lose the click.
  await page.locator('#def-item').fill('Leftovers');
  await page.getByRole('button', { name: 'Wood Hammer' }).click();
  await expect(page.locator('#champ-result')).toContainText("Rillaboom's Wood Hammer into Heatran-Mega");
});

test('speed tiers mark who moves first', async ({ page }) => {
  await page.goto('/champions/speed');
  await page.locator('#champ-speed-mine').fill('169');
  await page.locator('#champ-speed-text').fill('garchomp');
  const row = page.locator('#champ-speed-table tbody tr').filter({ has: page.getByRole('link', { name: 'Garchomp', exact: true }) });
  await expect(row).toContainText('= 169');
  await expect(row).toContainText('✕ 253');
});

test('Pokédex filters by move and opens an entry by URL', async ({ page }) => {
  await page.goto('/champions/dex');
  await page.locator('#champ-dex-knows').fill('Fake Out');
  await page.locator('#champ-dex-type').selectOption('Grass');
  await expect(page.locator('#champ-dex-table')).toContainText('Rillaboom');
  await expect(page.locator('#champ-dex-table')).not.toContainText('Incineroar');
  await page.goto('/champions/dex/rillaboom');
  await expect(page.getByRole('heading', { name: 'Rillaboom' })).toBeVisible();
  await page.getByRole('button', { name: 'Add to Team' }).click();
  await expect(page.locator('[data-slot="0"]')).toContainText('Rillaboom');
});

test('the logged in nav fits on small laptops', async ({ page }) => {
  await page.route('**/api/auth/me**', (route) => route.fulfill({
    contentType: 'application/json', body: JSON.stringify({ _id: 'u1', username: 'playwright-user', email: 'pw@example.com', isAdmin: true })
  }));
  for (const width of [800, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/champions');
    await expect(page.locator('#logout-btn')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px`).toBeLessThanOrEqual(width);
  }
});

test('no page scrolls sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await importTeam(page);
  for (const path of ['/champions', '/champions/teams', '/champions/damage', '/champions/speed', '/champions/dex', '/champions/dex/heatran']) {
    await page.goto(path);
    await expect(page.locator('#champ-view')).not.toBeEmpty();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(360);
  }
});

// Phone and desktop, in both themes.
const SCREENS = [];
for (const [device, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
  for (const theme of ['light', 'dark']) SCREENS.push({ device, width, height, theme });
}

async function useScreen(page, { width, height, theme }) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
}

async function expectNoSidewaysScroll(page, width) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

for (const screen of SCREENS) {
  test(`Last Respects shows its raised power on a ${screen.device}, ${screen.theme}`, async ({ page }) => {
    await useScreen(page, screen);
    await page.goto('/champions/damage');
    await page.locator('#atk-species').fill('Basculegion');
    await page.locator('#atk-species').press('Tab');
    await page.locator('#def-species').fill('Rillaboom');
    await page.locator('#def-species').press('Tab');
    await page.locator('#champ-move').selectOption('Last Respects');
    const result = page.locator('#champ-result');
    await expect(result).toContainText('34 to 42 of');
    await expect(result).not.toContainText(' power');
    await page.locator('#atk-fallen').fill('3');
    await page.locator('#atk-fallen').press('Tab');
    // useInnerText: phones hide the result's small notes, so read only what shows.
    await expect(result).toContainText('Last Respects (200 power, 3 fainted allies) into Rillaboom', { useInnerText: true });
    await expect(result).not.toContainText('34 to 42 of');
    await expectNoSidewaysScroll(page, screen.width);
  });
}

for (const screen of SCREENS) {
  test(`searches find forms by the names players use on a ${screen.device}, ${screen.theme}`, async ({ page }) => {
    await useScreen(page, screen);
    const link = (name) => page.getByRole('link', { name, exact: true });
    await page.goto('/champions/dex');
    for (const [typed, name] of [['Mega Garchomp', 'Garchomp-Mega'], ['Alolan Ninetales', 'Ninetales-Alola'],
      ['Wash Rotom', 'Rotom-Wash'], ['Hisuian Arcanine', 'Arcanine-Hisui'], ['garch', 'Garchomp']]) {
      await page.locator('#champ-dex-text').fill(typed);
      await expect(page.locator('#champ-dex-table').getByRole('link', { name, exact: true })).toBeVisible();
    }
    await page.locator('#champ-dex-text').fill('Mega Garchomp');
    await page.locator('#champ-dex-megas').uncheck();
    await expect(page.locator('#champ-dex-count')).toHaveText('Nothing matches these filters.');
    await page.locator('#champ-dex-text').fill('Koraidon');
    await expect(page.locator('#champ-dex-count')).toContainText("isn't usable in this regulation");
    await expectNoSidewaysScroll(page, screen.width);

    await page.goto('/champions/speed');
    // Base Speed from data.json, then the fastest possible at level 50.
    for (const [typed, base] of [['Rotom-Wash', '86'], ['Slowking-Galar', '30'], ['Basculegion-F', '78']]) {
      await page.locator('#champ-speed-text').fill(typed);
      const row = page.locator('#champ-speed-table tbody tr').filter({ has: link(typed) });
      await expect(row).toHaveCount(1);
      await expect(row.locator('td').first()).toHaveText(base);
    }
    await page.locator('#champ-speed-text').fill('qqqq');
    await expect(page.locator('#champ-speed-table')).toContainText('No Pokémon by that name.');
    await expectNoSidewaysScroll(page, screen.width);
  });
}

for (const screen of SCREENS) {
  test(`the Pokédex shows Champions PP on a ${screen.device}, ${screen.theme}`, async ({ page }) => {
    await useScreen(page, screen);
    await page.goto('/champions/dex');
    await page.getByRole('button', { name: 'Moves', exact: true }).click();
    for (const [name, pp] of [['Rock Slide', '12'], ['Protect', '8'], ['Revival Blessing', '1']]) {
      await page.locator('#champ-dex-text').fill(name);
      const row = page.locator('#champ-dex-table tbody tr').filter({ has: page.getByRole('button', { name, exact: true }) });
      await expect(row.locator('td').nth(4)).toHaveText(pp);
    }
    await expectNoSidewaysScroll(page, screen.width);
  });
}
