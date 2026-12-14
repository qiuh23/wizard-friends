import { expect } from '@playwright/test';
import { tableLayoutMode } from '../src/breakpoints.js';

export const reviewSizes = [[1440, 900], [390, 844], [844, 390], [844, 541], [844, 600], [360, 640]];

export async function commitDraft(page) {
  const trump = page.locator('#confirm-trump');
  const bid = page.locator('#confirm-bid');
  const pickingSuit = await trump.isVisible();
  if (!pickingSuit && !await bid.isVisible()) return false;
  const submit = pickingSuit ? trump : bid;
  const choices = page.locator(pickingSuit ? '[data-trump]' : '[data-bid], [data-bid-quick]');
  const panel = page.locator('.action-panel.your-action');
  await expect.poll(() => panel.evaluate(node => {
    const r = node.getBoundingClientRect();
    return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1
      && node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1;
  }), { message: 'All draft controls and the commitment fit without scrolling' }).toBe(true);
  for (const button of await panel.locator('button').all()) {
    const rect = await button.boundingBox();
    expect(rect?.height, 'Choice and commit touch height').toBeGreaterThanOrEqual(44);
    expect(rect?.width, 'Choice and commit touch width').toBeGreaterThanOrEqual(44);
  }
  if (pickingSuit) {
    await expect(choices).toHaveCount(4);
    await expect(submit).toBeDisabled();
  }
  const choice = choices.and(page.locator(':enabled')).last();
  const value = await choice.evaluate(node => node.dataset.trump ?? node.dataset.bid ?? node.dataset.bidQuick);
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('body')).toHaveAttribute('data-phase', pickingSuit ? 'trump' : 'bid');
  await expect(submit).toBeEnabled();
  if (!pickingSuit) await expect(submit).toHaveAttribute('data-bid-commit', value);
  await submit.click();
  await expect(submit).toHaveCount(0);
  return true;
}

export async function assertPlayClock(page) {
  const timer = page.locator('.north-badge #turn-countdown');
  await expect(timer).toBeVisible();
  await expect(timer).toHaveAttribute('data-countdown-mode', 'turn');
  await expect(timer).toHaveText(/^\d+s$/);
  const { width, height } = page.viewportSize();
  await expect(page.locator('body')).toHaveAttribute('data-table-layout', tableLayoutMode(width, height));
  await expect.poll(() => page.evaluate(() => {
    const boxes = selector => [...document.querySelectorAll(selector)].map(node => node.getBoundingClientRect());
    const north = boxes('.north-badge');
    const chrome = boxes('.lobby-return-button, .game-toolbar');
    const seats = boxes('.opponents .player');
    const cards = boxes('.played-cards .played > .card');
    const dock = boxes('.action-panel, .turn-status-dock, .play-confirm');
    const groups = [north, chrome, seats, cards, dock];
    const overlaps = [];
    for (const [i, group] of groups.entries()) for (const a of group) {
      if (a.width < 1 || a.height < 1 || a.left < -1 || a.top < -1 || a.right > innerWidth + 1 || a.bottom > innerHeight + 1)
        overlaps.push('offscreen group ' + i);
      for (const [j, others] of groups.entries()) if (j > i) for (const b of others) {
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
          overlaps.push([i,j]);
      }
    }
    return overlaps;
  }), 'North, toolbar, opponents, played cards and action dock must remain clear').toEqual([]);
}

export async function assertFinished(page, { host = false, peek = false } = {}) {
  const shell = page.locator('.finished-shell');
  await expect(shell).toBeVisible();
  await expect(page.locator('.hand-section,.hand-tools,.own-badge,#hand-sort,#hand-expand,#confirm-play')).toHaveCount(0);
  await expect(shell.locator('thead th')).toHaveCount(5);
  await expect(shell.locator('#finished-lobby')).toBeVisible();
  await expect(shell.locator('#finished-leave')).toBeVisible();
  await expect(shell.locator('#rematch')).toHaveCount(host ? 1 : 0);
  await expect.poll(() => shell.locator('.final-results').evaluate(panel => {
    const box = panel.getBoundingClientRect();
    return panel.scrollWidth <= panel.clientWidth + 1 && box.left >= -1 && box.right <= innerWidth + 1 &&
      box.top >= -1 && box.bottom <= innerHeight + 1 && [...panel.querySelectorAll('thead th')].every(cell => {
        const r = cell.getBoundingClientRect();
        return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
      }) && [...panel.querySelectorAll('th,td')].every(cell => {
        const r = cell.getBoundingClientRect();
        return r.left >= box.left - 1 && r.right <= box.right + 1 && cell.scrollWidth <= cell.clientWidth + 1;
      });
  }), 'All five score columns fit without scrolling sideways').toBe(true);
  if (peek) {
    const toggle = shell.locator('#toggle-settlement-peek');
    await toggle.click();
    await expect(shell.locator('.final-results')).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.played-cards .played').first()).toBeVisible();
    await toggle.click();
    await expect(shell.locator('.final-results')).toBeVisible();
  }
}
