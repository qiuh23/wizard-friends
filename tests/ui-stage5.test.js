import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';
import { renderTrumpDisplay, TrumpReveal } from '../src/trump-display.js';
import { SPECIAL_CARD_COLORS, TRUMP_COLORS } from '../src/trump-style.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const css = file => postcss.parse(read(file));
const declarations = (file, selector) => {
  const result = {};
  css(file).walkRules(rule => { if (rule.selector === selector) rule.walkDecls(d => result[d.prop] = d.value); });
  return result;
};
const tokens = declarations('src/styles/tokens.css', ':root');

test('stage5 gameplay felt uses the same two material tokens throughout the cascade', () => {
  const backgrounds = new Set();
  css('src/styles/table-stage.css').walkRules(rule => {
    if (!['.table', '.has-webgl .table', 'body[data-screen="game"] .table'].includes(rule.selector)) return;
    rule.walkDecls('background', d => {
      assert.equal(d.value, 'radial-gradient(ellipse at center, var(--felt-1), var(--felt-2) 80%)');
      backgrounds.add(rule.selector);
    });
  });
  assert.deepEqual(backgrounds, new Set(['.table', '.has-webgl .table', 'body[data-screen="game"] .table']));
});

test('fallback props and passive gold glow exist at desktop and mobile sizes, but not with WebGL', () => {
  const selector = 'body[data-screen="game"]:not(.has-webgl) .table-props';
  let found = false;
  css('src/styles/table-stage.css').walkRules(rule => {
    if (rule.selector !== selector) return;
    assert.equal(rule.parent.type, 'root'); found = true;
  });
  assert(found);
  assert.equal(declarations('src/styles/table-stage.css', '.table-props').display, 'none');
  assert.equal(declarations('src/styles/table-stage.css', selector)['pointer-events'], 'none');
  const pool = declarations('src/styles/table-stage.css', selector + ' :is(.prop-candle,.prop-book,.prop-orb)::after');
  assert.equal(pool['pointer-events'], 'none');
  assert.equal(pool['z-index'], '-1');
  assert.match(pool.background, /radial-gradient.*var\(--gold\) 24%/);
  assert.equal(pool['box-shadow'], 'var(--glow-candle)');
  assert.match(tokens['--glow-candle'], /var\(--gold\)/);
  assert.equal(declarations('src/styles/table-stage.css', 'body[data-screen="game"] .table-props').opacity, '.8');
});

class Element {
  constructor(tag) {
    this.ownerDocument = globalThis.document;
    this.isConnected = true;
    this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {};
    this.style = { setProperty(name, value) { this[name] = value; }, getPropertyValue(name) { return this[name]; }, removeProperty(name) { delete this[name]; } };
    this.classList = { add: name => { this.className += ' ' + name; } };
  }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  insertBefore(child, before) { child.parent = this; this.children.splice(this.children.indexOf(before), 0, child); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  setAttribute(name, value) { this.attributes[name] = value; }
  querySelector(selector) {
    const match = this.children.find(child => child.className?.split(' ').includes(selector.slice(1)));
    return match || this.children.map(child => child.querySelector(selector)).find(Boolean) || null;
  }
  addEventListener(name, listener) { this[name + 'Listener'] = listener; }
  showModal() { this.open = true; }
  close() { this.open = false; this.closeListener(); }
  focus() { this.focused = true; this.ownerDocument.activeElement = this; }
  matches() { return false; }
  closest() { return this.parent; }
  getClientRects() { return [this.getBoundingClientRect()]; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 22, height: 22 }; }
}

function trumpTable() {
  const table = new Element('section');
  const north = new Element('div'), badge = new Element('div');
  north.className = 'north-badge';
  badge.className = 'trump-display';
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-live', 'polite');
  north.append(badge);
  table.append(north);
  return { table, north, badge };
}

test('trump aura follows all four suits and both special cards without changing gameplay suit color', () => {
  const priorDocument = globalThis.document, priorWindow = globalThis.window, priorComputed = globalThis.getComputedStyle;
  const priorDialog = globalThis.HTMLDialogElement;
  globalThis.HTMLDialogElement = Element;
  globalThis.document = { createElement: tag => new Element(tag), body: new Element('body'), querySelector: selector => document.body.querySelector(selector) };
  globalThis.window = { innerWidth: 390, innerHeight: 844 };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '0' });
  try {
    const { table, north, badge } = trumpTable();
    const examples = [
      ...Object.entries(TRUMP_COLORS).filter(([suit]) => suit !== 'none').map(([trump, aura]) => ({ trump, reveal: { kind: 'number', suit: trump, rank: 4 }, aura })),
      { trump: null, phase: 'trump', reveal: { kind: 'wizard' }, aura: 'var(--accent)' },
      { trump: 'red', reveal: { kind: 'wizard' }, aura: 'var(--accent)' },
      { trump: null, reveal: { kind: 'jester' }, aura: 'var(--accent)' },
      { trump: null, reveal: null, aura: TRUMP_COLORS.none },
      { trump: null, reveal: null, options: { deckMode: 'mono' }, aura: TRUMP_COLORS.none },
    ];
    for (const example of examples) {
      const state = { phase: 'bid', round: 1, eventSeq: 1, events: [{ type: 'round', round: 1, seq: 1, time: 1000 }], trick: [], ...example };
      const before = JSON.stringify(state);
      renderTrumpDisplay(table, state);
      assert.deepEqual(table.children, [north]);
      assert.deepEqual(north.children, [badge], 'the React host stays in place');
      assert.equal(badge.children.length, 1, 'rerenders never duplicate the trump badge');
      const [label] = badge.children;
      renderTrumpDisplay(table, state);
      assert.equal(badge.children[0], label);
      assert.equal(label.tagName, example.reveal ? 'button' : 'div');
      assert.equal(badge.style['--trump-aura-color'], example.aura);
      assert.equal(table.style['--trump-color'], TRUMP_COLORS[example.trump || 'none']);
      assert.equal(badge.attributes.role, 'status');
      assert.equal(badge.attributes['aria-live'], 'polite');
      if (example.reveal) {
        label.onclick();
        const dialog = document.body.children.at(-1);
        assert.equal(dialog.open, true);
        assert.equal(dialog.attributes.closedby, 'any');
        assert.equal(dialog.style['--trump-aura-color'], example.aura);
        dialog.children[0].onclick();
        assert.equal(document.body.children.length, 0);
        assert.equal(badge.children.length, 1);
        assert.equal(label.focused, true);
        const reveal = new TrumpReveal(() => 1000);
        reveal.sync({ phase: 'lobby', round: 0 }, { initial: true });
        reveal.sync(state, { serverNow: 1000 });
        // The fake badge need not parse its SVG; the reveal root still receives the same aura.
        table.querySelector = selector => selector === '.table-trump' ? label : null;
        reveal.mount(table);
        assert.equal(reveal.root.style['--trump-aura-color'], example.aura);
        reveal.finish();
        delete table.querySelector;
      }
      assert.equal(JSON.stringify(state), before);
    }
  } finally {
    globalThis.HTMLDialogElement = priorDialog;
    globalThis.document = priorDocument; globalThis.window = priorWindow; globalThis.getComputedStyle = priorComputed;
  }
});

test('the public follow-suit chip stays beside trump while the lead suit is established', t => {
  const priorDocument = globalThis.document;
  globalThis.document = { createElement: tag => new Element(tag) };
  t.after(() => { globalThis.document = priorDocument; });
  const { table, badge } = trumpTable();
  const jester = { player: 0, card: { kind: 'jester' } };
  const lead = { player: 1, card: { kind: 'number', suit: 'red', rank: 7 } };
  const wizard = { player: 2, card: { kind: 'wizard' } };
  for (const [deckMode, trick, visible] of [
    ['standard', [], false],
    ['standard', [jester], false],
    ['standard', [jester, lead], true],
    ['standard', [jester, lead, wizard], true],
    ['standard', [wizard, lead], false],
    ['mono', [lead], false],
    ['standard', [], false],
  ]) {
    renderTrumpDisplay(table, { trump: 'blue', options: { deckMode }, trick });
    assert.equal(badge.children.length, visible ? 2 : 1);
    const [trumpBadge, followBadge] = badge.children;
    assert.equal(trumpBadge.className, 'table-trump');
    assert.equal(!!followBadge, visible);
    if (visible) {
      assert.equal(followBadge.className, 'table-lead-suit');
      assert.equal(followBadge.style['--lead-suit-color'], 'var(--suit-red)');
      assert.match(followBadge.attributes['aria-label'], /^跟红/);
      assert.match(followBadge.innerHTML, /· 跟<\/span><span class="trump-suit-icon" aria-hidden="true"><svg/);
    }
  }
});

test('trump and card marks mirror the approved suit palette', () => {
  assert.deepEqual(TRUMP_COLORS, { blue: '#7ab6e6', red: '#e07368', green: '#7ec498', yellow: '#ecc66c', none: '#f5efe2' });
  for (const [suit, color] of Object.entries(TRUMP_COLORS)) {
    assert.equal(tokens[suit === 'none' ? '--ui-text' : `--suit-${suit}`], color);
  }
  assert.deepEqual(SPECIAL_CARD_COLORS, { wizard: tokens['--suit-yellow'], jester: tokens['--suit-arcane'] });
});

test('HUD capsules, played owner dots and winner badges use distinct shared tokens', () => {
  const screen = 'body[data-screen="game"]';
  const played = screen + '[data-table-layout] .table .played-cards .played';
  const owner = declarations('src/styles/table-stage.css', played + ' > small');
  const dot = declarations('src/styles/table-stage.css', played + ' > small::before');
  const winner = declarations('src/styles/table-stage.css', played + '.winner .played-state');
  const seat = declarations('src/styles/table-stage.css', '.opponents .player');
  assert.equal(seat.background, 'var(--art-seat-plate)');
  assert.equal(tokens['--art-seat-plate'], 'rgba(10, 17, 15, .56)');
  assert.equal(seat['border-radius'], 'var(--radius-pill)');
  assert.equal(declarations('src/styles/table-stage.css', '.seat-plate').background, undefined);
  const lead = declarations('src/styles/table-stage.css', '.table-lead-suit');
  assert.equal(lead.color, 'var(--lead-suit-color)');
  assert.equal(lead.background, undefined);
  assert.equal(owner.background, 'var(--ui-hud-chip)');
  assert.equal(owner['border-radius'], 'var(--radius-pill)');
  assert.equal(owner.height, '20px');
  assert.equal(dot.width, '6px');
  assert.equal(dot.height, '6px');
  assert.equal(dot.background, 'var(--player-color)');
  assert.equal(winner.position, 'absolute');
  assert.equal(winner.bottom, 'calc(100% + 1px)');
  assert.equal(winner.border, '1px solid var(--gold)');
  assert.equal(winner.color, 'var(--gold-bright)');
  assert.equal(winner['box-shadow'], 'var(--effect-played-winner-badge)');
  assert.equal(declarations('src/styles/table-stage.css', played + '.winner .played-state::before').content, "'◆'");
  assert.equal(declarations('src/styles/table-stage.css', 'body[data-phase="finished"] .played-cards').opacity, undefined);
});

test('the north badge combines round, trump and follow-suit while the reveal keeps its halo', () => {
  const tableCSS = 'src/styles/table-stage.css';
  const reveal = declarations(tableCSS, '.trump-reveal-label');
  assert.equal(reveal.background, 'var(--ui-surface)');
  assert.equal(reveal.color, 'var(--trump-aura-color)');
  assert.equal(reveal['box-shadow'], 'var(--effect-trump-halo)');
  assert.equal(reveal.border, '1px solid var(--trump-aura-color)');
  assert.match(tokens['--effect-trump-halo'], /^var\(--shadow-2\), .*currentColor 35%/);

  const cascade = {};
  const north = {};
  const badge = 'body[data-game-theme="wizard"][data-screen="game"] .north-badge .table-trump';
  for (const [, path] of read('src/main.js').matchAll(/import '\.\/([^']+\.css)'/g)) {
    Object.assign(cascade, declarations('src/' + path, badge));
    Object.assign(north, declarations('src/' + path, '.north-badge'));
  }
  assert.equal(north.background, 'var(--ui-hud-surface)');
  assert.equal(north.border, '1px solid var(--ui-border)');
  assert.equal(north['border-radius'], 'var(--radius-pill)');
  assert.equal(north.display, 'inline-flex');
  assert.equal(north.height, '30px');
  assert.equal(north['white-space'], 'nowrap');
  assert.equal(cascade.background, 'none');
  assert.equal(cascade.border, '0');
  assert.equal(cascade.color, 'var(--trump-color)');
  assert.equal(cascade.padding, '0');
  assert.equal(declarations(tableCSS, '.north-badge button.table-trump::after').height, '44px');
});

mkdirSync('.local/component-tests', { recursive: true });
const modulePath = new URL('../.local/component-tests/stage5-settlement.mjs', import.meta.url);
writeFileSync(modulePath, buildSync({ entryPoints: ['src/ui/settlement.tsx'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, jsx: 'automatic' }).outputFiles[0].contents);
const { Settlement } = await import(modulePath.href);
const model = (phase = 'roundEnd', hit = true) => ({
  me: 'p0', isHost: true, spectating: false,
  state: { phase, round: 1, players: [
    { id: 'p0', name: '玩家一', score: 20, online: true },
    { id: 'p1', name: '玩家二', score: 20, online: true },
    { id: 'p2', name: '玩家三', score: -10, online: true },
  ], lastWinner: 0, history: [{ round: 1, result: [
    { id: 'p0', bid: 0, won: hit ? 0 : 1, delta: hit ? 20 : -10, total: 20 },
    { id: 'p1', bid: 0, won: 0, delta: 20, total: 20 },
    { id: 'p2', bid: 1, won: 0, delta: -10, total: -10 },
  ] }] },
});
const render = value => renderToStaticMarkup(createElement(Settlement, { model: value }));

test('round outcomes get subtle hit/miss hooks while tricks and spectators remain neutral', () => {
  assert.match(render(model()), /class="table-result result-hit" role="status" aria-label="第 1 轮结算/);
  assert.match(render(model('roundEnd', false)), /class="table-result result-miss"/);
  assert.match(render(model('trickEnd')), /class="table-result"/);
  assert.match(render({ ...model(), me: 'spectator', spectating: true }), /class="table-result"/);
  for (const [selector, color] of [['body[data-screen="game"] .table-result:is(.result-hit,.result-miss)', '--score-plus'], ['body[data-screen="game"] .table-result.result-miss', '--score-minus']]) {
    const style = declarations('src/styles/hand-actions.css', selector);
    assert.equal(style.background, `color-mix(in srgb, var(${color}) 10%, transparent)`);
  }
  assert.equal(declarations('src/styles/hand-actions.css', 'body[data-screen="game"] .table-result:is(.result-hit,.result-miss)')['border-left'], '3px solid var(--score-plus)');
});

test('final ranking highlights every tied winner without changing ranks, totals, labels or actions', () => {
  const value = model('finished'), before = JSON.stringify(value), html = render(value);
  assert.equal((html.match(/class="final-rank final-rank-first"/g) || []).length, 2);
  assert.equal((html.match(/class="final-rank final-rank-first">1<\/td>/g) || []).length, 2);
  assert.match(html, /class="final-rank">3<\/td>/);
  assert.match(html, /class="final-delta positive">\+20<\/td>/);
  assert.match(html, /class="final-delta negative">-10<\/td>/);
  assert.match(html, /aria-label="最终分数播报，可滚动"/);
  assert.match(html, /id="rematch"[^>]*>再来一局<\/button>/);
  assert.equal(JSON.stringify(value), before);
  value.state.lifecycle = { closeAfterRound: true };
  assert.match(render(value), /id="confirm-results"/);
  value.pendingSettlement = true;
  assert.match(render(value), /disabled=""/);
  value.me = 'spectator'; value.spectating = true;
  assert.doesNotMatch(render(value), /id="confirm-results"/);
});

test('production settlement waits for the authority to open continuation confirmation', () => {
  const deadline = Date.now() + 60000;
  for (const resultsDeadline of [null, deadline]) {
    const value = model('trickEnd');
    value.state.lifecycle = { closeAfterRound: true, resultsDeadline };
    const html = render(value);
    assert.doesNotMatch(html, /id="confirm-results"|settlement-panel/);
    assert.match(html, /class="table-result"/);
    assert.match(html, /id="trick-review-timer"/);
  }
  const round = model('roundEnd');
  round.state.lifecycle = { closeAfterRound: true, resultsDeadline: null };
  const roundWaiting = render(round);
  assert.match(roundWaiting, /等待玩家确认结果/);
  assert.doesNotMatch(roundWaiting, /id="confirm-results"|settlement-panel/);
  round.state.lifecycle.resultsDeadline = deadline;
  assert.match(render(round), /id="confirm-results"[^>]*>确认结果并离开<\/button>/);

  const final = model('finished');
  final.state.lifecycle = { closeAfterRound: true, resultsDeadline: null };
  const waiting = render(final);
  assert.match(waiting, /class="final-results"/);
  assert.match(waiting, /等待玩家确认结果/);
  assert.doesNotMatch(waiting, /id="confirm-results"|id="rematch"/);
  final.state.lifecycle.resultsDeadline = deadline;
  const open = render(final);
  assert.match(open, /class="final-results"/);
  assert.match(open, /id="confirm-results"[^>]*>确认结果并离开<\/button>/);
  assert.doesNotMatch(render({ ...final, me: '', spectating: true }), /id="confirm-results"/);
  final.state.players[0].bot = true;
  assert.doesNotMatch(render(final), /id="confirm-results"/);
  final.state.players[0].bot = false;
  final.state.lifecycle.resultsConfirmed = ['p0'];
  assert.match(render(final), /id="confirm-results"[^>]*disabled=""[^>]*>已确认，等待其他玩家<\/button>/);
});

test('results use 40px rows, quiet stripes, muted non-winner ranks and tokenized signed scores', () => {
  assert.equal(declarations('src/styles/hand-actions.css', 'body[data-screen="game"] .final-results :is(th,td)').height, '40px');
  assert.equal(declarations('src/styles/hand-actions.css', '.final-results tbody tr:nth-child(even)').background, 'var(--score-stripe)');
  assert.equal(tokens['--score-stripe'], 'rgba(255, 255, 255, .03)');
  assert.equal(declarations('src/styles/hand-actions.css', '.final-results .final-rank').color, 'var(--ui-text-muted)');
  const first = declarations('src/styles/hand-actions.css', '.final-results .final-rank-first');
  assert.equal(first.color, 'var(--gold)'); assert.match(first.font, /var\(--font-size-24\).*var\(--font-display\)/);
  assert.equal(tokens['--score-plus'], '#7ccba0'); assert.equal(tokens['--score-minus'], '#e08272');
});

test('home primary has a physical gold edge and secondaries use the shared control surface', () => {
  const primary = declarations('src/styles/entry-lobby.css', '.menu-options .menu-primary');
  assert.equal(primary.background, 'var(--gold)'); assert.equal(primary.color, 'var(--gold-ink)');
  assert.equal(tokens['--gold-edge'], '#8a6d3b');
  assert.equal(tokens['--effect-home-menu-menu-options-menu-primary-19'], '0 3px 0 var(--gold-edge)');
  assert.equal(declarations('src/styles/entry-lobby.css', '.menu-options .menu-tile').background, 'var(--ui-control)');
  assert.equal(declarations('src/styles/entry-lobby.css', '.menu-options .menu-primary:disabled')['box-shadow'], 'none');
});
