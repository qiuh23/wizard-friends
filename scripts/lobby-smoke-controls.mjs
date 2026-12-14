// Playwright callers can exercise either the tabs or the two visible salon panels.
export async function showLobbyPanel(page, panel) {
  await page.locator('.room-tabs').waitFor({ state: 'attached' });
  const tab = page.locator(`[data-lobby-panel="${panel}"]`);
  const visible = name => page.locator(`#room-${name}-panel`).waitFor({ state: 'visible' });
  if (await tab.isVisible()) {
    await tab.click();
    await visible(panel);
  } else {
    await Promise.all([visible('players'), visible('rules')]);
  }
}

export async function chooseLobbyRule(page, key, value) {
  const radio = `input[name="${key}"][value="${value}"]`;
  if (await page.locator(`#rules-form ${radio}`).isChecked()) return;
  if (key !== 'short') {
    const closed = page.locator('#rules-form .advanced-variants:not([open]) > summary');
    if (await closed.isVisible()) await closed.click();
  }
  await page.locator('#rules-form label').filter({ has: page.locator(radio) }).click();
  await page.locator(`#rules-form ${radio}:checked`).waitFor({ state: 'attached' });
}
