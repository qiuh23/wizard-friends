import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame, addPlayer, act, viewFor, spectatorView } from '../src/game.js';
import { mountUI, homeModel } from './ui-dom.js';
import { DEFAULT_OPTIONS } from '../src/rules-options.js';
mkdirSync('.local/component-tests',{recursive:true});
const path=new URL('../.local/component-tests/seat-table.mjs',import.meta.url);
writeFileSync(path,buildSync({stdin:{contents:'export * from "./src/ui/table.tsx"; export {GameToolbar} from "./src/ui/chrome.tsx";',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].contents);
const {TableScreen, GameToolbar}=await import(path.href);
test('each occupied seat exposes one accessible button and preserves avatar anchors', () => {
  const game = createGame();
  for (let i = 0; i < 6; i++) addPlayer(game, 'p' + i, '玩家' + i);
  act(game, 'p0', { type: 'start', options: DEFAULT_OPTIONS });
  game.phase = 'play';
  const html = renderTable(viewFor(game, 'p0'), 'p0');
  assert.equal((html.match(/class="seat-details"/g) || []).length, 5);
  assert.equal((html.match(/class="own-badge"/g) || []).length, 1);
  assert.equal((html.match(/data-player-details=/g) || []).length, 6);
  for (const player of game.players) {
    const button = seatButton(html, player.id);
    assert.match(button, /type="button"/);
    assert.match(button, /aria-controls="table-score-panel"/);
    assert.match(button, /aria-expanded="false"/);
    assert.match(button, /<span class="avatar"[^>]*style="--avatar-color:/);
    assert.match(button, /class="prediction"/);
    assert.equal((button.match(/<button/g) || []).length, 1);
  }
  assert.match(seatButton(html, 'p0'), /aria-label="你，实赢 0，预测 未提交，查看总分榜"/);
  const css = readFileSync(new URL('../src/styles/table-stage.css', import.meta.url), 'utf8');
  assert.match(css, /\.seat-details::after \{[^}]*inset: -11px 0/);
  assert.match(css, /\.opponents:is\(\[data-count="5"\], \[data-count="6"\]\) \.player \{ height: 24px; \}/);
  assert.match(css, /:is\(\.seat-details, \.own-badge\) \.avatar \{[^}]*width: 20px/);
  const theme = readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  assert.match(theme, /^:focus-visible\s*\{\s*outline: 3px solid var\(--ui-focus\);\s*outline-offset: 3px;/m);
});

function tableGame() {
  const game = createGame();
  for (const [index, name] of ['青山客', '飞马座', '云舒', '星河'].entries()) addPlayer(game, `p${index}`, name);
  act(game, 'p0', { type: 'start', options: DEFAULT_OPTIONS }, () => .5);
  Object.assign(game, { phase: 'play', turn: 1, dealer: 1, trick: [
    { player: 1, card: { id: 'red-5', kind: 'number', suit: 'red', rank: 5 } },
    { player: 2, card: { id: 'blue-3', kind: 'number', suit: 'blue', rank: 3 } },
  ] });
  for (const [index, player] of game.players.entries()) {
    player.bid = [1, 0, 0, 1][index];
    player.won = [0, 1, 0, 1][index];
  }
  return game;
}

function renderTable(state, me = 'p2', spectating = false, patch = {}) {
  return renderToStaticMarkup(createElement(TableScreen, { model: {
    state, me, spectating, practice: false, networkReady: true, scoresOpen: false,
    cardTiming: () => ({ enterMs: 1000, collectMs: null }), ...patch,
  } }));
}

const seatButton = (html, id) => html.match(new RegExp(`<button[^>]*data-player-details="${id}"[^>]*>[\\s\\S]*?</button>`))?.[0];

test('compact seats keep absolute player identity and played cards keep their relative positions', () => {
  const game = tableGame(), state = viewFor(game, 'p2');
  const html = renderTable(state);
  const opponent = seatButton(html, 'p1');
  assert.match(opponent, /class="seat-name" title="飞马座">飞马/);
  assert.match(opponent, /title="飞马座 · 庄家 · 本墩首攻"/);
  assert.match(opponent, /class="dealer-badge" aria-hidden="true">庄<\/span>/);
  assert.match(opponent, /class="lead-badge" aria-hidden="true">先<\/span>/);
  assert.match(opponent, /--avatar-color:#eeb9a4/);
  assert.match(html, /data-seat="3" data-player="p1"/);
  assert.match(html, /aria-label="飞马座：红 5[^"]*" data-card-id="red-5" data-play-seat="3" data-player="p1"[^>]*>[\s\S]*?class="played-name">2 飞马/);
  assert.match(seatButton(html, 'p2'), /class="own-badge"[^>]*aria-label="你，实赢 0，预测 0/);
  assert.match(html, /data-play-seat="0" data-player="p2"[^>]*>[\s\S]*?class="played-name">3 你/);
  assert.doesNotMatch(html, /avatar-seat|own-status|own-metrics/);
});

test('table HUD styles only the target values disclosed to the current player or spectator', () => {
  const game = tableGame();
  const views = [
    ['public', 'play', 'over', 'matched'],
    ['public', 'bid', 'pending', null],
    ['secret', 'bid', 'pending', null],
    ['hidden', 'bid', 'pending', null],
    ['hidden', 'play', 'over', 'matched'],
    ['secret', 'play', 'pending', 'matched'],
    ['secret', 'trickEnd', 'pending', 'matched'],
    ['secret', 'roundEnd', 'over', null],
  ];
  for (const [predictionMode, phase, opponent, own] of views) {
    game.options.predictionMode = predictionMode;
    game.phase = phase;
    const html = renderTable(viewFor(game, 'p2'));
    const seat = seatButton(html, 'p1');
    assert.match(seat, new RegExp('class="prediction" data-target-state="' + opponent + '"'), predictionMode + '/' + phase);
    if (own) assert.match(seatButton(html, 'p2'), new RegExp('class="own-badge"[^>]*data-target-state="' + own + '"'));
    else assert.equal(seatButton(html, 'p2'), undefined);
    const spectator = renderTable(spectatorView(game), '', true);
    assert.match(seatButton(spectator, 'p1'), new RegExp('class="prediction" data-target-state="' + opponent + '"'));
    assert.doesNotMatch(spectator, /class="own-badge"/);
    if (opponent === 'pending' && predictionMode !== 'public') {
      for (const output of [html, spectator]) {
        const hidden = seatButton(output, 'p1');
        assert.match(hidden, /aria-label="实赢 1，预测 已锁定">1\/—/);
        assert.doesNotMatch(hidden, /预测 0|data-target-state="over"/);
      }
    }
  }
});

test('bid workbench renders every position, accessible forbidden reason and only a submission count in private modes', () => {
  const game = tableGame();
  game.phase = 'bid'; game.turn = 2; game.cardsPerRound = 4; game.options.strict = true;
  game.players.forEach((p,i) => { p.bid = [0,2,null,1][i]; });
  let html = renderTable(viewFor(game,'p2'));
  const bids = html => [...html.matchAll(/<button[^>]+class="bid"[^>]*>/g)].map(m => m[0]);
  assert.deepEqual(bids(html).map(b => +b.match(/data-bid="(\d+)"/)[1]),[0,1,2,3,4]);
  assert.match(bids(html)[1],/disabled=""/);
  assert.match(bids(html)[1],/data-bid-forbidden="true"/);
  assert.match(bids(html)[1],/aria-disabled="true"/);
  assert.match(bids(html)[1],/aria-label="不可选 1：加减预估总和不能等于 4"/);
  assert.match(html, /已叫 3\/4 · 还差 1 · 禁选 1：总和不能等于 4/);
  assert.match(html, /class="bid-options bid-direct"/);
  assert.doesNotMatch(html, /bid-progress-track|bid-summary-delta/);
  const waiting = renderTable(viewFor(game, 'p1'), 'p1');
  assert.match(waiting, /bid-wait-pill" role="status" data-freeze-reason="waiting-others">等云舒叫墩 · 已叫 3\/4/);
  assert.doesNotMatch(waiting, /class="bid-options|data-bid-forbidden/);
  html = renderTable(viewFor(game, 'p2'), 'p2', false, { pendingBid: 0 });
  assert.ok(bids(html).every(button => button.includes('disabled=""')));
  assert.match(html, /正在提交…/);
  assert.match(html, /class="bid-options bid-direct"[^>]*aria-busy="true"/);
  for (const mode of ['hidden', 'secret']) {
    game.options.predictionMode = mode;
    for (const id of ['p2', 'p1', '']) {
      const state = id ? viewFor(game, id) : spectatorView(game);
      const output = renderTable(state, id, !id);
      assert.match(output, id === 'p2' ? /已交 3\/4 人/ : id ? /等待预估 · 已交 3\/4/ : /class="opponents"/);
      assert.doesNotMatch(output, /等云舒叫墩|禁选|data-bid-forbidden|bid-progress-track/);
      assert.equal(output.includes('class="bid-options bid-direct"'), id === 'p2');
    }
  }
});

test('rounds 1–8 show direct draft choices and rounds 9–20 use a legal range stepper', () => {
  const game = tableGame();
  game.phase = 'bid'; game.turn = 2;
  game.players.forEach((p, i) => { p.bid = [0, 2, null, 1][i]; });
  for (let round = 1; round <= 20; round++) {
    game.round = game.cardsPerRound = round;
    const output = renderTable(viewFor(game, 'p2'));
    const direct = [...output.matchAll(/class="bid" data-bid="(\d+)"/g)].map(match => Number(match[1]));
    assert.deepEqual(direct, Array.from({ length: round <= 8 ? round + 1 : 0 }, (_, bid) => bid), 'round ' + round);
    assert.match(output, round <= 8 ? /class="bid-options bid-direct"/ : /class="bid-options bid-stepper"/);
    assert.match(output, /id="confirm-bid" class="primary bid-commit"/);
  }
  const css = readFileSync(new URL('../src/styles/hand-actions.css', import.meta.url), 'utf8');
  assert.match(css, /\.bid-options, \.trump-options \{[^}]*flex-wrap: wrap/);

  const ui = mountUI(), submitted = [];
  game.round = game.cardsPerRound = 9;
  const state = { ...viewFor(game, 'p2'), bids: [0, 1, 2, 3, 4, 5, 6, 7, 9] };
  const model = { ...homeModel, state, me: 'p2', networkReady: true, actions: { submitBid: bid => submitted.push(bid) } };
  const decrease = () => ui.find('[aria-label="减少一墩"]');
  const increase = () => ui.find('[aria-label="增加一墩"]');
  const commit = () => ui.find('.bid-commit');
  const click = button => { assert.ok(!button.disabled); ui.dispatch('click', button); ui.renderUI(model); };
  ui.renderUI(model);
  assert.equal(decrease().getAttribute('disabled'), '');
  for (let step = 0; step < 8; step++) click(increase());
  assert.equal(commit().dataset.bidCommit, '9');
  assert.equal(increase().getAttribute('disabled'), '');
  assert.deepEqual(submitted, []);
  assert.equal(ui.dispatch('keydown', decrease(), { key: 'Enter' }).defaultPrevented, undefined);
  click(decrease());
  assert.equal(commit().dataset.bidCommit, '7');
  commit().focus();
  const arrow = ui.dispatch('keydown', commit(), { key: 'ArrowRight' });
  assert.equal(arrow.defaultPrevented, true);
  assert.equal(ui.document.activeElement, commit());
  ui.renderUI(model);
  click(commit());
  assert.deepEqual(submitted, [9]);
  ui.renderUI({ ...model, pendingBid: 9 });
  for (const control of [decrease(), increase(), commit()]) assert.equal(control.getAttribute('disabled'), '');
});

test('trump renders visible suit counts, conceals foresight counts and locks all chips after submission', () => {
  const game = tableGame(); game.phase = 'trump'; game.turn = 2;
  game.players[2].hand = [{kind:'number',suit:'red',rank:3,id:'red-3'},{kind:'wizard',id:'wizard-0'}];
  const permitted = viewFor(game,'p2');
  const html = renderTable(permitted,'p2',false,{pendingTrump:'red'});
  assert.match(html,/选择红色为主牌，手牌 1 张/);
  assert.equal((html.match(/class="suit-hand-count"/g)||[]).length,4);
  for (const tag of html.matchAll(/<button[^>]+data-trump=[^>]+>/g)) assert.match(tag[0],/disabled=""/);
  game.options.foresight = true;
  const concealed = renderTable(viewFor(game,'p2')).split('class="trump-options"')[1].split('</section>')[0];
  assert.doesNotMatch(concealed,/张|suit-hand-count/);
  assert.match(concealed,/红色<\/button>/);
});

test('confirmation stays hidden until a legal selection and the hand peeks only while waiting', () => {
  const game = tableGame(); game.turn = 2; game.trick = [];
  game.players[2].hand = [{id:'blue-3',kind:'number',suit:'blue',rank:3},{id:'red-5',kind:'number',suit:'red',rank:5}];
  const view = viewFor(game, 'p2');
  const render = (patch, state = view) => renderTable(state, 'p2', false, { handSort:'suit', ...patch });
  assert.doesNotMatch(render({}), /id="confirm-play"|class="play-confirm"/);
  assert.match(render({ selectedCard:'red-5' }), />打出 红 5<\/button>/);
  assert.match(render({ selectedCard:'red-5', pendingPlay:true }), /id="confirm-play"[^>]*disabled="">正在提交…<\/button>/);
  assert.match(render({ selectedCard:'blue-3' }, { ...view, legal:['red-5'] }), /class="play-block-reason" role="status"/);
  assert.equal((render({}).match(/data-suit-break="true"/g) || []).length, 1);
  assert.doesNotMatch(render({ handSort:'rank' }), /data-suit-break/);
  assert.match(render({}), /data-hand-peek="false"/);
  game.turn = 1;
  const waiting = viewFor(game, 'p2');
  assert.match(render({}, waiting), /class="hand-section [^"]*is-peeking"[^>]*data-hand-peek="true"/);
  assert.match(render({}, { ...waiting, phase:'trickEnd' }), /data-hand-peek="true"/);
  assert.match(render({}, { ...waiting, phase:'bid', canBid:false }), /data-hand-peek="true"/);
  assert.doesNotMatch(render({}, { ...waiting, foresightActive:true }), /data-hand-peek|data-card="/);
  for (const patch of [{ handPeekOpen:true }, { handExpanded:true }]) {
    assert.match(render(patch, waiting), /data-hand-peek="false"/);
  }
  assert.doesNotMatch(render({}, waiting), /hand-count|hand-collapse|selected-preview/);
  const css = readFileSync(new URL('../src/styles/hand-actions.css', import.meta.url), 'utf8');
  assert.match(css, /\.hand-section\.is-peeking:not\(\.expanded\) \{[^}]*translateY\(calc\(100% - 36px\)\)/);
});

test('last trick is available to spectators; ordinary settlement keeps its outcome class and all signed deltas', () => {
  const game = tableGame();
  const toolbar = (state, lastTrickOpen = false) => renderToStaticMarkup(createElement(GameToolbar, {
    model: { state, me:'', spectating:true, lastTrickOpen },
  }));
  assert.doesNotMatch(toolbar(spectatorView(game)), /id="last-trick-toggle"/);
  game.completedTricks = 1; game.playedCards = game.players.map((p,player)=>({player,card:{kind:'number',id:'red-'+(player+1),suit:'red',rank:player+1}}));
  const spectator = spectatorView(game);
  const html = renderTable(spectator, '', true, { lastTrickOpen:true });
  assert.match(toolbar(spectator, true), /id="last-trick-toggle"[^>]*aria-expanded="true"[^>]*aria-controls="last-trick-panel"[^>]*aria-label="回看上一墩"/);
  assert.match(toolbar(spectator), /id="last-trick-toggle"[^>]*aria-expanded="false"/);
  assert.match(renderTable(spectator, '', true), /id="last-trick-panel"[^>]*hidden=""/);
  assert.match(html, /id="last-trick-panel" class="last-trick-panel" aria-labelledby="last-trick-title"/);
  assert.doesNotMatch(html, /last-trick-anchor|id="last-trick-toggle"/);
  assert.equal((html.match(/class="last-trick-order"/g)||[]).length,4);
  assert.match(html,/<div class="last-trick-footer"><b>星河 赢得本墩<\/b><small>[^<]+<\/small><\/div>/);
  assert.doesNotMatch(html,/<footer class="last-trick-footer"/);
  game.phase = 'roundEnd';
  game.history = [{round:game.round,result:game.players.map((p,i)=>({id:p.id,bid:0,won:i%2,delta:i%2?-10:20,total:20}))}];
  for (const id of ['p2','p3']) {
    const result = renderTable(viewFor(game,id),id);
    assert.match(result,id === 'p2' ? /class="table-result result-hit"/ : /class="table-result result-miss"/);
    assert.match(result,/data-has-deltas="true"/);
    const chips = result.split('class="round-delta-chips"')[1].split('</div>')[0];
    assert.equal((chips.match(/class="round-delta-dot"/g)||[]).length,4);
    assert.equal((chips.match(/class="round-delta-val positive">\+20/g)||[]).length,2);
    assert.equal((chips.match(/class="round-delta-val negative">-10/g)||[]).length,2);
  }
});
