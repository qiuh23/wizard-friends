import assert from 'node:assert/strict';

// Install before navigating so even aborted or cached renderer requests count.
export async function checkHomeLoading(page, url, { cycle = false } = {}) {
  const requests = [];
  const observe = request => {
    const path = new URL(request.url()).pathname;
    if (/\.glb$|\/rendering\/|\/(?:three|table-scene)(?:[.\/-]|$)/i.test(path)) requests.push(path);
  };
  page.on('request', observe);
  try {
    await page.goto(url);
    await page.locator('.home-scene .study-dial').waitFor();
    assert.equal(await page.locator('.hero-cards .card').count(), 3);
    if (cycle) {
      await page.locator('#quick-settings > summary').click();
      const button = page.locator('#graphics');
      for (const tier of ['smooth-3d', 'pure-2d', 'standard-3d']) {
        await button.click();
        await page.waitForFunction(value => localStorage.getItem('wizard-graphics-tier') === value, tier);
      }
      await page.locator('#close-settings').click();
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    assert.equal(await page.locator('body.has-webgl, .scene-host canvas').count(), 0);
    assert.deepEqual(requests, [], 'Home requested 3D resources');
    return { homeZero3dRequests: true };
  } finally {
    page.off('request', observe);
  }
}
