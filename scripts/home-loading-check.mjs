import assert from 'node:assert/strict';
import { HOME_SHOWCASE_ASSETS } from '../src/rendering/wizard-assets.mjs';

const rendererPath = /\.glb$|\/rendering\/|\/(?:three|table-scene)(?:[.\/-]|$)/i;
const models = paths => paths.filter(path => path.endsWith('.glb')).map(path => path.split('/').at(-1).slice(0, -4));

// Measure the poster in the page's clock domain before the deferred loader runs.
export async function checkHomeLoading(page, url, { cycle = false, webgl = true } = {}) {
  const requests = [];
  const observe = request => {
    const path = new URL(request.url()).pathname;
    if (rendererPath.test(path)) requests.push(path);
  };
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('#home-stage-toggle')) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        const present = ['.home-study-backdrop', '.home-candle-glow', '.study-dial', '.home-tools', '.home-directory',
          '#create', '#join-menu', '#practice', '#nickname'].every(selector => document.querySelector(selector));
        if (present && !document.querySelector('.scene-host canvas')) performance.mark('home-poster-frame');
      });
    });
    observer.observe(document, {childList:true, subtree:true});
  });
  page.on('request', observe);
  try {
    await page.goto(url);
    const toggle = page.locator('#home-stage-toggle');
    await toggle.waitFor();
    await page.waitForFunction(() => performance.getEntriesByName('home-poster-frame').length);
    assert.deepEqual(await page.locator('.hero-cards .card').evaluateAll(cards =>
      cards.map(card => card.getAttribute('aria-label').split(' ').at(-1))), ['J','W','13']);
    assert.ok((await toggle.boundingBox()).height >= 44);
    const pure = await page.evaluate(() => localStorage.getItem('wizard-graphics-tier') === 'pure-2d');
    if (pure) {
      await page.waitForTimeout(250);
      assert.deepEqual(requests, []);
      assert.equal(await page.locator('.scene-host canvas').count(), 0);
      return { pure2D:true };
    }
    const stage = page.locator('body.has-webgl .home-scene .scene-host.ready canvas');
    if (webgl) await stage.waitFor();
    else await page.locator('#home-stage-toggle:disabled').waitFor();
    const { first, resources } = await page.evaluate(() => ({
      first:performance.getEntriesByName('home-poster-frame')[0].startTime,
      resources:performance.getEntriesByType('resource').map(r => [new URL(r.name).pathname,r.startTime]),
    }));
    const renderer = resources.filter(([path]) => rendererPath.test(path));
    assert.ok(renderer.length && renderer.every(([,start]) => start >= first), '3D requested before poster frame');
    if (!webgl) {
      assert.equal(await toggle.getAttribute('aria-pressed'),'false');
      assert.deepEqual(models(requests),[]);
      return { webglFallback:true };
    }
    await page.waitForFunction(names => names.every(name => performance.getEntriesByType('resource')
      .some(r => new URL(r.name).pathname.endsWith('/' + name + '.glb'))), HOME_SHOWCASE_ASSETS);
    assert.deepEqual(models(requests).sort(),[...HOME_SHOWCASE_ASSETS].sort());
    assert.equal(await toggle.getAttribute('aria-pressed'),'true');
    if (cycle) {
      const canvas = await stage.elementHandle();
      await toggle.click();
      await stage.waitFor({state:'detached'});
      assert.equal(await page.locator('.scene-host canvas').count(),0);
      await toggle.click();
      await stage.waitFor();
      assert.ok(await canvas.evaluate(node => node === document.querySelector('#scene-host canvas')));
      await canvas.dispose();
      assert.deepEqual(models(requests).sort(),[...HOME_SHOWCASE_ASSETS].sort());
    }
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.scene-host')).opacity === '1'
      && getComputedStyle(document.querySelector('.hero-cards')).opacity === '0');
    return { deferredHome:true, homeModels:models(requests).length };
  } finally {
    page.off('request', observe);
  }
}
