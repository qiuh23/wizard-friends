import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { mountUI, homeModel } from './ui-dom.js';
import { buildSync } from 'esbuild';
import postcss from 'postcss';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Group, Vector3 } from 'three';
import { chooseLobbyRule, showLobbyPanel } from '../scripts/lobby-smoke-controls.mjs';
import { loadRuntimeConfig, normalizeJoinCode, parseRoomCode } from '../src/backend-entry.js';
import { act, createGame, addPlayer } from '../src/game.js';
import { RoomSocial } from '../src/room-social.js';
import { estimatedRoundsInfo, RULE_LABELS, ruleSetupHTML } from '../src/rule-ui.js';
import { DEFAULT_OPTIONS } from '../src/rules-options.js';
import { settlementHTML } from '../src/settlement.js';
import { tableLayoutMode } from '../src/table-layout.js';
import { CARD_COLLECT_MS, LEADING_CARD_SCALE, TableMotion } from '../src/table-motion.js';
import { rankPlayers, scrollScorePanelToPlayer } from '../src/table-summary.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const main = read('src/main.js');
const between = (start, end) => main.slice(main.indexOf(start), main.indexOf(end, main.indexOf(start)));
const compiled = buildSync({
  stdin: { contents: `export * from './src/ui/entry.tsx';
    export * from './src/ui/scores.tsx';
    export * from './src/ui/settlement.tsx';`, resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, jsx: 'automatic',
  define: { 'import.meta.url': JSON.stringify(new URL('../src/card-art.js', import.meta.url).href) },
}).outputFiles[0].text;
const components = { exports: {} };
runInNewContext(compiled, { module: components, require: createRequire(import.meta.url), URL });
const { HomeScreen, JoinRoomModal, LobbyScreen, LobbyStart, RuleSetup, Scores, Settlement } = components.exports;
const render = (Component, model) => renderToStaticMarkup(createElement(Component, { model }));
const players = scores => scores.map((score, i) => ({
  id: `p${i}`, name: `玩家 ${i}`, score, bid: 0, won: 0, online: true,
}));
const gameView = (scores, overrides = {}) => ({
  players: players(scores), options: { ...DEFAULT_OPTIONS }, phase: 'lobby',
  round: 1, log: [], history: [], ...overrides,
});
const roomModel = (state, overrides = {}) => ({
  state, me: 'p0', domestic: false, isHost: true, scoresOpen: true,
  scoreSource: null, lobbyPanel: 'players', preferredBotDifficulty: 'smart', ...overrides,
});
const declarations = (path, selector, media) => {
  const result = {};
  postcss.parse(read(path)).walkRules(rule => {
    if (rule.selector === selector && (media ? rule.parent.params === media : rule.parent.type === 'root')) {
      rule.walkDecls(decl => { result[decl.prop] = decl.value; });
    }
  });
  return result;
};

test('shared competition ranking is stable and identical in all three score views', () => {
  for (const [scores, expected, order] of [
    [[30, 10, 30], [1, 1, 3], ['p0', 'p2', 'p1']],
    [[10, 20, 30, 20], [1, 2, 2, 4], ['p2', 'p1', 'p3', 'p0']],
    [[-10, -10, -10], [1, 1, 1], ['p0', 'p1', 'p2']],
  ]) {
    const state = gameView(scores, { phase: 'finished' });
    const ranked = rankPlayers(state.players);
    assert.deepEqual(ranked.map(row => row.rank), expected);
    assert.deepEqual(ranked.map(row => row.player.id), order);
    assert.deepEqual(ranked.map(row => row.tiedFirst), expected.map(rank => rank === 1 && expected[1] === 1));
    assert.deepEqual(state.players.map(p => p.score), scores);
    const model = roomModel(state);
    const scoreboard = render(Scores, model);
    const final = render(Settlement, model);
    const legacy = settlementHTML(state, { me: model.me, isHost: true });
    assert.deepEqual([...scoreboard.matchAll(/data-player-row="([^"]+)"[^>]*><span class="rank" data-rank="\d+">(\d+)/g)]
      .map(match => match.slice(1)), order.map((id, index) => [id, String(expected[index])]));
    for (const html of [final, legacy]) {
      assert.deepEqual([...html.matchAll(/data-player="([^"]+)"[^>]*><td class="final-rank[^"]*">(\d+)<\/td>/g)]
        .map(match => [match[1], Number(match[2])]), order.map((id, index) => [id, expected[index]]));
    }
    assert.equal((scoreboard.match(/data-rank="1">1<\/span>/g) || []).length, expected.filter(rank => rank === 1).length);
  }
  assert.deepEqual(rankPlayers([]), []);
});

test('round estimates agree with the engine and describe short, underfilled and invalid rooms', () => {
  for (const [deckMode, short, counts, rounds] of [
    ['standard', false, [3, 4, 5, 6], [20, 15, 12, 10]],
    ['mono', false, [3, 4], [12, 12]],
    ['standard', true, [3, 6], [5, 5]],
    ['mono', true, [3, 4], [5, 5]],
  ]) {
    const options = { ...DEFAULT_OPTIONS, deckMode, short };
    counts.forEach((count, index) => {
      const g = createGame();
      players(Array(count).fill(0)).forEach(p => addPlayer(g, p.id, p.name));
      act(g, 'p0', { type: 'start', options });
      const info = estimatedRoundsInfo(options, count);
      assert.equal(info.invalid, false);
      assert.equal(info.rounds, rounds[index]);
      assert.equal(info.rounds, g.maxRounds);
      assert.match(info.label, new RegExp(`^当前 ${count} 人 · .+共 ${g.maxRounds} 轮$`));
    });
  }
  for (const short of [true, false]) for (const count of [5, 6]) {
    assert.deepEqual(estimatedRoundsInfo({ deckMode: 'mono', short }, count),
      { rounds: null, invalid: true, label: `当前 ${count} 人 · 单色限 3–4 人` });
  }
  for (const [options, rounds, message] of [
    [DEFAULT_OPTIONS, 20, '3 人完整局 20 轮'],
    [{ deckMode: 'mono' }, 12, '单色完整局 12 轮'],
    [{ deckMode: 'mono', short: true }, 5, '快速局 5 轮'],
  ]) {
    assert.deepEqual(estimatedRoundsInfo(options, 2),
      { rounds, invalid: false, label: `当前 2 人 · ${message}（满 3 人开局）` });
  }
});

test('both rule views render concise hints and explain every read-only state', () => {
  for (const [isHost, connection, lifecycle, reason] of [
    [false, {}, {}, '仅房主可调整玩法'],
    [true, { networkReady: false }, {}, '连接恢复中，暂不可修改'],
    [true, {}, { reconnecting: true }, '连接恢复中，暂不可修改'],
    [true, {}, { paused: true }, '牌局已暂停，暂不可修改'],
    [true, {}, { continuationVote: {} }, '续赛投票中，暂不可修改'],
    [true, {}, { paused: true, continuationVote: {} }, '续赛投票中，暂不可修改'],
    [true, { practice: true, networkReady: false }, {}, ''],
    [true, { networkReady: true }, {}, ''],
  ]) {
    const state = gameView([0, 0, 0], { lifecycle });
    for (const html of [render(RuleSetup, roomModel(state, { isHost, ...connection })), ruleSetupHTML(state, isHost, connection)]) {
      if (reason) {
        assert(html.includes(`<p class="rules-lock-note" role="note">${reason}</p>`));
        assert.match(html, /rule-chip is-selected is-readonly/);
      } else {
        assert.doesNotMatch(html, /rules-lock-note|is-readonly/);
      }
      const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)];
      assert.equal(radios.length, 11);
      const advanced = html.match(/<details class="advanced-variants"><summary>进阶变体[\s\S]*?<\/details>/)?.[0];
      assert.equal((advanced?.match(/<input type="radio"/g) || []).length, 9);
      assert.doesNotMatch(advanced, /name="short"|<details[^>]*open/);
      assert.match(html.slice(0, html.indexOf(advanced)), /name="short"/);
      assert(radios.every(([radio]) => /\bdisabled\b/.test(radio) === Boolean(reason)));
      for (const { hint } of Object.values(RULE_LABELS)) {
        assert(hint.length <= 25);
        assert(html.includes(`<p class="rule-hint">${hint}</p>`));
      }
    }
  }
});

test('salon panels expose seat fill, synchronized rule chips and the wide two-column layout', () => {
  const state = gameView([0, 0]);
  const host = roomModel(state);
  const lobby = render(LobbyScreen, host);
  assert.match(lobby, /围桌席位<\/h2><span class="salon-card-meta">2 \/ 6 席/);
  assert.equal((lobby.match(/data-quick-add-bot=""/g) || []).length, 4);
  assert.match(lobby, /点击添加陪练/);
  const guest = render(LobbyScreen, { ...host, isHost: false });
  assert.doesNotMatch(guest, /data-quick-add-bot|id="addbot"/);
  assert.match(guest, /等待入座/);
  assert.match(guest, /rule-chip is-selected is-readonly/);
  const underfilled = render(LobbyStart, host);
  assert.match(underfilled, /还差 1 人.*data-quick-fill-bot=""[^>]*>一键补齐电脑/);
  assert.match(underfilled, /id="start"[^>]*disabled/);
  assert.doesNotMatch(underfilled, /data-quick-invite/);
  assert.match(lobby, /id="room-players-panel"[^>]*aria-labelledby="room-players-tab">/);
  assert.match(lobby, /id="room-rules-panel"[^>]*hidden=""/);
  assert.match(render(LobbyScreen, { ...host, lobbyPanel:'rules' }), /id="room-players-panel"[^>]*hidden=""/);
  assert.match(render(LobbyScreen, { ...host, lobbyPanel:'rules' }), /id="room-rules-panel"[^>]*aria-labelledby="room-rules-tab">/);
  assert.doesNotMatch(render(LobbyStart, { ...host, isHost: false }), /data-quick-fill-bot/);
  assert.doesNotMatch(render(LobbyStart, roomModel(gameView([0, 0, 0]))), /data-quick-fill-bot/);

  const invalid = gameView([0, 0, 0, 0, 0], { options: { ...DEFAULT_OPTIONS, deckMode: 'mono', predictionMode: 'hidden' } });
  for (const html of [render(RuleSetup, roomModel(invalid)), ruleSetupHTML(invalid, true)]) {
    assert.match(html, /class="salon-round-estimate" data-invalid="true" role="status">当前 5 人 · 单色限 3–4 人/);
    assert.match(html, /class="rule-chip is-selected is-unavailable"><input type="radio"(?=[^>]*name="deckMode")(?=[^>]*value="mono")(?=[^>]*disabled)/);
    assert.match(html, /class="rule-chip-reason">限 3–4 人<\/small>/);
    assert.match(html, /class="rule-chip-reason">需公开预估<\/small>/);
    assert.equal((html.match(/<\/div><p class="rule-hint">/g) || []).length, 5);
  }
  const screen = 'body[data-game-theme="wizard"][data-screen="lobby"]';
  const media = '(min-width: 1025px)';
  const lobbyCSS = selector => declarations('src/styles/entry-lobby.css', `${screen} ${selector}`, media);
  assert.equal(lobbyCSS('.lobby-content')['grid-template-columns'], 'minmax(340px, 440px) minmax(420px, 560px)');
  assert.equal(lobbyCSS('.lobby-panel[hidden]').display, 'flex');
  assert.equal(lobbyCSS('.room-tabs').display, 'none');
  const radio = declarations('src/styles/entry-lobby.css', `${screen} .rules-setup .rule-choices input[type="radio"]`);
  assert.deepEqual([radio.position, radio.opacity, radio.width, radio.height], ['absolute', '0', '1px', '1px']);
});

test('lobby seats add one bot and one-click fill sends one request with the selected difficulty', () => {
  const state = gameView([0]);
  const calls = [];
  const ui = mountUI();
  const ctx = {
    state, isHost: true, practice: false, networkReady: true, lobbyPanel: 'players',
    preferredBotDifficulty: 'simple', matchMedia: () => ({ matches: true }),
    $: ui.find,
    roomControl(type, data) { calls.push([type, data.difficulty, data.fill]); return true; },
    render: () => ui.renderUI({ ...homeModel, ...ctx, me:'p0', actions:{addBot: ctx.addBotToLobby} }),
  };
  runInNewContext(between('function addBotToLobby(', 'function toggleSettlementPeek('), ctx);
  ctx.render();
  assert.equal(ui.find('#room-players-tab').getAttribute('aria-selected'), 'true');
  ui.dispatch('click', ui.find('[data-quick-add-bot=""]'));
  assert.deepEqual(calls, [['addbot', 'simple', false]]);
  ui.dispatch('click', ui.find('[data-quick-fill-bot=""]'));
  assert.deepEqual(calls.at(-1), ['addbot', 'simple', true]);

  ctx.lobbyPanel = 'rules';
  ctx.render();
  ui.dispatch('click', ui.find('[data-quick-fill-bot=""]'));
  assert.equal(ctx.lobbyPanel, 'players');
  assert.equal(ui.document.activeElement, ui.find('#room-players-tab'));
  assert.deepEqual(calls, [['addbot', 'simple', false], ['addbot', 'simple', true], ['addbot', 'simple', true]]);
  for (const gate of ['paused', 'reconnecting', 'continuationVote']) {
    state.lifecycle = { [gate]: true };
    ctx.addBotToLobby(true);
  }
  assert.equal(calls.length, 3);
  delete state.lifecycle;
  ctx.practice = true;
  ctx.game = createGame();
  addPlayer(ctx.game, 'p0', '星河');
  ctx.addPlayer = addPlayer;
  let bot = 0;
  ctx.uuidV4 = () => 'bot-' + ++bot;
  ctx.broadcast = () => calls.push('broadcast');
  ctx.addBotToLobby(true);
  ctx.addBotToLobby(true);
  assert.equal(ctx.game.players.length, 3);
  assert.deepEqual(ctx.game.players.slice(1).map(player => player.botDifficulty), ['simple', 'simple']);
  assert.equal(calls.at(-1), 'broadcast');
});

test('home returns are explicit and only the overseas join dialog offers an inline nickname', () => {
  const model = { nickname: '', joinDraft: 'C-ABCD2345', joinNeedsNickname: false, domestic: false };
  const blank = render(JoinRoomModal, model);
  assert.match(blank, /id="join-nickname"[^>]*required/);
  assert.match(blank, /id="room-input"[^>]*value="C-ABCD2345"/);
  assert.doesNotMatch(render(JoinRoomModal, { ...model, nickname: '星河' }), /id="join-nickname"/);
  assert.match(render(JoinRoomModal, { ...model, nickname: '星河', joinNeedsNickname: true }), /id="join-nickname"/);
  assert.doesNotMatch(render(JoinRoomModal, { ...model, domestic: true, joinNeedsNickname: true }), /id="join-nickname"/);
  const home = render(HomeScreen, { ...model, returnRooms: [{ room: 'C-ABCD2345', role: 'spectator' }], practiceSaved: true });
  assert.match(home, /继续上次牌局.*id="resume-room" data-return-room="0".*C-ABCD2345.*观战.*继续 →.*id="resume-practice".*恢复 →/);
});

test('join stays locked between ready and the first state, then enters with the inline nickname', () => {
  const requests = [];
  const ctx = {
    busy: false, domestic: false, joinOpen: true, joinNeedsNickname: true, joinDraft: '', nickname: '', automaticName: true,
    state: undefined, game: undefined, me: '', room: '', roomEpoch: 0, transport: null,
    isHost: false, practice: false, spectating: false, networkReady: false, token: 'fixture-token',
    seenEventSeq: null, selectedCard: null, pendingPlay: null, pendingSettlement: null, serverClockOffset: 0,
    normalizeJoinCode, parseRoomCode, backendId: () => 'cloudflare',
    persistName() {}, updateUIDraft: patch => Object.assign(ctx, patch),
    saveName() { return ctx.nickname === '星河'; },
    resetRoomEffects() {}, stopRoomTransport() {}, notify() {}, updateEventEffects() {}, schedulePersistRoom() {},
    render() { if (ctx.state) ctx.joinOpen = ctx.joinNeedsNickname = false; },
    createRoomTransport(request) { requests.push(request); return { ready() {} }; },
  };
  runInNewContext(between('function changeNickname(', 'function setRulesOpen(') +
    between('function launch(host,', 'function returnFromChatToTable()'), ctx);
  ctx.submitJoin(' c-abcd 2345 ', '星河');
  assert.equal(ctx.busy, true);
  assert.equal(requests.length, 1);
  const [request] = requests;
  request.onStatus('connected');
  assert.equal(ctx.joinOpen, true);
  assert.equal(ctx.busy, true);
  ctx.submitJoin(' C-ABCD2345 ', '其他');
  assert.equal(requests.length, 1);
  assert.deepEqual([request.host, request.room, request.name], [false, 'ABCD2345', '星河']);
  assert.equal(ctx.nickname, '星河');
  assert.equal(ctx.automaticName, false);
  const state = gameView([0, 0, 0]);
  request.onData({ type: 'state', me: 'p1', state });
  assert.equal(ctx.state, state);
  assert.equal(ctx.joinOpen, false);
  assert.equal(ctx.joinNeedsNickname, false);
  assert.equal(ctx.busy, false);
});

test('avatar click opens the ranking and switching to history scrolls to the selected player', () => {
  const playerId = 'id:with["punctuation"]';
  const state = gameView([25, 15, 10], { phase:'play', trick:[], legal:[] });
  state.players[1].id = playerId;
  const ui = mountUI();
  const ctx = {
    $: ui.find,
    floatingLayers: { closeOthers() {} },
    scoresOpen: false, menuOpen: false, scoreSource: null, lastTrickOpen: false,
    updateUIDraft(patch) { ui.renderUI({ ...model, ...patch }); },
  };
  runInNewContext(between('function toggleTableMenu()', 'function saveName('), ctx);
  const model = {
    ...homeModel, ...roomModel(state, { scoresOpen:false }),
    practice:true, actions:{showPlayerDetails:ctx.showPlayerDetails},
  };
  ui.renderUI(model);
  const avatar = ui.find('.seat-details');
  assert.equal(avatar.dataset.playerDetails, playerId);
  ui.dispatch('click', avatar);
  assert.equal(ui.document.activeElement, ui.find('.close-scores'));
  assert.equal(avatar.getAttribute('aria-expanded'), 'true');
  assert.equal(ui.find('#tab-ranking').getAttribute('aria-selected'), 'true');
  assert.equal(ui.find('.score-row-focus').dataset.playerRow, playerId);
  assert.equal(ui.find('.history-scroll'), undefined);

  const panel = ui.find('#table-score-panel');
  const targetTh = { dataset:{playerCol:playerId}, offsetLeft:410 };
  const scroller = {
    scrollLeft:0, scrollWidth:1000, clientWidth:300,
    querySelectorAll: () => [targetTh],
    querySelector: () => ({ offsetWidth:84 }),
  };
  const querySelector = panel.querySelector.bind(panel);
  panel.querySelector = selector => selector === '.score-ledger .history-scroll' ? scroller : querySelector(selector);
  panel.scrollTop = 470;
  const rankingTab = ui.find('#tab-ranking'), historyTab = ui.find('#tab-history');
  rankingTab.focus();
  assert.equal(ui.dispatch('keydown', rankingTab, { key:'ArrowRight' }).defaultPrevented, true);
  ui.renderUI({ ...model, scoresOpen:true, scoreSource:playerId });
  assert.equal(ui.document.activeElement, historyTab);
  assert.equal(historyTab.getAttribute('aria-selected'), 'true');
  assert.equal(ui.find('#panel-ranking').getAttribute('hidden'), '');
  for (const tag of ['th', 'td']) {
    const column = ui.find('.history-scroll').find(tag === 'th' ? 'thead' : 'tbody').find('.ledger-focus');
    assert.equal(column.localName, tag);
    assert.equal(column.dataset.playerCol, playerId);
  }
  assert.equal(scroller.scrollLeft, 318);
  assert.equal(panel.scrollTop, 0);
  panel.scrollTop = 340;
  assert.equal(scrollScorePanelToPlayer(panel, 'missing'), false);
  assert.equal(panel.scrollTop, 340);
  targetTh.offsetLeft = 900;
  assert.equal(scrollScorePanelToPlayer(panel, playerId), true);
  assert.equal(scroller.scrollLeft, 700);
  assert.equal(panel.scrollTop, 0);
  targetTh.offsetLeft = 84;
  scrollScorePanelToPlayer(panel, playerId);
  assert.equal(scroller.scrollLeft, 0);
});

test('authority updates preserve scroll and focus for the active score tab', () => {
  const { renderUI, find, document, dispatch } = mountUI();
  const state = gameView([0, 0, 0], {phase:'play', trick:[], legal:[]});
  const model = {...homeModel, ...roomModel(state), practice:true, spectating:true};
  renderUI(model);
  const panel = find('#table-score-panel'), rankingTab = find('#tab-ranking'), historyTab = find('#tab-history');
  for (const [tab, controlSelectors] of [
    [rankingTab, ['.close-scores', '#tab-ranking', '.journal-details', '#table-scores']],
    [historyTab, ['.close-scores', '#tab-history', '.history-scroll', '#table-scores']],
  ]) {
    dispatch('click', tab);
    renderUI(model);
    const ledger = find('.history-scroll');
    assert.equal(Boolean(ledger), tab === historyTab);
    for (const selector of controlSelectors) {
      const control = find(selector);
      const focus = selector === '.journal-details' ? control.find('summary') : control;
      focus.focus();
      panel.scrollTop = 175;
      if (ledger) Object.assign(ledger, {scrollLeft:320, scrollTop:85});
      renderUI({...model, state:{...state, log:['牌桌已更新']}});
      assert.equal(find('#table-score-panel'), panel);
      assert.equal(find('.history-scroll'), ledger);
      assert.equal(panel.scrollTop, 175);
      if (ledger) assert.deepEqual([ledger.scrollLeft, ledger.scrollTop], [320, 85]);
      assert.equal(tab.getAttribute('aria-selected'), 'true');
      assert.equal(document.activeElement, focus);
    }
  }
});

test('finished results toggle between a scrollable strip card and an accessible board peek', () => {
  const state = gameView([30, 30, 20, 10, 0, -10], { phase: 'finished' });
  const model = roomModel(state);
  const ctx = {
    settlementBoardPeek: false, layoutSchedule: { request() {} },
    tableMotion: new TableMotion(), htmlFrame: { request() {} }, tableScene: undefined,
    updateUIDraft(patch) { Object.assign(model, patch); },
  };
  runInNewContext(between('function toggleSettlementPeek()', 'function toggleGraphics()'), ctx);
  assert.match(render(Settlement, model), /aria-pressed="false">查看终局牌面/);
  ctx.toggleSettlementPeek();
  const peek = render(Settlement, model);
  assert.match(peek, /data-board-peek="true"/);
  assert.match(peek, /class="final-results" hidden=""/);
  assert.match(peek, /aria-pressed="true">展开终局榜单/);
  ctx.toggleSettlementPeek();
  const expanded = render(Settlement, model);
  assert.doesNotMatch(expanded, /data-board-peek|class="final-results" hidden/);
  assert.match(expanded, /class="settlement-footer"/);
  assert.equal((expanded.match(/final-row-first/g) || []).length, 2);
  const finished = 'body[data-game-theme="wizard"][data-screen="game"][data-phase="finished"]';
  const strip = declarations('src/styles/hand-actions.css',
    `${finished}[data-table-layout="strip"] .action-panel.settlement-panel:not([data-board-peek="true"])`);
  assert.equal(strip['max-height'], 'calc(100dvh - 68px - env(safe-area-inset-top) - env(safe-area-inset-bottom))');
  const results = declarations('src/styles/hand-actions.css', `${finished} .settlement-panel .final-results`);
  assert.deepEqual([results['max-height'], results['min-height'], results.overflow], ['none', '0', 'auto']);
});

test('finished peek restores already collected cards and labels in both renderers without resetting collection', () => {
  let now = 10000;
  const tableMotion = new TableMotion(() => now);
  const state = gameView([30, 10, 0], {
    phase: 'finished', completedTricks: 5, trick: [
      { player: 0, card: { id: 'winner', kind: 'wizard' } },
      { player: 1, card: { id: 'other', kind: 'number', suit: 'red', rank: 1 } },
    ],
    trump: null, lifecycle: { collectionAt: now + CARD_COLLECT_MS },
  });
  tableMotion.sync(state, { serverNow: now, leader: 'winner', reducedMotion: false });
  const collectAt = tableMotion.collectAt;
  now += CARD_COLLECT_MS + 100;
  const collected = tableMotion.snapshot(now);
  assert.equal(collected.poses.get('winner').collect, 1);
  assert.equal(collected.poses.get('winner').opacity, 0);
  assert.equal(collected.labelOpacity, 0);

  const card = { style: {} }, label = { style: {} };
  let htmlDraws = 0, sceneDraws = 0;
  const ctx = {
    state, tableMotion, settlementBoardPeek: false, updateUIDraft() {},
    layoutSchedule: { request() {} }, htmlFrame: { request() { htmlDraws++; } },
    tableScene: { requestDraw() { sceneDraws++; } },
    htmlCards: [{ id: 'winner', card, label, node: { style: { getPropertyValue: () => '', setProperty() {} } } }],
    htmlLinks: null, document: { hidden: false, body: { classList: { contains: () => false } } },
  };
  runInNewContext(between('function toggleSettlementPeek()', 'function toggleGraphics()') +
    between('function drawHTMLCards(', 'function updateLayoutMetrics('), ctx);
  ctx.drawHTMLCards(collected);
  assert.equal(card.style.opacity, '0');
  ctx.toggleSettlementPeek();
  const peek = tableMotion.snapshot(now);
  assert.notEqual(peek, collected);
  assert.deepEqual(peek.poses.get('winner'), { enter: 1, collect: 0, lift: 0, opacity: 1, scale: LEADING_CARD_SCALE });
  assert.deepEqual(peek.poses.get('other'), { enter: 1, collect: 0, lift: 0, opacity: 1, scale: 1 });
  assert.equal(peek.labelOpacity, 1);
  assert.equal(peek.specialPoses.get('winner').active, false);
  assert.equal(peek.nextDelay, null);
  assert.equal(peek.animating, false);
  ctx.drawHTMLCards(peek);
  assert.equal(card.style.opacity, '1');
  assert.equal(label.style.opacity, '1');
  assert.equal(label.style.visibility, '');

  const sceneSource = read('src/table-scene.js');
  const drawCards = sceneSource.slice(sceneSource.indexOf('  drawCards('), sceneSource.indexOf('  setLow('));
  const scene = runInNewContext(`({${drawCards}})`, { motionMedia: { matches: false }, trumpStyle: () => null });
  const group = new Group();
  const mesh = () => ({ material: {} });
  group.userData = {
    from: new Vector3(1, 0, 1), target: new Vector3(4, 0, 4), collectTo: new Vector3(8, 0, 8),
    baseScale: new Vector3(1, 1, 1), rotation: 0, liftPerPixel: 1,
    face: mesh(), edge: mesh(), rim: mesh(), rimBack: mesh(),
  };
  Object.assign(scene, { mode: 'game', motion: tableMotion, state, cards: new Map([['winner', group]]) });
  scene.drawCards(collected);
  assert.equal(group.visible, false);
  scene.drawCards(peek);
  assert.equal(group.visible, true);
  assert.equal(group.userData.face.material.opacity, 1);
  assert.deepEqual(group.position.toArray(), group.userData.target.toArray());
  ctx.toggleSettlementPeek();
  assert.deepEqual(tableMotion.snapshot(now).poses.get('winner'), collected.poses.get('winner'));
  assert.equal(tableMotion.collectAt, collectAt);
  assert.deepEqual([htmlDraws, sceneDraws], [2, 2]);
  ctx.toggleSettlementPeek();
  tableMotion.sync({ ...state, phase: 'roundEnd' }, { serverNow: now });
  assert.equal(tableMotion.snapshot(now).finalTrickPeek, false);
  assert.equal(tableMotion.snapshot(now).poses.get('winner').opacity, 0);
});

function chatDOM(t) {
  const nodes = new Map();
  const makeNode = () => ({
    children: [], dataset: {}, attributes: {}, hidden: false,
    style: { setProperty() {} }, classList: { add() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    append(...children) { this.children.push(...children); for (const node of children) node.parentElement = this; },
    prepend(node) { node.isConnected = true; node.parentElement = this; this.children.unshift(node); },
    replaceChildren() { this.children = []; },
    querySelector(selector) {
      if (this.className === 'chat-dock') return this.children.find(node => '#' + node.id === selector);
      if (!nodes.has(selector)) nodes.set(selector, makeNode());
      return nodes.get(selector);
    },
    focus() {},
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

test('narrow game chat uses viewport bounds at every orientation, with a separate strip clearance', () => {
  const narrow = declarations('src/styles/overlays.css', 'body[data-screen="game"] #room-chat', '(max-width:850px)');
  const strip = declarations('src/styles/overlays.css', 'body[data-screen="game"][data-table-layout="strip"] #room-chat');
  for (const [width, height, mode] of [[800, 600, 'ring'], [390, 844, 'ring'], [844, 390, 'strip']]) {
    assert.equal(tableLayoutMode(width, height), mode);
    const style = mode === 'strip' ? { ...narrow, ...strip } : narrow;
    assert.deepEqual([style.position, style.left, style.right, style.bottom],
      ['fixed', 'max(10px, env(safe-area-inset-left))', 'auto', 'auto']);
    assert.equal(style.top, mode === 'strip'
      ? 'max(54px, calc(env(safe-area-inset-top) + 48px))'
      : 'max(56px, calc(env(safe-area-inset-top) + 52px))');
  }
  assert.equal(narrow.width, 'min(380px, calc(100vw - 20px - env(safe-area-inset-left) - env(safe-area-inset-right)))');
  assert.equal(narrow.height, 'min(290px, calc(45dvh - 12px))');
  assert.equal(narrow['max-height'], 'max(180px, calc(100dvh - var(--ui-overlay-bottom, 220px) - 68px))');
  assert.match(narrow['max-block-size'], /100dvh - var\(--ui-overlay-bottom, 220px\) - max\(56px/);
  assert.equal(strip.width, 'min(260px, 42vw)');
  assert.equal(strip.height, 'min(220px, calc(100dvh - 120px))');
  assert.match(strip['max-block-size'], /--chat-strip-clearance/);
  const compact = declarations('src/styles/overlays.css', '#room-social[data-chat-viewport="compact"] #room-chat.social-panel');
  assert.equal(compact.position, 'fixed');
  assert.match(compact.bottom, /--chat-keyboard-offset/);
});

test('chat return focuses an enabled bid choice or the workbench when no bid is available', () => {
  const document = { activeElement: null };
  const focusable = properties => ({
    ...properties,
    focus(options) {
      assert.equal(options.preventScroll, true);
      if (!this.hidden && !this.disabled) document.activeElement = this;
    },
  });
  const firstPage = focusable({ hidden: true }), visible = focusable({}), workbench = focusable({});
  const locked = focusable({ disabled: true });
  const buttons = [firstPage, locked, visible];
  const ctx = {
    state: { phase: 'bid' },
    $(selector) {
      if (selector === '.action-panel') return workbench;
      assert.match(selector, /^\.bid-options \.bid:not\(:disabled\)/);
      return buttons.find(button => !button.disabled && (!selector.endsWith(':not([hidden])') || !button.hidden));
    },
  };
  runInNewContext(between('function returnFromChatToTable()', 'const social ='), ctx);
  ctx.returnFromChatToTable();
  assert.equal(document.activeElement, visible);
  visible.hidden = true;
  ctx.returnFromChatToTable();
  assert.equal(document.activeElement, workbench);
  assert.match(read('src/ui/table.tsx'), /className=\{.action-panel bid-phase-[^\n]+tabIndex=\{-1\}/);
});

test('global chat alerts on each actionable phase and closes before returning focus, even with a keyboard', async t => {
  const dom = chatDOM(t);
  const state = gameView([0, 0, 0], { turn: 0, canBid: true, bids: [0], legal: ['card'] });
  const calls = [];
  const ctx = {
    state,
    $: selector => ({
      '.hand .card.selected': { focus: () => calls.push('play') },
      '.bid-options .bid:not(:disabled):not([hidden])': { focus: () => calls.push('bid') },
      '.trump-options button:not(:disabled)': { focus: () => calls.push('trump') },
    })[selector],
  };
  runInNewContext(between('function returnFromChatToTable()', 'const social ='), ctx);
  const social = new RoomSocial(() => {}, () => {}, () => {}, () => {
    assert.equal(social.chat.hidden, true);
    assert.equal(dom.body.dataset.chatOpen, 'false');
    ctx.returnFromChatToTable();
  });
  assert.match(social.root.innerHTML, /social-heading[^]*id="chat-turn-alert"[^]*class="chat-context"/);
  assert.equal(social.root.dataset.chatViewport, 'compact');
  const controls = dom.makeNode();
  for (const [phase, action] of [['play', '出牌'], ['bid', '预测'], ['trump', '选主']]) {
    state.phase = phase;
    social.update(state, 'p0', controls);
    social.openChat();
    assert.equal(dom.body.dataset.chatOpen, 'true');
    assert.equal(social.chat.dataset.turnUrgent, 'true');
    assert.equal(social.turnAlert.hidden, false);
    assert.match(social.turnAlert.attributes['aria-label'], new RegExp(action));
    social.turnAlert.onclick();
  }
  assert.deepEqual(calls, ['play', 'bid', 'trump']);
  for (const [view, me, options] of [
    [state, 'p1', {}], [state, 'p0', { spectating: true }], [state, 'p0', { connected: false }],
    [{ ...state, lifecycle: { paused: true } }, 'p0', {}],
    [{ ...state, phase: 'finished' }, 'p0', {}], [null, 'p0', {}],
  ]) {
    social.update(view, me, controls, options);
    assert.equal(social.turnAlert.hidden, true);
    assert.equal(social.chat.dataset.turnUrgent, 'false');
  }
  const hand = 'body[data-screen="game"][data-chat-open="true"] .hand-section';
  assert.equal(declarations('src/styles/hand-actions.css', hand, '(max-width:850px)').visibility, 'visible');
  postcss.parse(read('src/styles/hand-actions.css')).walkRules(/data-chat-open/, rule => {
    rule.walkDecls('--hand-height', () => assert.fail('Opening chat must preserve the hand reserve'));
    if (rule.selector.includes('.hand-section')) {
      assert.deepEqual(rule.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]),
        [['visibility', 'visible']]);
    }
  });
  assert.equal(declarations('src/styles/overlays.css', '#room-chat .chat-turn-alert:not([hidden])').position, 'sticky');
  assert.equal(declarations('src/styles/overlays.css', '.social-panel')['backdrop-filter'], undefined);

  const origin = 'https://wizard.example';
  await loadRuntimeConfig({
    location: { origin, href: origin + '/' },
    fetcher: async () => ({ ok: true, json: async () => ({
      siteEdition: 'cn', backendId: 'aliyun', backends: [{ id: 'aliyun', origin, enabled: true }],
    }) }),
  });
  const domestic = new RoomSocial(() => assert.fail('domestic chat sent a message'));
  domestic.update(state, 'p0', controls);
  assert.equal(domestic.disabled, true);
  assert.equal(domestic.root.hidden, true);
  assert.equal(domestic.turnAlert, undefined);
  assert.equal(domestic.chatButton, undefined);
});

test('smoke controls click tabs only in the tab layout and interact with visible rule labels', async () => {
  const calls = [];
  let tabVisible = false, checked = false;
  const page = {
    locator(selector) {
      return {
        selector, isVisible: async () => tabVisible, isChecked: async () => checked,
        waitFor: async ({ state }) => calls.push(['wait', selector, state]),
        click: async () => calls.push(['click', selector]),
        filter({ has }) {
          assert.equal(selector, '#rules-form label');
          return { click: async () => { calls.push(['choose', has.selector]); checked = true; } };
        },
      };
    },
  };
  await showLobbyPanel(page, 'rules');
  assert.deepEqual(calls.splice(0), [
    ['wait', '.room-tabs', 'attached'], ['wait', '#room-players-panel', 'visible'], ['wait', '#room-rules-panel', 'visible'],
  ]);
  tabVisible = true;
  await showLobbyPanel(page, 'players');
  assert.deepEqual(calls.splice(0), [
    ['wait', '.room-tabs', 'attached'], ['click', '[data-lobby-panel="players"]'], ['wait', '#room-players-panel', 'visible'],
  ]);
  await chooseLobbyRule(page, 'short', true);
  await chooseLobbyRule(page, 'short', true);
  assert.deepEqual(calls, [
    ['choose', 'input[name="short"][value="true"]'], ['wait', '#rules-form input[name="short"][value="true"]:checked', 'attached'],
  ]);
});
