import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
mkdirSync('.local/component-tests', {recursive:true});
const modulePath = new URL('../.local/component-tests/home-redesign.mjs', import.meta.url);
writeFileSync(modulePath, buildSync({stdin:{contents:`export * from './src/ui/entry.tsx'; export * from './src/ui/chrome.tsx'; export * from './src/ui/rules-modal.tsx'; export * from './src/ui/table.tsx';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].contents);
const {HomeScreen, JoinRoomModal, RoomHeading, LobbyOperations, GameMenu, GameToolbar, LobbyNavigation, RoomConfirmation, ContinuationModal, LobbyStart, RulesModal, TableScreen, HandTools} = await import(modulePath.href);
const model = overrides => ({domestic:false,busy:false,nickname:'星河',lobbyURL:'https://magical-athlete.qiuh23.workers.dev/lobby/',joinOpen:false,joinDraft:'C-ABCD2345',roomInput:'',returnRooms:[],practiceSaved:false,publicCode:'C-ABCD2345',lobbyPanel:'players',isHost:true,practice:false,spectating:false,state:{phase:'lobby',players:[{id:'p0',name:'星河',online:true},{id:'p1',name:'玩家二',online:true},{id:'p2',name:'玩家三',online:true}],options:{deckMode:'standard',predictionMode:'public',strict:false,foresight:false,short:false},trick:[]},...overrides});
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
  const value=model({state,domestic,lobbyURL:domestic?'https://magical-athlete-online.cn/':'https://magical-athlete.qiuh23.workers.dev/lobby/'});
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
  if (!controls.has(selector)) controls.set(selector, {id:selector.startsWith('#')?selector.slice(1):'',isConnected:true,closest:()=>dialog});
  return controls.get(selector);
 };
 const dialog = {close:()=>dialog.onclose()};
 const ctx = {
  $:select, document:{addEventListener:(event,fn)=>listeners[event]=fn}, window:{addEventListener:(event,fn)=>listeners[event]=fn},
  state, room:'ABCD2345', me:'p0', isHost:true, spectating:false, practice, busy, game:{phase:'play',turnDeadline:1000}, identities:{},
  practicePaused:false, practiceCollection:null, lobbyNavigationPending:false, roomEpoch:1, botTimer:'bot', turnTimer:'turn', confirmation:null, renderedTableKey:'previous',
  lastTurnCue:'previous', pendingTurnArrival:false, continuationMinimized:false, trumpReveal:{finish(){}}, scoreBubbles:{finish(){}},
  transport:{send:value=>events.push(value.type),stop:()=>events.push('stop')}, clearTimeout:timer=>events.push(timer),
  sessionStore:session, localStore:Object.assign(local,{removeItem:key=>local.delete(key)}),
  saveRoomRecovery:(store, record)=>{store.set('resume',record);events.push('online-save');},
  saveRoomSession:(store, record)=>{store.set('session',record);events.push('session-save');return true;},
  savePractice:(store, record, now, leaving)=>{assert.equal(now, record.leftAt);assert.equal(leaving,true);store.set('practice',record);events.push('practice-save');},
  clearRoomSession:store=>{store.delete('session');events.push('clear-session');},
  removeRoomRecovery:store=>store.delete('resume'), readPractice:()=>null, token:'existing-token', PRACTICE_SAVE_KEY:'practice',
  gameLobbyURL:()=> 'https://lobby.test/', location:{assign:url=>events.push(url)}, history:{replaceState(){}},
  presence:{stop(){}}, disposeBidControls:()=>events.push('dispose-bid-controls'), updateUIDraft(){}, restoreDialogFocus:node=>events.push(`focus:${typeof node==='object' ? node.id || 'lobby-link' : node}`),
  roomControl:type=>events.push(type), notify(){}, render(){},
 };
 runInNewContext(main.slice(main.indexOf('function persistRoom()'),main.indexOf('function bindContinuationModal()')),ctx);
 runInNewContext(main.slice(main.indexOf("window.addEventListener('pagehide'"),main.indexOf("window.addEventListener('pageshow'")),ctx);
 const clickNavigation = () => listeners.click({target:{closest:()=>select('[data-lobby-navigation]')},preventDefault(){}});
 return {ctx, events, select, dialog, session, local, clickNavigation, hide:listeners.pagehide};
}

test('safe lobby return sends zero leave frames and retains room recovery credentials', () => {
 const f = departureFixture();
 f.clickNavigation();
 assert.equal(f.ctx.confirmation.id,'lobby-return');
 assert.match(f.ctx.confirmation.message,/座位.*首页继续.*原链接.*退出房间/);
 f.select('#cancel-lobby-return').onclick();
 assert.deepEqual(f.events, ['focus:lobby-link']);
 f.events.length=0;
 f.clickNavigation();
 f.select('#confirm-lobby-return').onclick();
 f.select('#confirm-lobby-return').onclick();
 f.hide();
 assert.deepEqual(f.events, ['focus:lobby-link', 'online-save','session-save','bot','turn','stop','https://lobby.test/','dispose-bid-controls']);
 assert.equal(f.session.get('token'),'existing-token');
 assert.equal(f.session.get('session').me,'p0');
 assert.equal(f.local.get('resume').token,'existing-token');
});

test('practice lobby return saves one departure snapshot and stops local timers before navigation', () => {
 const f = departureFixture(true);
 f.clickNavigation();
 f.select('#confirm-lobby-return').onclick();
 f.hide();
 assert.equal(f.events.filter(event=>event==='practice-save').length,1);
 assert.ok(Number.isFinite(f.local.get('practice').leftAt));
 assert.equal(f.local.get('practice').leftAt, f.session.get('session').leftAt);
 assert.deepEqual(f.events.slice(-5),['bot','turn','stop','https://lobby.test/','dispose-bid-controls']);
 assert.equal(f.ctx.renderedTableKey,null);
});

test('explicit exit and dissolve send their protocol only after confirmation', () => {
 const f = departureFixture();
 f.ctx.requestLeave({currentTarget:f.select('#leave')});
 f.select('#close-room-exit').onclick();
 assert.equal(f.ctx.confirmation,null);
 assert(!f.events.includes('leave'));
 f.ctx.requestLeave({currentTarget:f.select('#leave')});
 f.select('#confirm-room-exit').onclick();
 assert.equal(f.events.filter(event=>event==='leave').length,1);
 assert(!f.local.has('resume'));
 const host=departureFixture();
 host.ctx.requestDissolve({currentTarget:host.select('#room-dissolve')});
 host.select('#cancel-dissolve-room').onclick();
 assert(!host.events.includes('dissolve'));
 host.ctx.requestDissolve({currentTarget:host.select('#room-dissolve')});
 host.select('#confirm-dissolve-room').onclick();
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
  for (const [Component,value] of [[RoomHeading,waiting],[GameToolbar,playing]]) {
   const html=render(Component,value);
   assert.equal(/aria-label="复制房间码" title="复制房间码">C-ABCD2345/.test(html),!practice);
  }
  const menu=render(GameMenu,playing);
  assert.doesNotMatch(menu,/房间 ABCD2345/);
  assert.deepEqual(ids(menu).filter(id=>['invite','leave','room-dissolve'].includes(id)),practice?['leave','room-dissolve']:['invite','leave','room-dissolve']);
  assert.match(menu,/aria-label="退出房间" title="退出房间"/);
  assert.match(menu,/aria-label="玩法规则" title="玩法规则"/);
  assert.match(menu,/<button type="button" id="close-table-menu" aria-label="关闭" title="关闭">×<\/button>/);
  for(const [paused,label] of [[false,'暂停对局'],[true,'继续对局']]) {
   assert.match(render(LobbyOperations,{...waiting,state:{...waiting.state,lifecycle:{paused}}}),new RegExp(`id="room-pause"[^>]*aria-label="${label}" title="${label}"`));
   assert.match(render(GameToolbar,{...playing,state:{...playing.state,lifecycle:{paused}}}),new RegExp(`id="room-pause"[^>]*aria-label="${label}" title="${label}".*?<span class="control-label">${label}</span>`));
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
 const calls = [], nodes = new Map();
 const dialog={close:()=>dialog.onclose()};
 const context = {
  $:id=> {
   if (!nodes.has(id)) nodes.set(id,{isConnected:true,closest:()=>dialog});
   return nodes.get(id);
  },
  continuationMinimized:false, updateUIDraft(){}, updateCountdown(){},
  restoreDialogFocus(){}, layoutSchedule:{request(){}}, roomControl:(type,vote)=>calls.push([type,vote.accept]),
 };
 runInNewContext(main.slice(main.indexOf('function bindContinuationModal()'),main.indexOf('function roomControl(')),context);
 context.bindContinuationModal();
 nodes.get('#continue-minimize').onclick();
 assert.equal(context.continuationMinimized,true);
 assert.deepEqual(calls,[]);
 nodes.get('#continue-resume').onclick();
 assert.equal(context.continuationMinimized,false);
 nodes.get('#continue-no').onclick();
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
   assert.doesNotMatch(render(TableScreen,{...value,handCollapsed:true}),/data-your-turn/);
   assert.match(render(HandTools,{...value,handCollapsed:true}),/id="hand-collapse"[^>]+data-your-turn="true"/);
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
 const events=[],doc={activeElement:null};
 const node=id=>({id,isConnected:true,value:'C-ABCD2345',focus(){doc.activeElement=this;},closest:()=>panel});
 const close=node('close'),input=node('input'),submit=node('submit'),trigger=node('trigger'),cancel=node('cancel'),nickname=node('nickname'),form={},backdrop={};
 const panel={open:true,close:()=>panel.onclose(),contains:n=>[close,input,submit,cancel].includes(n)};
 const map={'#close-join':close,'#room-input':input,'#join-form':form,'#join-menu':trigger,'#cancel-connect':cancel,'#nickname':nickname};
 const joinNickname=node('join-nickname');
 const ctx={$:key=>map[key],document:doc,state:null,busy:false,domestic:false,nickname:'星河',automaticName:false,status:'',joinOpen:false,joinNeedsNickname:false,joinDraft:null,rulesOpen:true,settingsOpen:true,saveName:()=>true,persistName(){},notify(message){ctx.status=message;},
 floatingLayers:{closeOthers:()=>{events.push('close-panels');ctx.settingsOpen=false;}},updateUIDraft:value=>{
   events.push(value);
   if (value.joinNeedsNickname) { map['#join-nickname']=joinNickname; joinNickname.value=value.nickname; }
 },
 launch:host=>events.push(['launch',host]),leaveRoom:()=>events.push('cancel'),restoreDialogFocus:value=>(typeof value==='string'?map[value]:value).focus(),...overrides};
 runInNewContext(main.slice(main.indexOf('function bindJoinModal()'),main.indexOf('function bindRulesModal()')),ctx);
 return {ctx,events,doc,close,input,submit,trigger,cancel,nickname,joinNickname,form,backdrop,panel};
}
test('join dialog returns focus and preserves the draft through native dismissals', () => {
 for(const dismissal of ['close','native']) {
  const f=joinFixture();f.ctx.setJoinOpen(true);
  assert.equal(f.ctx.joinOpen,true);assert.equal(f.ctx.rulesOpen,false);assert.equal(f.ctx.settingsOpen,false);assert.equal(f.doc.activeElement,f.input);
  f.input.value=' a- abcd\t2345 ';f.input.oninput({target:f.input});
  assert.equal(f.input.value,'A-ABCD2345');
  if(dismissal==='close')f.close.onclick();else f.panel.close();
  assert.equal(f.ctx.joinOpen,false);assert.equal(f.ctx.joinDraft,'A-ABCD2345');assert.equal(f.doc.activeElement,f.trigger);
  f.ctx.setJoinOpen(true);assert.equal(f.ctx.joinDraft,'A-ABCD2345');assert.equal(f.doc.activeElement,f.input);
  f.input.value=' a-            abcd            2345 ';
  f.form.onsubmit({preventDefault(){}});assert.deepEqual(f.events.find(Array.isArray),['launch',false]);
  assert.equal(f.input.value,'A-ABCD2345');assert.equal(f.ctx.joinDraft,'A-ABCD2345');
 }
});
test('busy join cannot submit twice and overseas nickname validation preserves the dialog and room draft', () => {
 const f=joinFixture();f.ctx.setJoinOpen(true);f.ctx.busy=true;f.ctx.bindJoinModal();f.form.onsubmit({preventDefault(){}});
 assert.equal(f.events.filter(Array.isArray).length,0);f.close.onclick();assert.equal(f.doc.activeElement,f.cancel);f.cancel.onclick();assert(f.events.includes('cancel'));
 const missing=joinFixture({nickname:'',saveName(){
   if (missing.ctx.nickname.trim()) return true;
   missing.ctx.notify('请先填写昵称。');return false;
 }});
 missing.ctx.setJoinOpen(true);missing.form.onsubmit({preventDefault(){}});
 assert.equal(missing.ctx.joinOpen,true);assert.equal(missing.doc.activeElement,missing.joinNickname);
 assert.equal(missing.ctx.joinDraft,'C-ABCD2345');assert.equal(missing.ctx.status,'请先填写昵称。');
 assert.equal(missing.events.filter(Array.isArray).length,0);
 missing.joinNickname.value='星河';missing.joinNickname.oninput({target:missing.joinNickname});
 assert.equal(missing.nickname.value,'星河');missing.form.onsubmit({preventDefault(){}});
 assert.deepEqual(missing.events.filter(Array.isArray),[['launch',false]]);
});

test('online summary reflects room count and retains current presence status', () => {
 const rooms={},badge={dataset:{}};const ctx={document:{querySelector:s=>s==='#home-room-count'?rooms:badge},onlinePresence:{rooms:[{room:'A'},{room:'B'}],count:3,status:'connected'},icon:()=>'<svg></svg>'};
 runInNewContext(main.slice(main.indexOf('function updateOnlineCount()'),main.indexOf('\nlet tableScene')),ctx);ctx.updateOnlineCount();assert.equal(rooms.textContent,'2');assert.match(badge.innerHTML,/约 3 人在线/);
 ctx.onlinePresence={count:null,status:'unavailable'};ctx.updateOnlineCount();assert.equal(rooms.textContent,'—');assert.match(badge.innerHTML,/连接不可用/);
});

test('portrait source budget gives the scene the majority and keeps one three-tile row', () => {
 const css=postcss.parse(read('src/home-dock.css')); const declarations=(selector, media=null)=>{const r={};css.walkRules(rule=>{if(rule.selector===selector && (media ? rule.parent.type==='atrule' && rule.parent.params===media : rule.parent.type==='root'))rule.walkDecls(d=>r[d.prop]=d.value)});return r;};
 assert.equal(declarations('body[data-screen="home"] .home-screen')['min-height'],'100dvh');
 assert.equal(declarations('body[data-screen="home"] .home-tools').position,'absolute');
 assert.equal(declarations('.lobby-return-header')['z-index'],'12');
 assert.equal(declarations('body[data-screen="home"] .home-directory .home-room-list').position,'absolute');
 assert.equal(declarations('body[data-game-theme="wizard"][data-screen="home"] .home-recovery')['border-left'],'3px solid var(--gold)');
 assert.equal(declarations('.home-recovery-list')['overflow-x'],'auto');
 assert.equal(declarations('body[data-screen="home"] .home-screen .home-scene','(max-width:640px) and (orientation:portrait)').height,'calc(100dvh - 200px)');
 assert.match(read('src/table-scene.js'), /max-width:640px/);
 const menuCSS=postcss.parse(read('src/home-menu.css')),menu={};
 menuCSS.walkRules(rule=>{if(rule.selector==='.menu-options')rule.walkDecls(d=>menu[d.prop]=d.value);});
 assert.equal(menu.display,'grid');assert.equal(menu['grid-template-columns'],'repeat(3, minmax(0, 1fr))');
 assert.doesNotMatch(read('src/home-menu.css'),/menu-choice|menu-join/);
 for(const height of [568,667,740,844,932])for(const safeTop of [0,44])for(const safeBottom of [0,34])for(const busy of [false,true]) {
  // Source budget only, not a browser pixel result: nickname, one action row,
  // recovery, online summary, safe bottom and optional cancel. Header overlays.
  const dock=44+8+80+80+48+12+Math.max(12,safeBottom)+(busy?44:0);
  assert(dock+Math.max(10,safeTop)+54<height);
  assert((height-200)/height>.5);
 }
 assert.doesNotMatch(read('src/home-dock.css'),/\.table\s*\{|\.opponents|\.hand-section|\.lobby-panel|\.lobby-table|\.seats/);
});
