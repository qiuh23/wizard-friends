import test from 'node:test';
import assert from 'node:assert/strict';
import { BREAKPOINTS, MEDIA_QUERIES, isShortLandscape, tableLayoutMode, viewportTier } from '../src/breakpoints.js';
import { tableLayoutMode as legacyMode, tableLayoutProfile } from '../src/table-layout.js';

test('one responsive matrix covers the complete strip, square, portrait and desktop boundaries', () => {
  assert.equal(legacyMode, tableLayoutMode);
  for (const [w,h,mode,tier] of [
    [479,320,'portrait-grid','mobile'], [480,320,'strip','short-landscape'],
    [600,600,'portrait-grid','mobile'], [640,700,'portrait-grid','mobile'], [640,701,'ring','mobile'],
    [360,640,'portrait-grid','mobile'], [390,844,'ring','mobile'], [641,700,'ring','tablet'],
    [844,390,'strip','short-landscape'], [844,541,'strip','short-landscape'], [844,600,'strip','short-landscape'],
    [844,601,'ring','tablet'], [1024,768,'ring','tablet'], [1025,768,'ring','desktop'], [1440,500,'strip','short-landscape'],
  ]) {
    assert.equal(isShortLandscape(w,h), mode === 'strip');
    assert.equal(tableLayoutMode(w,h), mode);
    assert.equal(viewportTier(w,h), tier);
  }
  assert.equal(tableLayoutProfile(844,600).landscape, .5);
  assert.ok(tableLayoutProfile(844,601).landscape < .5);
  assert.equal(BREAKPOINTS.tinyMax, 359);
  assert.match(MEDIA_QUERIES.mobile, /max-width: 640px/);
  assert.match(MEDIA_QUERIES.shortLandscape, /480px.*landscape.*600px/);
});
