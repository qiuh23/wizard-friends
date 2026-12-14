export function chatDOM(t) {
  const nodes = new Map();
  const makeNode = tag => ({
    tag, getClientRects: () => [{}], events:{}, contains(node) {return this.children.includes(node);},
    children: [], dataset: {}, attributes: {}, hidden: false,
    style: { setProperty() {} }, classList: { add() {}, toggle() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    append(...children) { this.children.push(...children); for (const node of children) node.parentElement = this; },
    prepend(node) { node.isConnected = true; node.parentElement = this; this.children.unshift(node); },
    replaceChildren() { this.children = []; },
    remove() { this.parentElement.children = this.parentElement.children.filter(child => child !== this); },
    insertBefore(node, next) { node.remove(); this.children.splice(this.children.indexOf(next),0,node); },
    querySelector(selector) {
      const child = this.children.find(node => node.tag === selector);
      if (child) return child;
      if (this.className === 'chat-dock') return this.children.find(node => '#' + node.id === selector);
      if (!nodes.has(selector)) nodes.set(selector, makeNode());
      return nodes.get(selector);
    },
    focus() { document.activeElement = this; }, select() {}, addEventListener(type, fn) { this.events[type] = fn; },
  });
  const body = makeNode();
  body.dataset.screen = 'game';
  const listeners = {};
  const mockGlobals = {
    document: { body, createElement: makeNode, addEventListener() {}, querySelectorAll: () => [] },
    window: { visualViewport: { offsetTop: 0, height: 210, addEventListener() {} }, addEventListener() {} },
    innerHeight: 844, matchMedia: () => ({ matches: true }), requestAnimationFrame: fn => fn(),
  };
  for (const [key, value] of Object.entries(mockGlobals)) {
    listeners[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  t.after(() => {
    for (const [key, old] of Object.entries(listeners)) {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    }
  });
  return { body, makeNode };
}
