import test from 'node:test';
import assert from 'node:assert/strict';
import { bindBidControls, computeBidColumns, disposeBidControls } from '../src/bid-controls.js';

function control() {
  const listeners = new Map();
  return {
    style: {}, dataset: {}, listeners, attributes: {},
    addEventListener(key, cb) { assert.ok(!listeners.has(key)); listeners.set(key, cb); },
    removeEventListener(key, cb) { assert.equal(listeners.get(key), cb); listeners.delete(key); },
    setAttribute(key, value) { this.attributes[key] = value; },
    click() { if (!this.disabled) listeners.get('click')?.(); },
  };
}
function fixture({ viewport = [844, 390], width = 345, expandedWidth = width, scope, count = 21, disabled = [] } = {}) {
  disposeBidControls();
  const win = Object.assign(control(), { innerWidth: viewport[0], innerHeight: viewport[1] });
  const prev = control(), next = control(), expand = control(), controls = control(), bench = control();
  bench.querySelector = () => controls;
  controls.querySelectorAll = () => [prev, next];
  controls.querySelector = () => expand;
  const buttons = Array.from({ length: count }, (_, value) => ({
    value, disabled: disabled.includes(value), focus() { f.focus = value; },
  }));
  const root = Object.assign(control(), { dataset: {bidScope:scope}, closest: () => bench, querySelectorAll: () => buttons,
    style: { setProperty(key, value) { this[key] = value; } } });
  Object.defineProperty(root, 'clientWidth', {
    get: () => bench.dataset.stripExpanded ? expandedWidth : width,
    set: value => { width = expandedWidth = value; },
  });
  globalThis.window = win;
  globalThis.document = { body: { dataset: {} } };
  const observers = [];
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(node) { assert.equal(node, root); }
    disconnect() { assert.ok(!this.disconnected); this.disconnected = true; }
  };
  const f = { root, buttons, bench, controls, prev, next, expand, win, observers,
    cols: () => Number(root.style['--bid-columns']),
    visible: () => buttons.filter(b => !b.hidden).map(b => b.value),
    key(key, i) { root.listeners.get('keydown')({ key, target: buttons[i], preventDefault() {} }); } };
  bindBidControls(root);
  return f;
}
test.afterEach(() => { bindBidControls(null); delete globalThis.window; delete globalThis.document; delete globalThis.ResizeObserver; });
const range = (start, end) => Array.from({ length: end - start + 1 }, (_, i) => i + start);

test('desktop and portrait wrap long rounds in natural order without hiding any bids', () => {
  for (const [viewport, width, columns] of [[[1440,900], 560, 7], [[390,844], 348, 7], [[320,568], 282, 5], [[350,780], 292, 6]]) {
    const f = fixture({ viewport, width });
    assert.equal(f.cols(), columns);
    assert.deepEqual(f.visible(), range(0, 20));
    assert.equal(f.bench.dataset.stripPaged, undefined);
    assert.equal(f.controls.hidden, true);
  }
  for (const [count, width, expected] of [[2,340,2],[11,600,11],[12,600,6],[14,600,7],[11,340,6],[21,320,6]]) {
    assert.equal(computeBidColumns(count, width), expected);
  }
});

test('short landscape pages and expands every value, then restores all buttons on rotation', () => {
  const f = fixture({width: 350});
  assert.equal(f.prev.disabled, true);
  assert.equal(f.bench.dataset.stripPaged, 'true');
  assert.equal(f.expand.textContent, '全部 0-20');
  assert.deepEqual(f.visible(), range(0, 6));
  f.next.click(); assert.deepEqual(f.visible(), range(7, 13));
  f.next.click(); assert.deepEqual(f.visible(), range(14, 20));
  assert.equal(f.next.disabled, true);
  f.prev.click(); assert.deepEqual(f.visible(), range(7, 13));
  f.expand.click(); assert.deepEqual(f.visible(), range(0, 20));
  assert.equal(f.expand.attributes['aria-expanded'], 'true');
  assert.equal(f.expand.textContent, '收起');
  f.expand.click(); assert.deepEqual(f.visible(), range(7, 13));
  Object.assign(f.win, { innerWidth: 390, innerHeight: 844 });
  f.win.listeners.get('resize')();
  assert.deepEqual(f.visible(), range(0, 20));
  assert.equal(f.bench.dataset.stripPaged, undefined);
  document.body.dataset.tableLayout = 'strip';
  f.root.clientWidth = 245;
  f.observers[0].callback();
  assert.deepEqual(f.visible(), range(0, 4));
  f.expand.click(); assert.equal(f.cols(), 5);
});

test('arrows cross page boundaries and skip disabled cells on both axes', () => {
  const f = fixture({ width: 350, disabled: [0, 7, 8, 20] });
  f.key('ArrowRight', 6); assert.equal(f.focus, 9); assert.equal(f.buttons[9].hidden, false);
  f.key('ArrowLeft', 9); assert.equal(f.focus, 6); assert.equal(f.buttons[6].hidden, false);
  f.key('End', 6); assert.equal(f.focus, 19); assert.equal(f.buttons[19].hidden, false);
  f.key('Home', 19); assert.equal(f.focus, 1);
  f.expand.click();
  f.key('ArrowDown', 1); assert.equal(f.focus, 15);
  f.key('ArrowUp', 15); assert.equal(f.focus, 1);
});

test('narrow strip fits fewer than five columns and expansion measures the centered dock', () => {
  const f = fixture({width:202,expandedWidth:344});
  assert.equal(f.cols(),4);
  assert.deepEqual(f.visible(),range(0,3));
  f.next.click();
  assert.deepEqual(f.visible(),range(4,7));
  f.expand.click();
  assert.equal(f.cols(),7);
  assert.deepEqual(f.visible(),range(0,20));
  f.expand.click();
  assert.deepEqual(f.visible(),range(4,7));
  f.root.clientWidth = 48;
  f.observers[0].callback();
  assert.equal(f.cols(),1);
  assert.equal(f.visible().length,1);
});

test('same-round remounts preserve page and expansion; a new round or leaving bid clears them', () => {
  const scope = '20:bid';
  let f = fixture({scope,width:350});
  f.next.click();
  f = fixture({scope,width:350});
  assert.deepEqual(f.visible(),range(7,13));
  f.expand.click();
  bindBidControls(null,scope);
  f = fixture({scope,width:350});
  assert.equal(f.bench.dataset.stripExpanded,'true');
  assert.deepEqual(f.visible(),range(0,20));
  f.expand.click();
  assert.deepEqual(f.visible(),range(7,13));
  f.expand.click();
  f = fixture({scope:'21:bid',width:350});
  assert.deepEqual(f.visible(),range(0,6));
  f.next.click();
  bindBidControls(null);
  f = fixture({scope:'21:bid',width:350});
  assert.deepEqual(f.visible(),range(0,6));
});

test('rebinding and leaving dispose listeners and ignore queued resize callbacks', () => {
  const f = fixture();
  const dispose = f.root._disposeBidControls;
  bindBidControls(f.root); dispose();
  assert.equal(f.observers[0].disconnected, true);
  assert.equal(f.win.listeners.size, 1);
  const before = f.cols();
  f.root.clientWidth = 200;
  f.observers[0].callback();
  assert.equal(f.cols(), before);
  bindBidControls(null)();
  assert.equal(f.root._disposeBidControls, undefined);
  for (const node of [f.root, f.prev, f.next, f.expand, f.win]) assert.equal(node.listeners.size, 0);
  assert.equal(f.observers[1].disconnected, true);
});
