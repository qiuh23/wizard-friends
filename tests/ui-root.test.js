import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { transformSync } from 'esbuild';
import { mountUI, homeModel } from './ui-dom.js';
import { sortCards } from '../src/hand-model.js';
import { DEFAULT_OPTIONS, normalizeOptions, RULE_CHOICES } from '../src/rules-options.js';

test('draft patches preserve the snapshot and skip subscribers when values are identical', () => {
  const source = readFileSync(new URL('../src/ui/store.ts', import.meta.url), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const module = { exports: {} };
  let subscribe, notifications = 0;
  runInNewContext(code, { module, require: () => ({
    useSyncExternalStore(register, snapshot) { subscribe = register; return snapshot(); },
  }) });
  const { publish, patchDraft, useUIModel } = module.exports;
  const model = { ...homeModel, status: '', hoveredCard: null };
  publish(model);
  assert.equal(useUIModel(), model);
  const unsubscribe = subscribe(() => notifications++);
  patchDraft({ status: '', hoveredCard: null });
  assert.equal(useUIModel(), model);
  assert.equal(notifications, 0);
  patchDraft({ status: '已连接', hoveredCard: null });
  assert.equal(useUIModel().status, '已连接');
  assert.equal(notifications, 1);
  unsubscribe();
});

test('the score panel is retained and only computes history when the details tab is active', () => {
  const { renderUI, find, dispatch } = mountUI();
  const state = {
    phase: 'play', round: 1, completedTricks: 0, options: DEFAULT_OPTIONS, trick: [], legal: [], log: [],
    players: [{ id: 'p0', name: '星河', online: true, bid: 0, won: 0, score: 0 }],
    history: [],
  };
  const model = { ...homeModel, state, spectating: true, scoresOpen: false };
  renderUI(model);
  const panel = find('#table-score-panel');
  assert.equal(panel.getAttribute('hidden'), '');
  assert.equal(find('.history-scroll'), undefined);
  let reads = 0;
  const history = [];
  history.map = function(...args) { reads++; return Array.prototype.map.apply(this, args); };
  const next = { ...state, history };
  renderUI({ ...model, state: next, hoveredCard: 'other' });
  assert.equal(reads, 0);
  assert.equal(find('#table-score-panel'), panel);
  assert.equal(find('.history-scroll'), undefined);
  const open = { ...model, state: next, scoresOpen: true, scoreTab: 'ranking',
    actions: {selectScoreTab: tab => { open.scoreTab = tab; }} };
  renderUI(open);
  assert.equal(reads, 0);
  assert.equal(find('#tab-ranking').getAttribute('aria-selected'), 'true');
  assert.equal(find('#panel-ranking').getAttribute('hidden'), null);
  assert.equal(find('#panel-history').getAttribute('hidden'), '');
  assert.equal(find('.history-scroll'), undefined);
  dispatch('click', find('#tab-history'));
  renderUI({...open});
  assert.ok(reads > 0);
  assert.equal(find('#tab-history').getAttribute('aria-selected'), 'true');
  assert.equal(find('#panel-history').getAttribute('hidden'), null);
  assert.ok(find('.history-scroll'));
  renderUI({ ...open, scoresOpen:false });
  const readsAfterClosing = reads;
  assert.equal(find('#table-score-panel'), panel);
  assert.equal(find('.history-scroll'), undefined);
  renderUI(open);
  assert.equal(find('#tab-history').getAttribute('aria-selected'), 'true');
  assert.ok(reads > readsAfterClosing);
});

test('quick play defaults off and preserves only an explicitly enabled preference', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const source = main.slice(main.indexOf('let quickPlay ='), main.indexOf('let pendingBid')) +
    main.slice(main.indexOf('function toggleQuickPlay('), main.indexOf('const observedLayoutNodes'));
  for (const stored of [null, 'false', 'true']) {
    const ui = mountUI(), preference = new Map([['wizard-quick-play', stored]]);
    const context = {
      localStore:{ getItem:key => preference.get(key), setItem:(key, value) => preference.set(key, value) },
      document:{body:{dataset:{}}}, updateUIDraft:patch => ui.updateUIDraft(patch, {sync:true}),
    };
    const quickPlay = runInNewContext(source + '\nquickPlay', context);
    assert.equal(quickPlay, stored === 'true');
    ui.renderUI({...homeModel, quickPlay, actions:{toggleQuickPlay:context.toggleQuickPlay}});
    const toggle = ui.find('#quick-play');
    assert.equal(toggle.getAttribute('aria-pressed'), String(quickPlay));
    ui.dispatch('click', toggle);
    assert.equal(preference.get('wizard-quick-play'), String(!quickPlay));
    assert.equal(context.document.body.dataset.quickPlay, String(!quickPlay));
    assert.equal(toggle.getAttribute('aria-pressed'), String(!quickPlay));
  }
});

test('opponent plays leave the local hand measurements alone and own plays capture their origin', () => {
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const hand = {}, table = { getBoundingClientRect: () => ({ width: 1000, height: 700 }) };
  const own = { id: 'own', kind: 'number', suit: 'red', rank: 1 };
  const state = { phase: 'play', round: 1, trick: [], players: [{ id: 'p0', hand: [own] }], legal: [] };
  const handPlayOrigins = new Map();
  const handMotion = {
    hand, nodes: [{ dataset: { card: own.id } }], fan: true, selected: null,
    attach() { calls.push('attach'); }, layout() { calls.push('layout'); },
  };
  const calls = [];
  const context = {
    state, me: 'p0', roomEpoch: 1, networkReady: true, practice: false, room: 'ABCD2345',
    renderedTableKey: null, renderedHandKey: null, renderedLegalKey: null, pendingSettlement: null,
    lastTrickRound: 1, joinOpen: false, joinNeedsNickname: false, settlementBoardPeek: false, hoveredCard: null,
    pendingBid: null, pendingTrump: null, pendingPlay: null, selectedCard: null, selectionAuto: false,
    isHost: false, spectating: false, selectionContext: 'same', returnRooms: [],
    handExpanded: false, handPeekOpen: false, handSort: 'suit', sortCards, handPlayOrigins, handMotion,
    document: { body: { dataset: {} }, documentElement: { clientWidth: 1000 } }, window: { innerHeight: 700 },
    innerWidth: 1000, innerHeight: 700, qualityHint: { refresh() {} },
    $: selector => ({ '.table': table, '.hand': hand })[selector],
    captureHand() { calls.push('capture'); return { cards: new Map([[own.id, { rect: { left: 400, width: 100, top: 550, height: 100 } }]]) }; },
    tableViewKey: value => JSON.stringify(value), tableLayoutMode: () => 'ring',
    pendingContext: () => 'same', showTurnArrival() {}, uiModel() {}, renderUI() {}, syncPresence() {}, syncPresentation() {},
  };
  runInNewContext(source.slice(source.indexOf('function render()'), source.indexOf('function sameRuleOptions(')), context);
  context.render();
  assert.deepEqual(calls.splice(0), ['capture', 'attach']);
  state.trick = [{ player: 1, card: { id: 'opponent-first' } }];
  context.render();
  assert.deepEqual(calls.splice(0), []);
  state.legal = [own.id];
  context.render();
  assert.deepEqual(calls.splice(0), ['layout']);
  state.trick.push({ player: 0, card: own });
  state.players[0].hand = [];
  context.render();
  assert.deepEqual(calls.splice(0), ['capture', 'attach']);
  assert.equal(handPlayOrigins.get(own.id).x, .45);
  assert.equal(handPlayOrigins.get(own.id).y, 600 / 700);
});

test('rapid host edits survive earlier state snapshots and start uses the latest draft', () => {
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const sent = [];
  const context = {
    state: { phase: 'lobby', options: DEFAULT_OPTIONS }, isHost: true, spectating:false,
    ruleDraft: null, pendingRuleSync: [], normalizeOptions, RULE_CHOICES,
    notify() {}, updateUIDraft() {}, send(action) { sent.push(action); return true; },
  };
  runInNewContext(source.slice(source.indexOf('function sameRuleOptions('), source.indexOf('function removePlayer(')), context);
  context.configureRules('short', true);
  context.configureRules('foresight', true);
  context.configureRules('foresight', false);

  const [first, second, latest] = sent;
  const receive = ({ options }) => {
    context.state = { phase: 'lobby', options };
    context.syncRuleDraft();
  };
  receive(first);
  receive(first); // An unrelated state can repeat the first edit's options.
  receive(second);
  assert.equal(context.ruleDraft, latest.options);
  context.startGame();
  assert.equal(sent.at(-1).type, 'start');
  assert.equal(sent.at(-1).options, latest.options);
  assert.equal(sent.at(-1).options.short, true);
  assert.equal(sent.at(-1).options.foresight, false);
  receive(latest);
  assert.equal(context.ruleDraft, null);
  assert.equal(context.pendingRuleSync.length, 0);
});

test('a host starts on the players tab and a new room resets the tab selection', () => {
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const init = source.slice(source.indexOf('let lobbyPanelRoom'), source.indexOf('const pendingRuleSync'));
  const reset = source.slice(source.indexOf("  if (state.phase === 'lobby' && lobbyPanelRoom"), source.indexOf('  renderUI(uiModel());\n  syncPresentation();'));
  const ui = mountUI();
  const model = { ...homeModel, isHost:true, me:'p0', state:{
    phase:'lobby', players:[{ id:'p0', name:'星河', online:true }], options:DEFAULT_OPTIONS,
  } };
  const context = {
    state:model.state, backendId:() => 'cloudflare', room:'ABCD2345', me:'p0',
    render: lobbyPanel => ui.renderUI({ ...model, lobbyPanel, actions:{selectLobbyPanel:context.selectPanel} }),
  };
  runInNewContext(init + '\nthis.renderLobby = () => {' + reset +
    'render(lobbyPanel); }; this.selectPanel = panel => { lobbyPanel = panel; renderLobby(); };', context);
  context.renderLobby();
  assert.equal(ui.find('#room-players-tab').getAttribute('aria-selected'), 'true');
  assert.equal(ui.find('#room-rules-panel').getAttribute('hidden'), '');
  ui.dispatch('click', ui.find('#room-rules-tab'));
  context.renderLobby();
  assert.equal(ui.find('#room-rules-tab').getAttribute('aria-selected'), 'true');
  assert.equal(ui.find('.advanced-variants').getAttribute('open'), null);
  context.room = 'BCDE3456';
  context.renderLobby();
  assert.equal(ui.find('#room-players-tab').getAttribute('aria-selected'), 'true');
  assert.equal(ui.find('#room-rules-panel').getAttribute('hidden'), '');
});

test('React preserves page identity within a screen and replaces it at screen transitions', () => {
  assert.doesNotMatch(readFileSync(new URL('../src/ui/root.tsx', import.meta.url), 'utf8'), /renderEpoch/);
  const { renderUI, find, document, dispatch } = mountUI();
  renderUI(homeModel);
  const home = find('.page'), nickname = find('#nickname'), homeHost = find('#scene-host');
  const canvas = homeHost.appendChild(document.createElement('canvas'));
  nickname.focus();
  renderUI({ ...homeModel, nickname: '青山', status: '已连接' });
  assert.equal(find('.page'), home);
  assert.equal(find('#scene-host'), homeHost);
  assert.equal(canvas.parentNode, homeHost);
  assert.equal(find('#nickname'), nickname);
  assert.equal(nickname.value, '青山');
  assert.equal(document.activeElement, nickname);

  const lobbyState = { phase: 'lobby', players: [{id:'p0', name:'青山', online:true}], options: DEFAULT_OPTIONS };
  const lobby = { ...homeModel, state: lobbyState, practice: true, isHost: true, me: 'p0', lobbyPanel:'rules' };
  renderUI(lobby);
  const lobbyPage = find('.page');
  assert.notEqual(lobbyPage, home);
  assert.equal(lobbyPage.getAttribute('data-screen-node'), 'lobby');
  const form = find('#rules-form');
  const short = form.children[0].children.find(field => field.getAttribute('data-rule') === 'short');
  const radio = short.children[1].children[1].find('input');
  radio.focus();
  renderUI({ ...lobby, state: { ...lobbyState, options: { ...DEFAULT_OPTIONS, short: true } } });
  assert.equal(find('.page'), lobbyPage);
  assert.equal(form.children[0].children.find(field => field.getAttribute('data-rule') === 'short'), short);
  assert.equal(short.children[1].children[1].find('input'), radio);
  assert.equal(radio.checked, true);
  assert.equal(document.activeElement, radio);

  const state = {
    ...lobbyState, phase: 'play', history: [], log: [], legal: [],
    players: [...lobbyState.players, {id:'p1', name:'星河', online:true}],
    trick: [{player:1, card:{id:'r7', kind:'number', suit:'red', rank:7}}],
  };
  const game = { ...lobby, state, scoresOpen: true, spectating: true, actions: {selectScoreTab: tab => { game.scoreTab = tab; }} };
  renderUI(game);
  dispatch('click', find('#tab-history'));
  renderUI({...game});
  const tablePage = find('.page'), tableHost = find('#scene-host'), ledger = find('.history-scroll');
  const ledgerClose = find('.close-scores'), playedLinks = find('.played-links');
  assert.notEqual(tablePage, lobbyPage);
  assert.equal(tablePage.getAttribute('data-screen-node'), 'game');
  tableHost.appendChild(canvas);
  const line = playedLinks.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'line'));
  const seat = find('.player'), played = find('.played');
  seat.style.setProperty('--seat-x', '124px');
  played.style.setProperty('--play-x', '252px');
  ledgerClose.focus();
  ledger.scrollLeft = 120;
  renderUI({ ...game, state: { ...state, phase: 'roundEnd' } });
  assert.equal(find('.page'), tablePage);
  assert.equal(find('#scene-host'), tableHost);
  assert.equal(canvas.parentNode, tableHost);
  assert.equal(find('.played-links'), playedLinks);
  assert.equal(line.parentNode, playedLinks);
  assert.equal(find('.player'), seat);
  assert.equal(find('.played'), played);
  assert.equal(seat.style['--seat-x'], '124px');
  assert.equal(played.style['--play-x'], '252px');
  assert.equal(find('.history-scroll'), ledger);
  assert.equal(ledger.scrollLeft, 120);
  assert.equal(document.activeElement, ledgerClose);
  renderUI({ ...game, state: { ...state, trick: [] } });
  assert.equal(find('.played-links'), playedLinks);
  assert.equal(playedLinks.children.length, 0);
});

test('clock subscribers tick independently of the table snapshot and stop when unsubscribed', () => {
  const source = readFileSync('src/ui/store.ts','utf8');
  const module = {exports:{}};
  let subscribe;
  runInNewContext(transformSync(source,{loader:'ts',format:'cjs'}).code, {
    module, require:()=>({useSyncExternalStore(register,read) {subscribe = register; return read();}}),
  });
  const store = module.exports;
  let renders = 0, ticks = 0;
  store.publish(homeModel);
  store.useUIModel();
  subscribe(()=>renders++);
  store.useClockNow();
  const stop = subscribe(()=>ticks++);
  store.tickClock(250);
  store.tickClock(500);
  assert.equal(store.useClockNow(),500);
  stop();
  store.tickClock(750);
  assert.equal(ticks,2);
  assert.equal(renders,0);
  assert.equal(store.useUIModel(),homeModel);
});

test('inspection restores history scroll on reopen and the third tab shows the full permitted log', () => {
  const {renderUI, find} = mountUI();
  const state = {phase:'play', round:1, turn:0, trick:[], options:DEFAULT_OPTIONS, legal:[], history:[],
    players:[{id:'a',name:'山',online:true},{id:'b',name:'海',online:true}],
    log:Array.from({length:13},(_,i)=>'记录'+i), publicEvents:[{seq:45,text:'仅公开操作'}]};
  const model = {...homeModel, me:'a', state, scoresOpen:true, scoreTab:'history', practice:true};
  renderUI({...model,scoresOpen:false});
  renderUI(model);
  Object.assign(find('.history-scroll'),{scrollLeft:130,scrollTop:62});
  renderUI({...model,scoresOpen:false});
  renderUI({...model});
  assert.equal(find('.history-scroll').scrollLeft,130);
  assert.equal(find('.history-scroll').scrollTop,62);
  renderUI({...model,scoreSource:'b'});
  assert.equal(find('.ledger-focus').dataset.playerCol,'b');
  assert.equal(find('#tab-history').getAttribute('aria-selected'),'true');
  renderUI({...model,scoreTab:'log'});
  assert.equal(find('#panel-log').find('.journal').children.length,13);
  assert.equal(find('.history-scroll'),undefined);
  renderUI({...model,scoreTab:'log',spectating:true,me:''});
  assert.equal(find('#panel-log').find('.journal').children.length,1);
  assert.equal(find('#panel-log').find('p').textContent,'仅公开操作');
});

test('lobby confirms removing a human, removes a bot immediately, and hides all add controls from visitors', () => {
  const source = readFileSync('src/main.js','utf8');
  const removed = [], notices = [];
  const state = {phase:'lobby',options:DEFAULT_OPTIONS,players:[
    {id:'host',name:'云',online:true},{id:'guest',name:'星',online:true},{id:'bot',name:'月',online:true,bot:true},
  ]};
  const ctx = {state,me:'host',isHost:true,spectating:false,networkReady:true,practice:false,
    roomControl(type, data) {removed.push([type,data.id]);return true;},
    notify:message=>notices.push(message), openRoomConfirmation(...args){ctx.confirmation=args;}};
  runInNewContext(source.slice(source.indexOf('function removePlayer('),source.indexOf('function submitBid(')),ctx);
  const {renderUI,find,dispatch} = mountUI();
  const model = {...homeModel,...ctx,actions:{removePlayer:ctx.removePlayer}};
  renderUI(model);
  assert.ok(find('.lobby-table').find('#start'));
  assert.ok(find('.bot-controls').find('#addbot'));
  assert.ok(find('.readiness-checklist'));
  const guest = find('[data-remove="guest"]');
  dispatch('click',guest);
  assert.deepEqual(ctx.confirmation.slice(0,2),['remove-player','移除玩家']);
  assert.equal(ctx.confirmation[3],guest);
  assert.deepEqual(removed,[]);
  ctx.confirmation[4]();
  dispatch('click',find('[data-remove="bot"]'));
  assert.deepEqual(removed,[['remove','guest'],['remove','bot']]);
  assert.match(notices[0],/已移除陪练 月/);
  for (const patch of [{isHost:false},{spectating:true}]) {
    renderUI({...model,...patch});
    assert.equal(find('#addbot'),undefined);
    assert.equal(find('[data-quick-add-bot=""]'),undefined);
  }
});
