import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);
const compiled = buildSync({
  entryPoints: ['src/ui/root.tsx'], bundle: true, format: 'cjs', platform: 'node',
  jsx: 'automatic', loader: { '.css': 'empty' }, write: false,
  define: { 'import.meta.url': JSON.stringify(new URL('../src/card-art.js', import.meta.url).href) },
}).outputFiles[0].text;

// The React DOM renderer runs against a small in-memory document so this test
// can exercise reconciliation without starting a browser in the unit suite.
export function mountUI() {
  const html = 'http://www.w3.org/1999/xhtml';
  let document;
  class Element {
    nodeType = 1;
    parentNode = null;
    children = [];
    attributes = new Map();
    listeners = new Map();
    style = { setProperty(name, value) { this[name] = String(value); } };
    ownerDocument = document;
    constructor(name, namespaceURI = html) {
      this.localName = name;
      this.nodeName = this.tagName = namespaceURI === html ? name.toUpperCase() : name;
      this.namespaceURI = namespaceURI;
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    setAttributeNS(ns, name, value) { this.setAttribute(name, value); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    removeAttribute(name) { this.attributes.delete(name); }
    get options() { return this.children; }
    get id() { return this.getAttribute('id'); }
    get classList() {
      return { toggle: (name, force) => {
        const classes = new Set((this.getAttribute('class') || '').split(/\s+/).filter(Boolean));
        if (force) classes.add(name);
        else classes.delete(name);
        this.setAttribute('class', [...classes].join(' '));
      } };
    }
    appendChild(child) { return this.insertBefore(child, null); }
    insertBefore(child, before) {
      child.parentNode?.removeChild(child);
      const index = before ? this.children.indexOf(before) : this.children.length;
      this.children.splice(index, 0, child);
      child.parentNode = this;
      return child;
    }
    removeChild(child) {
      this.children.splice(this.children.indexOf(child), 1);
      child.parentNode = null;
      if (child.contains?.(document.activeElement)) document.activeElement = document.body;
      return child;
    }
    replaceChildren() { for (const child of [...this.children]) this.removeChild(child); }
    contains(node) {
      for (; node; node = node.parentNode) if (node === this) return true;
      return false;
    }
    focus() { document.activeElement = this; }
    addEventListener(name, handler, capture) {
      const key = `${name}:${capture === true}`;
      const handlers = this.listeners.get(key) || [];
      this.listeners.set(key, [...handlers, handler]);
      capture?.signal?.addEventListener('abort', () => this.removeEventListener(name, handler), { once:true });
    }
    removeEventListener(name, handler) {
      for (const capture of [true, false]) {
        const key = `${name}:${capture}`;
        this.listeners.set(key, (this.listeners.get(key) || []).filter(listener => listener !== handler));
      }
    }
    querySelector(selector) { return this.find(selector); }
    showModal() { this.open = true; }
    close() {
      if (!this.open) return;
      this.open = false;
      dispatch('close', this);
    }
    find(selector) {
      const attribute = selector.match(/^\[([^=\]]+)="([^"]*)"\]$/);
      const matches = node => attribute ? node.getAttribute?.(attribute[1]) === attribute[2]
        : selector.startsWith('#') ? node.id === selector.slice(1)
        : selector === '[data-modal-initial]:not(:disabled)' ? node.getAttribute?.('data-modal-initial') != null && !node.disabled
        : selector.startsWith('.') ? node.getAttribute?.('class')?.split(/\s+/).includes(selector.slice(1))
        : node.localName === selector;
      return this.children.find(matches) ?? this.children.map(node => node.find?.(selector)).find(Boolean);
    }
    closest(selector) {
      for (let node = this; node; node = node.parentNode) {
        if (selector === '[data-card]' && node.getAttribute?.('data-card') != null) return node;
        if (node.localName === selector) return node;
      }
      return null;
    }
    get dataset() {
      return Object.fromEntries([...this.attributes].filter(([name]) => name.startsWith('data-'))
        .map(([name, value]) => [name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), value]));
    }
  }
  document = new Element('#document');
  document.nodeType = 9;
  document.ownerDocument = document;
  document.createElement = name => new Element(name);
  document.createElementNS = (ns, name) => new Element(name, ns);
  document.createTextNode = nodeValue => ({ nodeType: 3, nodeValue, ownerDocument: document });
  document.documentElement = document.appendChild(new Element('html'));
  document.body = document.documentElement.appendChild(new Element('body'));
  document.activeElement = document.body;
  const host = document.body.appendChild(new Element('div'));
  host.setAttribute('id', 'app');
  document.getElementById = id => document.find('#' + id);
  const media = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  class HTMLDialogElement { closedBy; }
  HTMLDialogElement.prototype.closedBy = 'any';
  const window = { document, HTMLIFrameElement: class {}, matchMedia: media };
  document.defaultView = window;
  const module = { exports: {} };
  runInNewContext(compiled, {
    module, require, URL, location: { pathname: '/' }, document, window, matchMedia: media,
    console, process, AbortController, HTMLDialogElement, navigator, performance, setTimeout, clearTimeout, queueMicrotask,
  });
  const find = selector => host.find(selector);
  function dispatch(type, target, props = {}) {
    const event = {
      type, target, button: 0, preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.cancelBubble = true; }, ...props,
    };
    const path = [];
    for (let node = target; node; node = node.parentNode) path.push(node);
    for (const capture of [true, false]) {
      for (const node of capture ? [...path].reverse() : path) {
        for (const handler of node.listeners?.get(`${type}:${capture}`) ?? []) handler(event);
        if (event.cancelBubble) return event;
      }
    }
    return event;
  }
  return { ...module.exports, document, find, dispatch };
}

export const homeModel = {
  state: null, domestic: false, nickname: '星河', busy: false, joinOpen: false,
  returnRooms: [], practiceSaved: false, lobbyURL: '/lobby/', lobbyPanel: 'players', quickPlay: false,
  publicCode: '', preferredBotDifficulty: 'smart', handSort: 'suit', roomEpoch: 1,
  cardTiming: () => ({ enterMs: 1000, collectMs: null }),
};
