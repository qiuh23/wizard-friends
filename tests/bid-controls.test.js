import test from 'node:test';
import assert from 'node:assert/strict';
import { bindBidControls, disposeBidControls } from '../src/bid-controls.js';

function fixture({ count = 21, height = 390, width = 340, disabled = [] } = {}) {
  const listeners = {}, styles = {}, resizes = new Set(), observers = [];
  let focused;
  const buttons = Array.from({ length: count }, (_, value) => ({
    disabled: disabled.includes(value),
    focus() { focused = value; },
    scrollIntoView() {},
  }));
  globalThis.window = {
    innerHeight: height,
    addEventListener(key, callback) { if (key === 'resize') resizes.add(callback); },
    removeEventListener(key, callback) { if (key === 'resize') resizes.delete(callback); },
  };
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.disconnects = 0; observers.push(this); }
    observe() {}
    disconnect() { this.disconnects++; }
  };
  const root = { clientWidth: width, scrollWidth: count * 50 + 2, scrollLeft: 0, dataset: {},
    style: { setProperty(key, value) { styles[key] = value; } },
    querySelectorAll() { return buttons; }, addEventListener(key, cb) { listeners[key] = cb; },
    removeEventListener(key, cb) { if (listeners[key] === cb) delete listeners[key]; },
  };
  bindBidControls(root);
  return { root, styles, buttons, listeners, resizes, observers, focused: () => focused, disconnected: () => observers[0].disconnects === 1,
    key(key, index) { listeners.keydown({ key, target: buttons[index], preventDefault() {} }); } };
}

test.afterEach(() => disposeBidControls());

test('short landscape retains one scrollable row and all long-round options', () => {
  const f = fixture();
  assert.equal(f.styles['--bid-columns'], '21');
  assert.equal(f.root.dataset.after, 'true');
  f.key('End', 0); assert.equal(f.focused(), 20);
  f.key('Home', 20); assert.equal(f.focused(), 0);
  f.root._disposeBidControls(); assert.equal(f.disconnected(), true);
});

test('tall screens use two rows only when options need the space', () => {
  assert.equal(fixture({ height: 844 }).styles['--bid-columns'], '11');
  assert.equal(fixture({ count: 2, height: 844 }).styles['--bid-columns'], '2');
});

test('arrow and boundary navigation skip disabled options, without changing bids', () => {
  const f = fixture({ count: 6, disabled: [0, 2, 5] });
  f.key('ArrowRight', 1); assert.equal(f.focused(), 3);
  f.key('ArrowLeft', 3); assert.equal(f.focused(), 1);
  f.key('End', 1); assert.equal(f.focused(), 4);
  f.key('Home', 4); assert.equal(f.focused(), 1);
  f.buttons.forEach(b => { b.disabled = true; });
  assert.doesNotThrow(() => f.key('End', 1));
});

test('wheel scroll remains local to the overflowing bid group', () => {
  const f = fixture(); let prevented = false;
  f.listeners.wheel({ deltaX: 0, deltaY: 3, deltaMode: 1, preventDefault() { prevented = true; } });
  assert.equal(f.root.scrollLeft, 60); assert.equal(prevented, true);
  f.listeners.scroll(); assert.equal(f.root.dataset.before, 'true');
});

test('rebinding and leaving prediction dispose every observer and listener', () => {
  const f = fixture();
  const firstDispose = f.root._disposeBidControls, firstScroll = f.listeners.scroll;
  const secondDispose = bindBidControls(f.root);
  assert.equal(secondDispose, f.root._disposeBidControls);
  assert.equal(f.observers[0].disconnects, 1);
  assert.notEqual(f.listeners.scroll, firstScroll);
  assert.equal(f.resizes.size, 1);
  firstDispose();
  assert.equal(f.resizes.size, 1);
  assert.equal(f.observers[0].disconnects, 1);

  const nextListeners = { ...f.root, _disposeBidControls: undefined };
  const handlers = new Map();
  nextListeners.addEventListener = (key, callback) => handlers.set(key, callback);
  nextListeners.removeEventListener = (key, callback) => {
    if (handlers.get(key) === callback) handlers.delete(key);
  };
  const thirdDispose = bindBidControls(nextListeners);
  assert.deepEqual(f.listeners, {});
  assert.equal(f.observers[1].disconnects, 1);
  assert.deepEqual([...handlers.keys()], ['scroll', 'wheel', 'keydown', 'focusin']);
  assert.equal(f.resizes.size, 1);

  bindBidControls(null)();
  assert.equal(f.resizes.size, 0);
  assert.equal(handlers.size, 0);
  thirdDispose();
  assert.deepEqual(f.observers.map(observer => observer.disconnects), [1, 1, 1]);
  assert.equal(nextListeners._disposeBidControls, undefined);
  f.root.scrollLeft = 80;
  f.observers[0].callback();
  assert.equal(f.root.dataset.before, 'false', 'a queued callback on a disposed observer has no effect');
});
