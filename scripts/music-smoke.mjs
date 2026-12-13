import { chromium, expect } from '@playwright/test';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const base = process.env.GAME_URL || 'http://127.0.0.1:5173/';
try {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem('wizard-music-volume', '0');
    const NativeAudio = window.AudioContext;
    window.__musicContexts = [];
    window.__starts = [];
    window.AudioContext = class extends NativeAudio {
      constructor(...args) { super(...args); window.__musicContexts.push(this); }
      createBufferSource() {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        source.start = (...args) => {
          start(...args);
          window.__starts.push({ loop: source.loop, duration: source.buffer.duration });
        };
        return source;
      }
    };
  });
  const page = await context.newPage(), errors = [], requests = [], inFlight = new Set();
  // Practice needs no relay. Keep the directory offline without masking browser errors.
  await page.routeWebSocket('**/api/presence', socket => {
    socket.onMessage(() => socket.send(JSON.stringify({ type: 'directory', count: 1, rooms: [] })));
  });
  const isAudio = url => /\/assets\/.*\.(webm|m4a)$/i.test(new URL(url).pathname);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', request => {
    if (isAudio(request.url())) { requests.push(request.url()); inFlight.add(request); }
  });
  page.on('requestfinished', request => inFlight.delete(request));
  page.on('requestfailed', request => {
    if (inFlight.delete(request)) errors.push(request.url() + ' ' + request.failure()?.errorText);
  });
  page.on('response', response => {
    if (response.status() === 404 || (isAudio(response.url()) && response.status() >= 400)) {
      errors.push(response.status() + ' ' + response.url());
    }
  });
  const music = page.locator('#music-toggle'), sfx = page.locator('#turn-sound');
  const contexts = () => page.evaluate(() => window.__musicContexts.length);
  const state = () => page.evaluate(() => window.__musicContexts[0]?.state);
  const looping = () => page.evaluate(() => window.__starts.some(start => start.loop && Math.abs(start.duration - 120) < .05));
  await page.goto(base);
  expect(await contexts()).toBe(0);
  await page.locator('#quick-settings > summary').click();
  await expect(music).toHaveAttribute('data-status', 'muted');
  await expect(sfx).toHaveAttribute('aria-pressed', 'false');
  await expect(sfx).toHaveText('牌桌音效：关');
  expect(await contexts()).toBe(0);
  expect(requests).toEqual([]);
  await music.click();
  await expect(music).toHaveAttribute('data-status', 'playing');
  await expect(music).toHaveText('暂停音乐');
  await expect.poll(looping, { timeout: 15000 }).toBe(true);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every(url => url.includes('/bgm-candlelit.'))).toBe(true);
  await music.click();
  await expect(music).toHaveAttribute('aria-pressed', 'false');
  await expect(music).toHaveAttribute('data-status', 'muted');
  await expect.poll(state).toBe('suspended');
  await expect(page.locator('#music-panel, #music-volume')).toHaveCount(0);
  await music.click();
  await expect(music).toHaveAttribute('data-status', 'playing');
  await expect.poll(state).toBe('running');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(state).toBe('suspended');
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(state).toBe('running');
  await expect(music).toHaveAttribute('data-status', 'playing');
  await page.locator('#quick-settings > summary').click();
  if (await page.locator('input#nickname').count()) await page.locator('input#nickname').fill('音乐测试');
  await page.locator('#practice').click();
  await page.locator('.table').waitFor();
  expect(await contexts()).toBe(1);
  await page.locator('#table-menu').click();
  await expect(music).toHaveAttribute('data-status', 'playing');
  await music.click();
  await page.reload();
  await page.locator('.table').waitFor();
  await page.locator('#table-menu').click();
  await expect(music).toContainText('播放音乐');
  expect(await contexts()).toBe(0);

  const beforeSfx = requests.length;
  await sfx.click();
  await expect(sfx).toHaveAttribute('aria-pressed', 'true');
  await expect(music).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => page.evaluate(() => window.__starts.some(start => !start.loop))).toBe(true);
  expect(requests.slice(beforeSfx).some(url => url.includes('/bid-confirm-'))).toBe(true);
  expect(requests.slice(beforeSfx).some(url => url.includes('/bgm-'))).toBe(false);
  await sfx.click();
  await expect(sfx).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(state).toBe('suspended');
  await music.click();
  await expect(music).toHaveAttribute('data-status', 'playing');
  await sfx.click();
  await expect(sfx).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(looping, { timeout: 15000 }).toBe(true);
  expect(await contexts()).toBe(1);
  await expect.poll(() => inFlight.size).toBe(0);
  const beforeReload = requests.length;
  await page.reload();
  await page.locator('.table').waitFor();
  expect(await contexts()).toBe(0);
  expect(requests.length).toBe(beforeReload);
  await page.locator('#table-menu').click();
  await expect(sfx).toHaveAttribute('aria-pressed', 'true');
  await expect(music).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(looping, { timeout: 15000 }).toBe(true);
  expect(await contexts()).toBe(1);

  // Use the actual paths selected by the loader in dev and fingerprinted builds.
  const urls = ['/bgm-candlelit.', '/bid-confirm-'].map(part => requests.findLast(url => url.includes(part)));
  const audio = await page.evaluate(async paths => {
    const ctx = window.__musicContexts[0];
    return Promise.all(paths.map(async url => {
      const response = await fetch(url);
      if (!response.ok) throw Error('Audio fetch failed: ' + url);
      const result = await ctx.decodeAudioData(await response.arrayBuffer());
      let peak = 0, energy = 0, finite = true;
      for (let i = 0; i < result.numberOfChannels; i++) {
        for (const value of result.getChannelData(i)) {
          finite &&= Number.isFinite(value);
          peak = Math.max(peak, Math.abs(value));
          energy += value * value;
        }
      }
      return { peak, rms: Math.sqrt(energy / (result.length * result.numberOfChannels)), finite, duration: result.duration };
    }));
  }, urls);
  expect(Math.abs(audio[0].duration - 120)).toBeLessThan(.05);
  for (const sample of audio) {
    expect(sample.finite).toBe(true);
    expect(sample.peak).toBeGreaterThan(.02);
    expect(sample.peak).toBeLessThan(.9);
    expect(sample.rms).toBeGreaterThan(.005);
  }
  await expect.poll(() => inFlight.size).toBe(0);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ playback: 'independent music and SFX, gesture, visibility, persistence and shared context', audio, errors }));
} finally { await browser.close(); }
