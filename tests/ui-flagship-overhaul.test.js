import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, addPlayer, createGame, deck, viewFor } from '../src/game.js';
import { positionFeltReadouts } from '../src/table-layout-dom.js';
import { tableRect } from '../src/table-layout.js';
import { deriveFeedback as feedback } from '../src/ui/feedback-events.ts';
import { deriveTacticalHelper as hint } from '../src/ui/tactical-helper.ts';
import { mountUI, homeModel } from './ui-dom.js';

const module = { exports: {} };
const bundle = buildSync({
  stdin: { contents: ['transient-feedback', 'table', 'scores', 'card-matrix']
    .map(name => `export * from './src/ui/${name}';`).join('\n'), resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, jsx: 'automatic',
  define: { 'import.meta.url': JSON.stringify(new URL('../src/card-art.js', import.meta.url).href) },
});
runInNewContext(bundle.outputFiles[0].text, { module, require: createRequire(import.meta.url), URL });
const { TransientFeedback, TableScreen,
  CardMatrix, cardMatrix, remainingDeckCount, Scores, hitRate } = module.exports;
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const card = id => deck().find(c => c.id === id);
const play = (player, id) => ({ player, card: card(id) });
function game(count = 3) {
  const g = createGame();
  for (let i = 0; i < count; i++) addPlayer(g, 'p' + i, ['松', '竹', '梅', '兰'][i]);
  return g;
}
function view(phase = 'play') {
  const g = game();
  Object.assign(g, { phase, turn: 0, round: 3, cardsPerRound: 3, maxRounds: 20, completedTricks: 0 });
  g.players[0].hand = [card('red-5'), card('blue-4')];
  return viewFor(g, 'p0');
}
const modelFor = state => ({ ...homeModel, state, me: 'p0', practice: true, cardTiming: () => ({ enterMs: 0, collectMs: null }) });

test('public bid balance and strict dealer prohibition include zero', () => {
  const s = view('bid');
  assert.equal(hint(s, 'p0').risk, 'safe');
  for (const [bid, risk, text] of [[1, 'caution', '缺口 2'], [3, 'safe', '全桌已叫 3/3 墩'], [4, 'caution', '超叫 +1']]) {
    s.players[1].bid = Math.min(bid, 3);
    s.players[2].bid = Math.max(0, bid - 3);
    assert.equal(hint(s, 'p0').risk, risk);
    assert.ok(hint(s, 'p0').text.includes(text));
  }
  s.options.strict = true;
  s.players[2].bid = 0;
  s.bids = [1, 2, 3];
  assert.equal(hint(s, 'p0').text, '全桌已叫 3/3 墩 · 尾家禁叫 0 墩');
  assert.equal(hint(s, 'p0').risk, 'danger');
  assert.equal(hint({ ...s, canBid: false }, 'p0'), null);
});

test('private bidding reads submission flags only, even with foresight', () => {
  for (const mode of ['hidden', 'secret']) {
    const s = view('bid');
    s.options.predictionMode = mode;
    s.foresightActive = true;
    s.players[1].bidSubmitted = true;
    for (const p of s.players) {
      for (const field of ['bid', 'hand']) Object.defineProperty(p, field, { get() { assert.fail('read ' + field); } });
    }
    assert.equal(hint(s, 'p0').text, '已交 1/3 人 · 本轮 3 墩');
    assert.equal(hint(s, 'p0').risk, 'safe');
  }
});

test('play guidance uses the actual winner, follows suit only when held and flags overtrick risk', () => {
  const s = view();
  s.players[0].bid = 1;
  const read = () => hint(s, 'p0');
  assert.equal(read().text, '领出 · 任意出牌');
  assert.equal(read().risk, 'safe');
  s.trick = [play(1, 'jester-0'), play(2, 'blue-13')];
  assert.equal(read().text, '须跟 蓝 · 当前最大：蓝13');
  assert.equal(read().risk, 'caution');
  s.players[0].won = 1;
  assert.equal(read().risk, 'danger');
  s.players[0].hand = [card('red-5')];
  assert.equal(read().risk, 'safe');
  assert.match(read().text, /缺蓝 · 任意出牌/);
  s.trump = 'yellow';
  s.trick = [play(1, 'blue-13'), play(2, 'yellow-1')];
  assert.match(read().text, /当前最大：黄1/);
  assert.equal(read().risk, 'caution');
  s.trick = [play(2, 'wizard-2')];
  assert.equal(read().text, '无领出花色 · 任意出牌 · 当前最大：巫师');
  assert.equal(read().risk, 'caution');
  s.players[0].hand = [card('wizard-1')];
  s.legal = ['wizard-1'];
  s.trick = [play(2, 'yellow-1')];
  assert.equal(read().risk, 'danger');
  s.players[0].won = 2;
  assert.equal(read().risk, 'danger');
  assert.equal(hint(s, 'p1'), null);
  assert.equal(hint({ ...s, lifecycle: { paused: true } }, 'p0'), null);
});

test('action-only helper, public felt projections, played tags and remaining count', () => {
  const s = view();
  s.players[0].bid = 0;
  s.players[1].bid = 1;
  s.trump = 'red';
  s.trick = [play(1, 'red-11')];
  s.reveal = card('red-1');
  const table = (patch = {}) => render(TableScreen, { model: { ...modelFor(s), ...patch } });
  const html = table();
  assert.match(html, /tactical-helper-chip" data-risk="danger"/);
  assert.equal(html.match(/class="felt-seat-telemetry"/g).length, 3);
  assert.match(html, /0\/0<sup data-gain="true">\+20/);
  assert.match(html, /0\/1<sup data-gain="false">-10/);
  assert.match(html, /牌堆剩余 50 张/);
  assert.match(html, /played-card-tags"><span>领出<\/span><span>主牌<\/span><strong>当前最大/);
  assert.doesNotMatch(table({ pendingPlay: true }), /tactical-helper-chip/);
  s.options.predictionMode = 'secret';
  s.turn = 2;
  assert.doesNotMatch(table(), /tactical-helper-chip|play-confirm|<sup data-gain/);
  assert.equal(table().match(/0\/\?<\/span>/g).length, 3);
  s.phase = 'trickEnd';
  s.trick.push(play(2, 'wizard-0'), play(0, 'jester-0'));
  assert.match(table(), /<span>巫师<\/span><strong>赢墩/);
  assert.match(table(), /<span>小丑<\/span>/);
  s.cardsPerRound = 20;
  assert.doesNotMatch(table(), /deck-count-capsule/);
});

test('initial, paused, reconnect, stale and repeated snapshots cannot replay transitions', () => {
  const prev = view('bid'), next = { ...prev, phase: 'play', trump: 'red', eventSeq: 1,
    events: [{ seq: 1, round: 3, time: 1000, type: 'turn' }] };
  const empty = { feed: [] };
  const active = feedback(prev, next, empty, { now: 1000 });
  assert.equal(active.banner.text, '出牌阶段 · 主牌 红');
  assert.ok(active.banner.expires <= 2150);
  assert.equal(feedback(next, { ...next, chatSeq: 12 }, active, { now: 1600 }).banner, active.banner);
  assert.equal(feedback(next, next, active, { now: 2150 }).banner, undefined);
  assert.equal(feedback(prev, next, empty, { now: 9000 }).banner, undefined);
  for (const lifecycle of [{ paused: true }, { reconnecting: true }, { continuationVote: {} }]) {
    assert.equal(feedback(prev, { ...next, lifecycle }, active, { now: 1000 }).banner, undefined);
    assert.equal(feedback({ ...prev, lifecycle }, next, active, { now: 1000 }).banner, undefined);
  }
  for (const before of [undefined, prev]) {
    assert.equal(feedback(before, next, active, { initial: true, now: 1000 }).banner, undefined);
  }
});

test('public events include flip, specials and trick result, expire individually and reset', () => {
  const now = Date.now();
  const prev = view('roundEnd');
  const dealt = { ...prev, phase: 'bid', round: 4, reveal: card('blue-12'), eventSeq: 1,
    events: [{ type: 'round', round: 4, seq: 1, time: now }] };
  const flip = feedback(prev, dealt, { feed: [] }, { now });
  assert.equal(flip.banner.text, '第 4 轮 · 叫墩预测');
  assert.equal(flip.feed[0].text, '翻出主牌 · 蓝12');
  const resolved = { ...dealt, phase: 'trickEnd', lastWinner: 1, completedTricks: 2, eventSeq: 4,
    events: [...dealt.events, ...[
      { type: 'play', ...play(0, 'jester-1') }, { type: 'play', ...play(1, 'wizard-0') },
      { type: 'trickEnd', winner: 1, completedTricks: 2 },
    ].map((e, i) => ({ ...e, round: 4, seq: i + 2, time: now + 100 * i }))] };
  const notices = feedback(dealt, resolved, flip, { now: now + 200 });
  assert.equal(notices.banner.text, '本墩结算 · 竹 赢墩');
  assert.equal(notices.feed.length, 3);
  assert.equal(notices.feed[0].text, '松 打出小丑避让');
  assert.equal(notices.feed[1].text, '竹 打出巫师压制');
  assert.equal(notices.feed[2].text, '竹 收下第 2 墩');
  assert.match(render(TransientFeedback, notices), /phase-slash-banner.*trigger-event-feed/);
  for (const [elapsed, expected] of [[300, 3], [3500, 2], [3700, 0]]) {
    assert.equal(feedback(resolved, resolved, notices, { now: now + elapsed }).feed.length, expected);
  }
  assert.equal(feedback(dealt, resolved, flip, { initial: true, now }).feed.length, 0);
  assert.equal(feedback(dealt, { ...resolved, lifecycle: { paused: true } }, flip, { now }).feed.length, 0);
  assert.equal(feedback(resolved, view('lobby'), notices, { now }).feed.length, 0);
});

test('matrix deduplicates trick, played cards and reveal without consulting any hands', () => {
  const state = view();
  state.reveal = card('green-11');
  assert.match(render(CardMatrix, { state }), /本轮尚未出牌/);
  state.playedCards = [play(1, 'red-1'), play(0, 'wizard-0')];
  state.trick = [play(0, 'wizard-0'), play(2, 'jester-3')];
  for (const p of state.players) Object.defineProperty(p, 'hand', { get() { assert.fail('private hand read'); } });
  Object.defineProperty(state, 'deck', { get() { assert.fail('undealt cards read'); } });
  const m = cardMatrix(state);
  assert.deepEqual(Array.from(m.rows, r => r.cards.length), [13, 13, 13, 13, 4, 4]);
  assert.equal(m.seen, 4);
  const html = render(CardMatrix, { state, focus: 'p0' });
  assert.match(html, /本轮已现牌 4 \/ 60/);
  assert.equal(html.match(/matrix-card-tile is-played/g).length, 4);
  assert.match(html, /wizard-0"[^>]+is-played is-focused/);
  assert.doesNotMatch(html, /本轮尚未出牌/);
});

test('mono catalog follows the actual public suit assignments and pack sizes', () => {
  for (const count of [3, 4]) {
    const g = game(count);
    act(g, 'p0', { type: 'start', options: { ...g.options, deckMode: 'mono' } });
    const s = viewFor(g, 'p0');
    const first = s.players[0].monoSuit;
    s.trick = [{ player: 0, card: { kind: 'wizard', id: 'wizard-' + first } }];
    const m = cardMatrix(s);
    assert.equal(m.total, 15 * count);
    assert.equal(m.rows.length, count + 2);
    assert.equal(m.rows.at(-1).cards.length, count);
    assert.equal(m.rows.at(-2).cards.filter(c => c.played).length, 1);
    assert.equal(remainingDeckCount(s), count * 11);
    assert.equal(remainingDeckCount({ ...s, cardsPerRound: 15 }), 0);
  }
});

test('inspector supports four panels, live delta, settled hit rates and selected player across tabs', () => {
  const s = view(), props = { model: { ...modelFor(s), scoresOpen: true } };
  assert.equal(hitRate(s, 'p0'), null);
  assert.match(render(Scores, props), /命中率 —/);
  s.players[0].bid = 0;
  s.history = [1, 2].map(round => ({ round, result: [{ id: 'p0', won: 1, bid: round, delta: 30, total: 30 }] }));
  s.playedCards = [play(0, 'red-2')];
  s.log = ['松 赢得第 1 墩。'];
  const html = render(Scores, props);
  assert.match(html, /inspector-layout.*inspector-summary.*命中率 50%.*\+20.*inspector-detail/);
  const ui = mountUI();
  const model = { ...props.model, actions: {
    focusScorePlayer: id => { model.scoreSource = id; },
    selectScoreTab: tab => { model.scoreTab = tab; },
  } };
  ui.renderUI(model);
  ui.dispatch('click', ui.find('[data-player-row="p0"]'));
  for (const [tab, selector] of [['matrix', '.is-focused'], ['history', '.ledger-focus'], ['log', '.log-focus'], ['ranking', '.score-row-focus']]) {
    ui.dispatch('click', ui.find('#tab-' + tab));
    ui.renderUI({ ...model });
    assert.equal(ui.find('#tab-' + tab).getAttribute('aria-selected'), 'true');
    assert.equal(ui.find('#panel-' + tab).getAttribute('hidden'), null);
    assert.ok(ui.find(selector), selector);
  }
});

test('readouts follow deck geometry and avoid occupied card slots without moving them', () => {
  const node = seat => ({ dataset: { seat }, style: {
    getPropertyValue(k) { return this[k]; }, setProperty(k, v) { this[k] = v; },
  } });
  const capsule = node(), badges = [0, 1, 2, 3].map(node);
  const stageRect = tableRect(100, 60, 1100, 660);
  const snapshot = { table: { querySelector: () => capsule, querySelectorAll: () => badges },
    zones: { mode: 'ring', stageRect, stageObstacles: [] }, tableRect: tableRect(10, 20, 1210, 820), seats: new Map(),
    layout: { slots: new Map([['a', { rect: tableRect(380, 540, 820, 660) }]]) } };
  positionFeltReadouts(snapshot, { left: 200, top: 80, width: 80, height: 50 });
  assert.equal(capsule.style['--deck-x'], '230px');
  assert.equal(capsule.style['--deck-y'], '100px');
  assert.equal(badges[0].dataset.positioned, 'false');
  assert.equal(badges[1].dataset.positioned, 'true');
  positionFeltReadouts(snapshot, null);
  assert.equal(capsule.dataset.positioned, 'false');
});

test('narrow inspector moves the summary into the ranking panel and keeps the close control separate', () => {
  const ui = mountUI();
  ui.document.defaultView.matchMedia = query => ({
    matches: query === '(max-width: 768px)', addEventListener() {}, removeEventListener() {},
  });
  const model = { ...modelFor(view()), scoresOpen: true, scoreTab: 'ranking' };
  ui.renderUI(model);
  const tabs = ui.find('.score-tabs');
  assert.deepEqual(tabs.children.map(t => t.id), ['tab-ranking', 'tab-matrix', 'tab-history', 'tab-log']);
  assert.ok(ui.find('#panel-ranking').find('.inspector-summary'));
  assert.equal(tabs.contains(ui.find('.close-scores')), false);
  ui.renderUI({ ...model, scoreTab: 'matrix' });
  assert.equal(ui.find('#panel-ranking').getAttribute('hidden'), '');
  assert.ok(ui.find('#panel-matrix').find('.card-matrix'));
});

test('authoritative deal, bid, trick and settlement snapshots generate fresh feedback once', () => {
  const g = game();
  let now = 1000, prev = viewFor(g, 'p0'), notices = { feed: [] };
  const run = action => {
    now += 100;
    act(g, g.players[g.turn].id, action, () => .25, now);
    const state = viewFor(g, 'p0');
    notices = feedback(prev, state, notices, { now });
    prev = state;
  };
  run({ type: 'start' });
  assert.match(notices.feed[0].text, /翻出主牌/);
  if (g.phase === 'trump') run({ type: 'trump', suit: 'red' });
  assert.equal(notices.banner.text, '第 1 轮 · 叫墩预测');
  for (let i = 0; i < 3; i++) run({ type: 'bid', value: 0 });
  assert.match(notices.banner.text, /出牌阶段/);
  for (let i = 0; i < 3; i++) run({ type: 'play', card: g.players[g.turn].hand[0].id });
  assert.equal(notices.banner.text, '第 1 轮结算');
  assert.match(notices.feed.at(-1).text, /收下第 1 墩/);
  const again = feedback(prev, viewFor(g, 'p0'), notices, { now: now + 200 });
  assert.deepEqual(again, notices);
});
