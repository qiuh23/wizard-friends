import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { deriveTableViewModel } from '../src/ui/view-model.ts';
import { DEFAULT_OPTIONS } from '../src/rules-options.js';
import { homeModel, mountUI } from './ui-dom.js';

const room = (phase = 'play', lifecycle = {}) => ({
  ...homeModel, practice:false, me:'a', isHost:true, networkReady:true,
  state:{ phase, turn:0, dealer:1, round:3, maxRounds:5, completedTricks:0, trick:[], lifecycle,
    options:DEFAULT_OPTIONS, turnDeadline:12000, cardsPerRound:3, bids:[0,1,2,3], canBid:true,
    history:[], log:[], legal:['card'], players:[
      {id:'a', name:'星河', won:0, online:true, hand:[{id:'card',kind:'wizard'}]},
      {id:'b', name:'青岚', won:1, bid:1, online:true},
    ] },
});
const vm = model => deriveTableViewModel(model, 2000);

test('projection chooses one freeze reason and keeps the server clock and active seat in sync', () => {
  assert.equal(vm(homeModel).phaseShell, 'home');
  const model = room();
  assert.equal(vm(model).interactionState.canAct, true);
  assert.equal(vm(model).seatStates[0].isActive, true);
  assert.equal(vm(model).seatStates[1].targetState, 'matched');
  assert.equal(vm(model).interactionState.countdown.remainingSeconds, 10);
  assert.equal(vm(model).interactionState.countdown.urgent, true);
  assert.equal(deriveTableViewModel(model, 1999).interactionState.countdown.urgent, false);
  assert.equal(deriveTableViewModel(model, 13000).interactionState.countdown.remainingSeconds, 0);
  model.state.turnDeadline = null;
  assert.equal(vm(model).interactionState.countdown.mode, 'syncing');
  const life = model.state.lifecycle;
  for (const [patch, reason] of [
    [{spectating:true},'spectating'], [{pendingBid:0},'pending-ack'],
    [{},'actor-offline'], [{},'paused'], [{},'continuation-vote'],
    [{networkReady:false},'reconnecting'], [{disconnected:true},'disconnected'],
  ]) {
    if (reason === 'actor-offline') life.reconnecting = true;
    if (reason === 'paused') life.paused = true;
    if (reason === 'continuation-vote') life.continuationVote = {};
    Object.assign(model, patch);
    assert.equal(vm(model).interactionState.freezeReason, reason);
    assert.equal(vm(model).interactionState.canAct, false);
    if (reason !== 'spectating') assert.ok(vm(model).seatStates.every(s => !s.isActive));
  }
});

test('active phases replace controls with offline protection or host resume and preserve inspection', () => {
  const ui = mountUI();
  for (const phase of ['trump','bid','play']) {
    const model = room(phase, {reconnecting:true, reconnectPlayerId:'b', reconnectUntil:20000});
    model.state.players[1].online = false;
    const view = vm(model);
    assert.equal(view.dockMode, 'freeze');
    assert.equal(view.interactionState.countdown.text, '青岚 断线保护 18s');
    assert.equal(view.seatStates[1].isReconnectTarget, true);
    assert.equal(view.seatStates[1].isActive, false);
    ui.renderUI(model);
    assert.ok(ui.find('[data-reconnect-target="true"]'));
    assert.equal(ui.find('#turn-countdown').dataset.countdownMode, 'reconnect');
    assert.equal(ui.find('.hand-section').dataset.handPeek, 'true');
    assert.equal(ui.find('.your-action'), undefined);
    assert.equal(ui.find('#confirm-play'), undefined);
    const paused = {...model, state:{...model.state, lifecycle:{paused:true, remainingMs:1300}}};
    assert.equal(vm(paused).interactionState.countdown.remainingSeconds, 2);
    ui.renderUI(paused);
    assert.ok(ui.find('#inline-resume'));
    assert.ok(ui.find('#banner-resume'));
    assert.equal(ui.find('.your-action'), undefined);
    ui.renderUI({...paused, networkReady:false, status:'临时消息'});
    assert.equal(ui.find('#inline-resume'), undefined);
    assert.ok(ui.find('.lifecycle-banner'));
    assert.equal(ui.find('#notice').textContent, '临时消息');
    assert.equal(ui.find('#turn-countdown').dataset.countdownMode, 'reconnecting-local');
  }
});

test('trick review peeks, results unmount hand tools and finished retains direct navigation without social DOM in cn', () => {
  const ui = mountUI();
  const calls = [];
  for (const phase of ['trickEnd','roundEnd','finished']) {
    const model = {...room(phase), domestic:true, actions:{leave:el=>calls.push(el.id), returnToLobby:el=>calls.push(el.id)}};
    ui.renderUI(model);
    assert.ok(vm(model).seatStates.every(seat => !seat.isActive));
    assert.equal(Boolean(ui.find('.hand-section')), phase === 'trickEnd');
    if (phase === 'trickEnd') assert.equal(ui.find('.hand-section').dataset.handPeek, 'true');
  }
  for (const selector of ['#hand-sort','#hand-expand','.own-badge','#last-trick-toggle','[data-chat-host=""]','[data-rename-host=""]','[data-safety-notice=""]']) {
    assert.equal(ui.find(selector), undefined, selector);
  }
  assert.ok(ui.find('#rematch'));
  for (const id of ['finished-lobby','finished-leave']) ui.dispatch('click',ui.find('#'+id));
  assert.deepEqual(calls, ['finished-lobby','finished-leave']);
  const spectator = {...room('bid'), spectating:true};
  spectator.state.foresightActive = true;
  ui.renderUI(spectator);
  assert.equal(ui.find('#foresight-hands'), undefined);
  assert.equal(ui.find('.hand-section'), undefined);
});

test('controller only runs the lightweight clock while a deadline is live, with the server offset', () => {
  const main = readFileSync('src/main.js','utf8');
  const source = main.slice(main.indexOf('let countdownTimer;'), main.indexOf('function toggleTableMenu()'));
  const ticks = [];
  let now = 0, timer;
  const context = {...room(), pageSuspended:false, serverClockOffset:300, Date:{now:()=>now},
    tickClock:value=>ticks.push(value), setInterval(fn, ms) { assert.equal(ms,250); timer = fn; return 1; },
    clearInterval() {timer = null;}};
  runInNewContext(source,context);
  context.updateCountdown();
  assert.equal(ticks.at(-1),300);
  now = 11700;
  timer();
  assert.equal(ticks.at(-1),12000);
  assert.equal(timer,null);
  context.state = null;
  context.updateCountdown();
  assert.equal(ticks.length,2);
});
