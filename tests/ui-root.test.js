import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { mountUI, homeModel } from './ui-dom.js';
import { DEFAULT_OPTIONS, normalizeOptions, RULE_CHOICES } from '../src/rules-options.js';

test('rapid host edits survive earlier state snapshots and start uses the latest draft', () => {
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const sent = [];
  const context = {
    state: { phase: 'lobby', options: DEFAULT_OPTIONS }, isHost: true,
    ruleDraft: null, pendingRuleSync: [], normalizeOptions, RULE_CHOICES,
    updateUIDraft() {}, send(action) { sent.push(action); return true; },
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

test('React preserves page identity within a screen and replaces it at screen transitions', () => {
  assert.doesNotMatch(readFileSync(new URL('../src/ui/root.tsx', import.meta.url), 'utf8'), /renderEpoch/);
  const { renderUI, find, document } = mountUI();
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
  const lobby = { ...homeModel, state: lobbyState, practice: true, isHost: true, me: 'p0' };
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
  const game = { ...lobby, state, scoresOpen: true, spectating: true };
  renderUI(game);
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
