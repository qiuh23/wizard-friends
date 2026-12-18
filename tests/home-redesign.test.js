import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createLayoutScheduler } from '../src/layout-scheduler.js';
import { normalizeOptions, RULE_CHOICES } from '../src/rules-options.js';
import { enforceRequest, migrateCNGame } from '../src/site-policy.js';
import { saveRoomSession, readRoomSession, clearRoomSession } from '../src/room-session.js';
import { PRACTICE_KEEP_MS, syncPracticeCollection, practiceCollectionLifecycle, savePractice, readPractice, restorePracticeClock } from '../src/practice-save.js';
import { createGame, addPlayer, viewFor, botAction, canBid, normalizeGame, TRICK_REVIEW_MS } from '../src/game.js';
import { applyPublicAction } from '../src/spectator-events.js';
import { validateName } from '../src/player-names.js';
import { mountUI, homeModel } from './ui-dom.js';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';
import { normalizeJoinCode } from '../src/backend-entry.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
mkdirSync('.local/component-tests', {recursive:true});
const modulePath = new URL('../.local/component-tests/home-redesign.mjs', import.meta.url);
writeFileSync(modulePath, buildSync({stdin:{contents:`export * from './src/ui/entry.tsx'; export * from './src/ui/chrome.tsx'; export * from './src/ui/rules-modal.tsx'; export * from './src/ui/table.tsx';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].contents);
const {HomeScreen, JoinRoomModal, RoomHeading, LobbyOperations, GameMenu, GameToolbar, LobbyNavigation, RoomConfirmation, ContinuationModal, LobbyStart, RulesModal, TableScreen} = await import(modulePath.href);
const model = overrides => ({domestic:false,busy:false,nickname:'星河',lobbyURL:'https://game-lobby.qiuh23.workers.dev/',joinOpen:false,joinDraft:'C-ABCD2345',roomInput:'',returnRooms:[],practiceSaved:false,publicCode:'C-ABCD2345',lobbyPanel:'players',isHost:true,practice:false,spectating:false,state:{phase:'lobby',players:[{id:'p0',name:'星河',online:true},{id:'p1',name:'玩家二',online:true},{id:'p2',name:'玩家三',online:true}],options:{deckMode:'standard',predictionMode:'public',strict:false,foresight:false,short:false},trick:[]},...overrides});
const render = (Component, value=model(),children) => renderToStaticMarkup(createElement(Component,{model:value},children));
const ids = html => [...html.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(m=>m[1]);

test('both editions keep three ordered primary actions and compact optional recovery outside that action group', () => {
  for(const domestic of [false,true]) for(const busy of [false,true]) for(const joinOpen of [false,true]) for(const recovery of [false,true]) {
    const html=render(HomeScreen,model({domestic,busy,joinOpen,returnRooms:recovery?[{room:'C-ABCD2345',role:'host'}]:[],practiceSaved:recovery}));
    const actions=html.match(/<nav class="menu-options"[^>]*>(.*?)<\/nav>/s)[1];
    assert.deepEqual(ids(actions),['create','join-menu','practice']);
    assert.equal((actions.match(/menu-primary/g)||[]).length,1);
    assert.match(actions,/id="create" class="menu-tile menu-primary"/);
    assert.match(actions,/<span>加入房间<\/span>/); assert.match(actions,/<span>单人练习<\/span>/);
    assert.doesNotMatch(html,/id="join-form"|id="room-input"|menu-choice/);
    assert.match(actions,new RegExp(`aria-expanded="${joinOpen}"`)); assert.match(actions,/aria-haspopup="dialog"/);
    assert.equal((actions.match(/class="ui-icon"/g)||[]).length,3);
    assert.equal(/<output id="nickname"/.test(html),domestic); assert.equal(/<input id="nickname"/.test(html),!domestic);
    assert.doesNotMatch(html, /(?:继续|恢复)\s*→/);
    assert.equal(/home-recovery/.test(html),recovery);
    if(recovery) { const links=html.match(/<nav class="home-recovery"[^>]*>(.*?)<\/nav>/s)[1]; assert.doesNotMatch(links,/menu-choice/); assert.match(links,/data-return-room="0"/);assert.match(links,/id="resume-practice"/);assert(html.indexOf('home-recovery')>html.indexOf('id="practice"')); }
    assert.doesNotMatch(html,/entry-context|home-title|data-lobby-navigation/);
  }
});

test('homepage retains the three illustrated sample cards and defaults its one online section closed', () => {
 const html=render(HomeScreen);
 assert.match(html,/aria-label="烛光牌桌"/);assert.equal((html.match(/class="card /g)||[]).length,3);
 assert.match(html,/<details class="home-directory"><summary>/);assert.doesNotMatch(html,/<details[^>]* open/);
 assert.match(html,/在线房间 · <span id="home-room-count">—<\/span>/);
 assert(html.indexOf('id="online-count"')<html.indexOf('</summary>'));
 assert(html.indexOf('home-room-list')>html.indexOf('</summary>'));
});

test('one consistent accessible return link uses the existing URL for every surface and edition', () => {
 for(const state of [null,{...model().state,phase:'lobby'},{...model().state,phase:'play'},{...model().state,phase:'finished'}]) for(const domestic of [false,true]) {
  const value=model({state,domestic,lobbyURL:domestic?'https://magical-athlete-online.cn/':'https://game-lobby.qiuh23.workers.dev/'});
  const html=render(LobbyNavigation,value);assert.equal((html.match(/data-lobby-navigation/g)||[]).length,1);
  assert.match(html,/aria-label="返回游戏大厅" title="返回游戏大厅"/);assert(html.includes(`href="${value.lobbyURL}"`));
  assert.match(html, /class="lobby-family-mark" aria-hidden="true"><i><\/i><i><\/i><i><\/i><i><\/i>/);
 }
 const root=read('src/ui/root.tsx'); assert.equal((root.match(/<LobbyNavigation /g)||[]).length,1);
 for(const Component of [HomeScreen,RoomHeading,GameMenu])assert.doesNotMatch(render(Component),/data-lobby-navigation|lobby-navigation/);
 assert.doesNotMatch(read('src/ui/chrome.tsx'),/className="lobby-navigation"/);
});

test('room heading and exit remain independent of return-to-lobby chrome', () => {
 for(const isHost of [false,true])for(const spectating of [false,true])for(const practice of [false,true]) {
  const value=model({isHost,spectating,practice});const html=render(RoomHeading,value,createElement(LobbyOperations,{model:value}));
  assert.equal((html.match(/id="leave"/g)||[]).length,1);assert.match(html,/玩家入座/);assert.match(html,/整局玩法/);
  assert.equal(/id="invite"/.test(html),!practice); assert.equal(/id="room-pause"/.test(html),isHost&&!spectating);assert.equal(/id="room-dissolve"/.test(html),isHost&&!spectating);
 }
});

test('confirmation and rules share the native dialog shell and stable controls', () => {
 const html=renderToStaticMarkup(createElement(RoomConfirmation,{confirmation:{id:'lobby-return',title:'返回游戏大厅',message:'当前房间与座位保留。'}}));
 for(const content of [html,renderToStaticMarkup(createElement(RulesModal))]) assert.match(content,/<dialog class="modal" closedby="any"/);
 assert.match(html,/当前房间与座位保留/);
 assert.deepEqual(ids(html),['close-lobby-return','cancel-lobby-return','confirm-lobby-return']);
 assert.match(renderToStaticMarkup(createElement(RulesModal)),/<h2 id="rule-title">玩法规则<\/h2>/);
});

const main=read('src/main.js');
function departureFixture(practice = false, state = {phase:'play'}, busy = false) {
 const events = [], controls = new Map(), session = new Map([['token','existing-token']]), local = new Map([['resume','existing-handle']]);
 const listeners = {};
 const select = selector => {
  if (!controls.has(selector)) controls.set(selector, {id:selector.startsWith('#')?selector.slice(1):'',isConnected:true});
  return controls.get(selector);
 };
 const ctx = {
  $:select, document:{addEventListener:(event,fn)=>listeners[event]=fn}, window:{addEventListener:(event,fn)=>listeners[event]=fn},
  state, room:'ABCD2345', me:'p0', isHost:true, spectating:false, practice, busy, game:{phase:'play',turnDeadline:1000}, identities:{},
  practicePaused:false, practiceCollection:null, lobbyNavigationPending:false, roomEpoch:1, botTimer:'bot', turnTimer:'turn', persistTimer:undefined, pageSuspended:false, updateCountdown(){}, confirmation:null, renderedTableKey:'previous',
  lastTurnCue:'previous', pendingTurnArrival:false, continuationMinimized:false, trumpReveal:{finish(){}}, scoreBubbles:{finish(){}},
  transport:{send:value=>events.push(value.type),stop:()=>events.push('stop')}, clearTimeout:timer=>events.push(timer),
  sessionStore:session, localStore:Object.assign(local,{removeItem:key=>local.delete(key)}),
  saveRoomRecovery:(store, record)=>{store.set('resume',record);events.push('online-save');},
  saveRoomSession:(store, record)=>{store.set('session',record);events.push('session-save');return true;},
  savePractice:(store, record, now, leaving)=>{assert.equal(now, record.leftAt);assert.equal(leaving,true);store.set('practice',record);events.push('practice-save');},
  clearRoomSession:store=>{store.delete('session');events.push('clear-session');},
  removeRoomRecovery:store=>store.delete('resume'), readPractice:()=>null, token:'existing-token', PRACTICE_SAVE_KEY:'practice',
  gameLobbyURL:()=> 'https://lobby.test/', location:{assign:url=>events.push(url)}, history:{replaceState(){}},
  syncPresence(){}, syncSceneOverlays(){}, updateUIDraft(){}, restoreDialogFocus:node=>events.push(`focus:${typeof node==='object' ? node.id || 'lobby-link' : node}`),
  roomControl:type=>events.push(type), clearRuleDraft(){}, notify(){}, render(){},
 };
 runInNewContext(main.slice(main.indexOf('function persistRoom()'),main.indexOf('function setContinuationMinimized(')),ctx);
 runInNewContext(main.slice(main.indexOf("window.addEventListener('pagehide'"),main.indexOf("window.addEventListener('pageshow'")),ctx);
 const clickNavigation = () => ctx.returnToLobby(select('[data-lobby-navigation]'));
 return {ctx, events, select, session, local, clickNavigation, hide:listeners.pagehide};
}

test('safe lobby return sends zero leave frames and retains room recovery credentials', () => {
 const f = departureFixture();
 f.clickNavigation();
 assert.equal(f.ctx.confirmation.id,'lobby-return');
 assert.match(f.ctx.confirmation.message,/座位.*首页继续.*原链接.*退出房间/);
 f.ctx.closeRoomConfirmation();
 assert.deepEqual(f.events, ['focus:lobby-link']);
 f.events.length=0;
 f.clickNavigation();
 f.ctx.closeRoomConfirmation(true);
 f.ctx.closeRoomConfirmation(true);
 f.hide();
 assert.deepEqual(f.events, ['focus:lobby-link', 'online-save','session-save','bot','turn','stop','https://lobby.test/']);
 assert.equal(f.session.get('token'),'existing-token');
 assert.equal(f.session.get('session').me,'p0');
 assert.equal(f.local.get('resume').token,'existing-token');
});

test('practice lobby return saves one departure snapshot and stops local timers before navigation', () => {
 const f = departureFixture(true);
 f.clickNavigation();
 f.ctx.closeRoomConfirmation(true);
 f.hide();
 assert.equal(f.events.filter(event=>event==='practice-save').length,1);
 assert.ok(Number.isFinite(f.local.get('practice').leftAt));
 assert.equal(f.local.get('practice').leftAt, f.session.get('session').leftAt);
 assert.deepEqual(f.events.slice(-4),['bot','turn','stop','https://lobby.test/']);
 assert.equal(f.ctx.renderedTableKey,null);
});

test('rapid room saves coalesce and an immediate departure flush cancels the queued write', () => {
 const f = departureFixture();
 const timers = new Map();
 f.ctx.setTimeout = (callback, delay) => { assert.equal(delay,400); timers.set(1,callback); return 1; };
 f.ctx.clearTimeout = id => timers.delete(id);
 f.ctx.schedulePersistRoom();
 f.ctx.state = {phase:'play',round:2};
 f.ctx.schedulePersistRoom();
 assert.equal(timers.size,1);
 assert.equal(f.session.has('session'),false);
 f.ctx.flushPersistRoom({leaving:true});
 assert.equal(timers.size,0);
 assert.equal(f.session.get('session').state.round,2);
 assert.deepEqual(f.events,['online-save','session-save']);
});

test('presence only runs outside a joined room and stops when the page is suspended', () => {
 const calls = [];
 const context = {
  state: null, pageSuspended: false, presence: null,
  startPresence() { calls.push('start'); context.presence = { stop: () => calls.push('stop') }; },
 };
 runInNewContext(main.slice(main.indexOf('function syncPresence()'),main.indexOf('function restoreRoom(')),context);
 context.syncPresence();
 context.syncPresence();
 context.state = {phase:'lobby'};
 context.syncPresence();
 assert.equal(context.presence,null);
 context.state = null;
 context.syncPresence();
 context.pageSuspended = true;
 context.syncPresence();
 context.pageSuspended = false;
 context.syncPresence();
 assert.deepEqual(calls,['start','stop','start','stop','start']);
});

test('explicit exit and dissolve send their protocol only after confirmation', () => {
 const f = departureFixture();
 f.ctx.requestLeave(f.select('#leave'));
 f.ctx.closeRoomConfirmation();
 assert.equal(f.ctx.confirmation,null);
 assert(!f.events.includes('leave'));
 f.ctx.requestLeave(f.select('#leave'));
 f.ctx.closeRoomConfirmation(true);
 assert.equal(f.events.filter(event=>event==='leave').length,1);
 assert(!f.local.has('resume'));
 const host=departureFixture();
 host.ctx.requestDissolve(host.select('#room-dissolve'));
 host.ctx.closeRoomConfirmation();
 assert(!host.events.includes('dissolve'));
 host.ctx.requestDissolve(host.select('#room-dissolve'));
 host.ctx.closeRoomConfirmation(true);
 assert.equal(host.events.filter(event=>event==='dissolve').length,1);
 assert.doesNotMatch(main,/\b(?:window\.)?confirm\(/);
});

test('home return is direct and unavailable during a pending connection', () => {
 for (const busy of [false,true]) {
  const f = departureFixture(false,null,busy);
  f.clickNavigation();
  assert.deepEqual(f.events,busy?[]:['https://lobby.test/']);
 }
});

test('room code and room actions expose the same public vocabulary', () => {
 for(const practice of [false,true]) {
  const waiting=model({practice}), playing=model({practice,state:{...waiting.state,phase:'play'}});
  for (const [Component,value] of [[RoomHeading,waiting],[GameMenu,playing]]) {
   const html=render(Component,value);
   assert.equal(/aria-label="复制房间码" title="复制房间码">C-ABCD2345/.test(html),!practice);
  }
  const menu=render(GameMenu,playing);
  const toolbar=render(GameToolbar,playing);
  assert.doesNotMatch(menu,/房间 ABCD2345/);
  assert.doesNotMatch(toolbar,/id="room-code-chip"|id="room-pause"|id="hand-sort"/);
  assert.match(menu,/id="hand-sort"[^>]*>手牌排序/);
  assert.deepEqual(ids(menu).filter(id=>['invite','leave','room-dissolve'].includes(id)),practice?['leave','room-dissolve']:['invite','leave','room-dissolve']);
  assert.match(menu,/aria-label="退出房间" title="退出房间"/);
  assert.match(menu,/aria-label="玩法规则" title="玩法规则"/);
  assert.match(menu,/<button type="button" id="close-table-menu"[^>]*aria-label="关闭菜单" title="关闭菜单"/);
  for(const [paused,label] of [[false,'暂停对局'],[true,'继续对局']]) {
   assert.match(render(LobbyOperations,{...waiting,state:{...waiting.state,lifecycle:{paused}}}),new RegExp(`id="room-pause"[^>]*aria-label="${label}" title="${label}"`));
   assert.match(render(GameMenu,{...playing,state:{...playing.state,lifecycle:{paused}}}),new RegExp(`id="room-pause"[^>]*>${label}</button>`));
  }
 }
 assert.match(render(LobbyStart),/>开始游戏<\/button>/);
 assert.match(read('src/room-directory.js'),/暂无公开房间/);
});

test('active vote can be minimized without refusing and retains the accepted state', () => {
 const vote={accepted:['p0'],voters:['p0','p1'],deadline:5000};
 const value=model({me:'p0',state:{...model().state,phase:'play',lifecycle:{continuationVote:vote}}});
 const html=render(ContinuationModal,value);
 assert.match(html,/closedby="any"/);assert.match(html,/暂收看盘面/);assert.match(html,/已同意，等待其他人/);
 assert.equal(render(ContinuationModal,{...value,continuationMinimized:true}),'');
 assert.match(render(GameToolbar,{...value,continuationMinimized:true}),/继续投票/);
 const calls = [];
 const ui = mountUI();
 const state = {...value.state, phase:'lobby'};
 let snapshot = {...homeModel, ...value, state};
 const setMinimized = continuationMinimized => {
  snapshot = {...snapshot, continuationMinimized};
  ui.renderUI(snapshot);
 };
 snapshot.actions = {
  minimizeContinuation: () => setMinimized(true),
  resumeContinuation: () => setMinimized(false),
  voteContinuation: accept => calls.push(['continuationVote', accept]),
 };
 ui.renderUI(snapshot);
 ui.dispatch('click', ui.find('#continue-minimize'));
 assert.equal(snapshot.continuationMinimized,true);
 assert.deepEqual(calls,[]);
 ui.dispatch('click', ui.find('#continue-resume'));
 assert.equal(snapshot.continuationMinimized,false);
 snapshot = {...snapshot, state:{...state, lifecycle:{continuationVote:{...vote, accepted:[]}}}};
 ui.renderUI(snapshot);
 ui.dispatch('click', ui.find('#continue-no'));
 assert.deepEqual(calls,[['continuationVote',false]]);
});

test('only the visible bottom action receives the turn marker across play, bid and trump', () => {
 const waiting = model().state;
 const state = {...waiting, round:1, maxRounds:5, cardsPerRound:1, completedTricks:0, turn:0, dealer:1,
  history:[], log:[], bids:[0,1], legal:['r2'], players:[{...waiting.players[0],hand:[{id:'r2',kind:'number',suit:'red',rank:2}]},...waiting.players.slice(1)]};
 const base = model({state, me:'p0', practice:true, handSort:'suit', cardTiming:()=>({enterMs:0,collectMs:null})});
 for (const phase of ['play','bid','trump']) {
  const value={...base,state:{...state,phase,canBid:phase==='bid'}};
  const html=render(TableScreen,value);
  const highlighted=html.match(/<section[^>]+data-your-turn="true"[^>]*>/g);
  assert.equal(highlighted.length,1);
  assert.match(highlighted[0],phase==='play'?/hand-section/:/action-panel/);
  assert.doesNotMatch(render(TableScreen,{...value,state:{...value.state,lifecycle:{paused:true}}}),/data-your-turn/);
  if (phase==='play') {
   assert.match(highlighted[0],/data-hand-peek="false"/);
   assert.match(render(TableScreen,{...value,handExpanded:true}),/class="hand-section expanded [^"]*"[^>]+data-your-turn="true"/);
  }
 }
});

test('join form is a standalone existing shell, with draft, status and only one cancel action', () => {
 for(const domestic of [false,true])for(const busy of [false,true]) {
  const value=model({domestic,busy,joinOpen:true,status:'房间未找到'});
  const home=render(HomeScreen,value), dialog=render(JoinRoomModal,value);
  assert.doesNotMatch(home,/id="join-form"|id="room-input"|id="cancel-connect"/);
  assert.match(dialog,/class="modal" closedby="any" aria-labelledby="join-title"/);
  assert.match(dialog,/value="C-ABCD2345"/);assert.match(dialog,/id="join-status"[^>]*>房间未找到/);
  assert.equal(/id="cancel-connect"/.test(dialog),busy);
  assert.equal(/id="join"[^>]*disabled/.test(dialog),busy);
  assert.match(dialog,new RegExp(`id="join"[^>]*>${busy ? '正在连接…' : '加入房间'}</button>`));
 }
 const root=read('src/ui/root.tsx');
 assert.match(root,/!model.state && model.joinOpen && !model.rulesOpen && <JoinRoomModal/);
});

function joinFixture(overrides={}) {
 const events = [], ui = mountUI();
 const ctx = {
  $:ui.find, state:null, busy:false, domestic:false, nickname:'星河', automaticName:false, status:'', normalizeJoinCode,
  joinOpen:false, joinNeedsNickname:false, joinDraft:null, rulesOpen:false, settingsOpen:false,
  saveName:()=>true, persistName(){}, notify(status){ctx.status=status;ctx.updateUIDraft({status});},
  syncSceneOverlays(){}, floatingLayers:{closeOthers:()=>{events.push('close-panels');ctx.settingsOpen=false;}},
  updateUIDraft:(patch, options)=>ui.updateUIDraft(patch, options),
  launch:host=>events.push(['launch',host]), leaveRoom:()=>events.push('cancel'),
  validateName, restoreDialogFocus:selector=>ui.find(selector)?.focus(), ...overrides,
 };
 runInNewContext(main.slice(main.indexOf('function changeNickname('),main.indexOf('function setRulesOpen(')),ctx);
 if (overrides.useRealNameValidation) {
  runInNewContext(main.slice(main.indexOf('function saveName('),main.indexOf('function updateSpectatorActivity(')),ctx);
 }
 const refresh = () => ui.renderUI({...homeModel, nickname:ctx.nickname, joinOpen:ctx.joinOpen, busy:ctx.busy,
  joinDraft:ctx.joinDraft, roomInput:'C-ABCD2345',
  actions:{openJoin:()=>ctx.setJoinOpen(true), closeJoin:()=>ctx.setJoinOpen(false), submitJoin:ctx.submitJoin,
    changeNickname:ctx.changeNickname, changeRoomCode:ctx.changeRoomCode, cancelConnect:ctx.leaveRoom},
 });
 refresh();
 return {...ui, ctx, events, refresh,
  click:selector=>ui.dispatch('click', ui.find(selector)),
  submit:()=>ui.dispatch('submit', ui.find('#join-form')),
 };
}
test('join dialog returns focus and preserves the draft through native dismissals', async () => {
 for(const dismissal of ['close','native']) {
  const f=joinFixture();f.click('#join-menu');
  assert.equal(f.ctx.joinOpen,true);assert.equal(f.ctx.rulesOpen,false);assert.equal(f.ctx.settingsOpen,false);
  const input = f.find('#room-input');
  assert.equal(f.document.activeElement,input);
  f.ctx.changeRoomCode(' a- abcd\t2345 ');
  await Promise.resolve();
  assert.equal(input.value,'A-ABCD2345');
  assert.equal(f.document.activeElement,input);
  if(dismissal==='close')f.click('#close-join');else f.find('dialog').close();
  assert.equal(f.ctx.joinOpen,false);assert.equal(f.ctx.joinDraft,'A-ABCD2345');
  assert.equal(f.document.activeElement,f.find('#join-menu'));
  f.click('#join-menu'); assert.equal(f.find('#room-input').value,'A-ABCD2345');
  assert.equal(f.document.activeElement,f.find('#room-input'));
  f.find('#room-input').value=' a-            abcd            2345 ';
  f.submit(); assert.deepEqual(f.events.find(Array.isArray),['launch',false]);
  await Promise.resolve();
  assert.equal(f.find('#room-input').value,'A-ABCD2345');
 }
});
test('busy join cannot submit twice and overseas nickname validation preserves the dialog and room draft', async () => {
 const f=joinFixture();f.click('#join-menu');f.ctx.busy=true;f.refresh();f.submit();
 assert.equal(f.events.filter(Array.isArray).length,0);
 f.click('#close-join');assert.equal(f.document.activeElement,f.find('#cancel-connect'));
 f.click('#cancel-connect');assert(f.events.includes('cancel'));
 const missing=joinFixture({nickname:'',saveName(){
   if (missing.ctx.nickname.trim()) return true;
   missing.ctx.notify('请先填写昵称。');return false;
 }});
 missing.click('#join-menu');missing.submit();
 const name=missing.find('#join-nickname');
 assert.equal(missing.ctx.joinOpen,true);assert.equal(missing.document.activeElement,name);
 assert.equal(missing.ctx.joinDraft,'C-ABCD2345');assert.equal(missing.ctx.status,'请先填写昵称。');
 assert.equal(missing.events.filter(Array.isArray).length,0);
 missing.ctx.changeNickname('星河');
 await Promise.resolve();
 assert.equal(missing.find('#nickname').value,'星河');
 assert.equal(missing.find('#join-nickname'), name);
 assert.equal(missing.document.activeElement, name);
 missing.submit();
 assert.deepEqual(missing.events.filter(Array.isArray),[['launch',false]]);
});

test('overseas directory joining validates the nickname and carries the chosen room into the join dialog', () => {
 const selected = 'C-BCDE3456';
 for (const nickname of ['', '名字\u200B', '星河']) {
  const f = joinFixture({nickname, useRealNameValidation:true});
  runInNewContext(main.slice(main.indexOf('const directory = new RoomDirectory('),main.indexOf('const spectatorActivity =')), {
   RoomDirectory: function ({onJoin}) { onJoin(selected); },
   get busy() { return f.ctx.busy; },
   get state() { return f.ctx.state; },
   get joinDraft() { return f.ctx.joinDraft; },
   get joinNeedsNickname() { return f.ctx.joinNeedsNickname; },
   set joinNeedsNickname(value) { f.ctx.joinNeedsNickname = value; },
   domestic:false, $:f.find, changeRoomCode:f.ctx.changeRoomCode, saveName:f.ctx.saveName,
   setJoinOpen:f.ctx.setJoinOpen, updateUIDraft:f.ctx.updateUIDraft, launch:f.ctx.launch,
  });
  assert.equal(f.ctx.joinDraft, selected);
  if (nickname === '星河') {
   assert.deepEqual(f.events.filter(Array.isArray), [['launch',false]]);
   assert.equal(f.ctx.joinOpen, false);
   continue;
  }
  assert.equal(f.ctx.joinOpen, true);
  assert.equal(f.find('#room-input').value, selected);
  assert.equal(f.document.activeElement, f.find('#join-nickname'));
  assert.match(f.ctx.status, nickname ? /不能包含换行或隐藏字符/ : /请先填写昵称/);
  assert.equal(f.events.filter(Array.isArray).length, 0);
  f.find('#join-nickname').value = '星河';
  f.submit();
  assert.deepEqual(f.events.filter(Array.isArray), [['launch',false]]);
  assert.equal(f.ctx.joinDraft, selected);
 }
});

// Run the production controller and layout callback with synchronous UI commits.
// Only the browser measurements, effects and transport are stubbed.
function practiceFixture(t, seconds = 0) {
 t.mock.timers.enable({apis:['setTimeout']});
 const ui = mountUI(), notices = [];
 const storage = () => {
  const data = new Map();
  return {getItem:key => data.get(key), setItem:(k,v) => data.set(k,v), removeItem:k => data.delete(k)};
 };
 const ctx = {
  __SITE_EDITION__:'cn', domestic:true, nickname:'天狼星', selectedNicknameId:'wizard-cn-01', automaticName:true,
  sessionStore:storage(), localStore:storage(), saveName:()=>true, stopRoomTransport(){}, resetRoomEffects(){},
  notify(message) { if (message) notices.push(message); },
  uuidV4:(() => { let id = 0; return () => 'p' + id++; })(),
  createGame, addPlayer, viewFor, applyPublicAction, botAction, canBid, normalizeGame, TRICK_REVIEW_MS,
  PRACTICE_KEEP_MS, syncPracticeCollection, practiceCollectionLifecycle, savePractice, restorePracticeClock,
  saveRoomSession, clearRoomSession, enforceRequest, migrateCNGame, normalizeOptions, RULE_CHOICES,
  state:null, ruleDraft:null, pendingRuleSync:[], lobbyPanel:'players', preferredBotDifficulty:'smart',
  botTimer:null, turnTimer:null, noticeTimer:null, persistTimer:undefined, setTimeout, clearTimeout,
  createLayoutScheduler, updateLayoutMetrics:()=>false, tableLayoutSnapshot:null, refreshHandOnLayout:false,
  qualityHint:{refresh(){}}, htmlFrame:{request(){}}, $:ui.find, updateEventEffects(){}, updateUIDraft(){},
  render() {
   ctx.syncRuleDraft();
   ui.renderUI({...homeModel, domestic:true, state:ctx.state, practice:ctx.practice, isHost:ctx.isHost,
    networkReady:ctx.networkReady, me:ctx.me, preferredBotDifficulty:ctx.preferredBotDifficulty, actions});
   ctx.layoutSchedule.flush();
  },
 };
 const part = (start,end) => main.slice(main.indexOf(start),main.indexOf(end,main.indexOf(start)));
 runInNewContext([
  part('const social = __SITE_EDITION__', 'const detailsLayer'),
  part('const layoutSchedule =', 'const tableLayoutObserver'),
  part('function sameRuleOptions(', 'function submitBid('),
  part('function addBotToLobby(', 'function toggleSettlementPeek('),
  part('function persistRoom()', 'function stopRoomTransport('),
  part('function broadcast(', 'function launch(host,'),
  part('function restoreRoom(', "window.addEventListener('pagehide'"),
  'Object.assign(this, {social, layoutSchedule});',
 ].join('\n'),ctx);
 t.after(() => ctx.layoutSchedule.dispose());
 const actions = {startPractice:()=>ctx.startPractice(seconds), startGame:ctx.startGame, configureRules:ctx.configureRules,
  addBot:ctx.addBotToLobby, removePlayer:ctx.removePlayer,
  ...runInNewContext('({' + part('changeBotDifficulty(value)', 'addBot: fill') + '})',ctx)};
 ui.renderUI({...homeModel, domestic:true, actions});
 ui.dispatch('click', ui.find('#practice'));
 return {ctx, ui, notices};
}

test('practice opens a ready three-seat lobby and starts round one only on #start', t => {
 const {ctx,ui} = practiceFixture(t);
 const {state} = ctx;
 assert.equal(state.phase,'lobby');
 assert.equal(state.round,0);
 assert.equal(state.options.short,true);
 assert.equal(state.options.turnSeconds,0);
 assert.deepEqual(state.players.map(p => p.bot),[false,true,true]);
 assert.deepEqual(state.players.slice(1).map(p => p.botDifficulty),['smart','smart']);
 assert.match(ui.find('.room-identity').find('span').textContent,/练习牌桌/);
 assert.ok(ui.find('#rules-form'));
 assert.equal(ui.find('#start').getAttribute('disabled'),null);
 ui.dispatch('click',ui.find('#start'));
 assert.match(ctx.state.phase,/^(bid|trump)$/);
 assert.equal(ctx.state.round,1);
 assert.equal(ctx.state.maxRounds,5);
 assert.equal(ui.find('.page').getAttribute('data-screen-node'),'game');
});

test('CN practice layout flush leaves both robot bids and plays scheduled', t => {
 const {ctx,ui,notices} = practiceFixture(t);
 for (const method of ['update','setSuppressed','positionNotices','closeChat','closeRename','handleSendFailure'])
  assert.equal(typeof ctx.social[method],'function',method);
 assert.doesNotThrow(() => ctx.social.positionNotices());
 ui.dispatch('click',ui.find('#start'));
 if (ctx.state.phase === 'trump') assert.ok(ctx.send({type:'trump',suit:'yellow'}));
 const tick = () => t.mock.timers.tick(750);
 t.mock.timers.tick(749);
 assert.equal(ctx.state.players[1].bid,null);
 t.mock.timers.tick(1);
 assert.ok(Number.isInteger(ctx.state.players[1].bid));
 tick();
 assert.ok(Number.isInteger(ctx.state.players[2].bid));
 assert.ok(ctx.send({type:'bid',value:ctx.state.bids[0]}));
 tick(); tick();
 assert.deepEqual(ctx.state.trick.map(p => p.player),[1,2]);
 assert.ok(ctx.send({type:'play',card:ctx.state.legal[0]}));
 assert.equal(ctx.state.phase,'roundEnd');
 assert.deepEqual(notices,[]);
});

test('practice lobby edits seats and every rule, saves and restores before dealing', t => {
 const {ctx,ui} = practiceFixture(t,90);
 assert.equal(ctx.state.options.turnSeconds,90);
 const difficulty = ui.find('#bot-difficulty');
 difficulty.value = 'simple'; ui.dispatch('change',difficulty);
 for (let i=0;i<3;i++) ui.dispatch('click',ui.find('#addbot'));
 ctx.addBotToLobby(false);
 assert.equal(ctx.state.players.length,6);
 assert.equal(ctx.state.players.at(-1).botDifficulty,'simple');
 for (const id of ['p1','p2']) ui.dispatch('click',ui.find('[data-remove="'+id+'"]'));
 assert.equal(ctx.state.players.length,4);
 const timer = ui.find('.timer-setting').find('select');
 timer.value = '60'; ui.dispatch('change',timer);
 // React restores the other controlled radios in the same group after a click.
 const radios = key => ui.find('[data-rule="'+key+'"]').find('.rule-choices').children.map(label=>label.find('input'));
 ui.document.querySelectorAll = selector => radios(selector.match(/name="(\w+)"/)[1]);
 for (const [key,value] of [['short',false],['strict',true],['predictionMode','hidden'],['predictionMode','secret'],
   ['predictionMode','public'],['deckMode','mono'],['foresight',true]]) {
  const radio = radios(key).find(input=>input.value===String(value));
  assert.equal(radio.getAttribute('disabled'),null);
  radio.checked = true;
  ui.dispatch('click',radio);
  assert.equal(ctx.state.options[key],value);
  assert.equal(ctx.ruleDraft,null);
 }
 assert.equal(ctx.state.options.turnSeconds,60);
 assert.equal(ctx.state.options.strict,false);
 t.mock.timers.tick(400);
 const saved = readRoomSession(ctx.sessionStore);
 assert.deepEqual(saved.game.options,readPractice(ctx.localStore).game.options);
 const before = ctx.state;
 ctx.restoreRoom(saved);
 assert.equal(ctx.state.phase,'lobby');
 assert.deepEqual(ctx.state.players,before.players);
 assert.deepEqual(ctx.state.options,before.options);
 assert.equal(ctx.game.turnDeadline,null);
 ui.dispatch('click',ui.find('#start'));
 assert.equal(ctx.state.round,1);
 assert.equal(ctx.state.maxRounds,12);
 assert.equal(ctx.state.foresightActive,true);
 assert.deepEqual(ctx.state.options,before.options);
});

test('online summary reflects room count and retains current presence status', () => {
 const rooms={},badge={dataset:{}};const ctx={document:{querySelector:s=>s==='#home-room-count'?rooms:badge},onlinePresence:{rooms:[{room:'A'},{room:'B'}],count:3,status:'connected'},icon:()=>'<svg></svg>'};
 runInNewContext(main.slice(main.indexOf('function updateOnlineCount()'),main.indexOf('\nlet tableScene')),ctx);ctx.updateOnlineCount();assert.equal(rooms.textContent,'2');assert.match(badge.innerHTML,/约 3 人在线/);
 ctx.onlinePresence={count:null,status:'unavailable'};ctx.updateOnlineCount();assert.equal(rooms.textContent,'—');assert.match(badge.innerHTML,/连接不可用/);
});

test('portrait source budget gives the scene the majority and keeps one three-tile row', () => {
 const css=postcss.parse(read('src/styles/entry-lobby.css')); const declarations=(selector, media=null)=>{const r={};css.walkRules(rule=>{if(rule.selector===selector && (media ? rule.parent.type==='atrule' && rule.parent.params===media : rule.parent.type==='root'))rule.walkDecls(d=>r[d.prop]=d.value)});return r;};
 assert.equal(declarations('body[data-screen="home"] .home-screen')['min-height'],'100dvh');
 assert.equal(declarations('body[data-screen="home"] .home-tools').position,'absolute');
 assert.match(read('src/styles/base.css'), /\.lobby-return-header\s*\{[^}]*z-index:\s*12;/);
 assert.equal(declarations('body[data-screen="home"] .home-directory .home-room-list').position,'absolute');
 assert.equal(declarations('body[data-game-theme="wizard"][data-screen="home"] .home-recovery')['border-left'],'3px solid var(--gold)');
 assert.equal(declarations('.home-recovery-list')['overflow-x'],'auto');
 assert.equal(declarations('body[data-screen="home"] .home-screen .home-scene','(max-width: 640px) and (orientation: portrait)').height,'calc(100dvh - 200px)');
 assert.match(read('src/table-scene.js'), /frameHomeCamera\(this.camera, width, height\)/);
 const live=declarations('.home-screen .hero .scene-host');
 assert.equal(live.opacity,'0');
 assert.equal(live.transition,'opacity 420ms var(--ui-easing)');
 assert.equal(live['pointer-events'],'auto');
 assert.equal(declarations('.home-screen .hero .scene-host.ready').opacity,'1');
 assert.equal(declarations('.home-stage-toggle')['min-height'],'var(--ui-touch-size)');
 assert.equal(declarations('.home-stage-toggle:focus-visible').outline,'3px solid var(--ui-focus)');
 const menuCSS=postcss.parse(read('src/styles/entry-lobby.css')),menu={};
 menuCSS.walkRules(rule=>{if(rule.selector==='.menu-options')rule.walkDecls(d=>menu[d.prop]=d.value);});
 assert.equal(menu.display,'grid');assert.equal(menu['grid-template-columns'],'repeat(3, minmax(0, 1fr))');
 assert.doesNotMatch(read('src/styles/entry-lobby.css'),/menu-choice|menu-join/);
 for(const height of [568,667,740,844,932])for(const safeTop of [0,44])for(const safeBottom of [0,34])for(const busy of [false,true]) {
  // Source budget only, not a browser pixel result: nickname, one action row,
  // recovery, online summary, safe bottom and optional cancel. Header overlays.
  const dock=44+8+80+80+48+12+Math.max(12,safeBottom)+(busy?44:0);
  assert(dock+Math.max(10,safeTop)+54<height);
  assert((height-200)/height>.5);
 }
 assert.doesNotMatch(read('src/styles/entry-lobby.css'),/\.table\s*\{|\.opponents|\.hand-section/);
});
