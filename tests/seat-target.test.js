import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame, addPlayer, act, viewFor, spectatorView } from '../src/game.js';
import { DEFAULT_OPTIONS } from '../src/rules-options.js';
mkdirSync('.local/component-tests',{recursive:true});
const path=new URL('../.local/component-tests/seat-table.mjs',import.meta.url);
writeFileSync(path,buildSync({entryPoints:['src/ui/table.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].contents);
const {TableScreen}=await import(path.href);
test('each seat exposes one native avatar-and-name button with retained metrics and avatar anchors',()=>{
 const game=createGame();for(let i=0;i<6;i++)addPlayer(game,`p${i}`,`玩家${i}`);
 act(game,'p0',{type:'start',options:DEFAULT_OPTIONS});
 const state=viewFor(game,'p0');
 const html=renderToStaticMarkup(createElement(TableScreen,{model:{state,me:'p0',practice:true,networkReady:true,domestic:true,scoresOpen:false,cardTiming:()=>({enterMs:0,collectMs:null})}}));
 const buttons=[...html.matchAll(/<button[^>]*class="seat-details"[^>]*>.*?<\/button>/g)].map(m=>m[0]);
 assert.equal(buttons.length,6);assert.equal((html.match(/data-player-details=/g)||[]).length,6);
 for(const button of buttons){assert.match(button,/type="button"/);assert.match(button,/aria-controls="table-score-panel"/);assert.match(button,/aria-expanded="false"/);assert.match(button,/<span class="avatar"[^>]*style="--avatar-color:/);assert.match(button,/class="(?:seat-name|own-name)"/);assert.equal((button.match(/<button/g)||[]).length,1);}
 assert.equal((html.match(/class="prediction"/g)||[]).length,5);assert.match(html,/class="own-metrics"/);
 const css=readFileSync(new URL('../src/styles/table-stage.css',import.meta.url),'utf8');assert.match(css,/\.seat-details \{[\s\S]*?min-width:\s*44px;\s*min-height:\s*44px/);assert.match(css,/data-low-height="true"[^}]*width:\s*26px/);const theme=readFileSync(new URL('../src/styles/base.css',import.meta.url),'utf8');assert.match(theme,/^:focus-visible\s*\{\s*outline: 3px solid var\(--ui-focus\);\s*outline-offset: 3px;/m);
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

test('a player at engine index two sees the same absolute number on avatars, plates and played cards', () => {
  const game = tableGame(), state = viewFor(game, 'p2');
  const html = renderTable(state);
  const opponent = seatButton(html, 'p1');
  assert.match(opponent, /class="avatar-seat">2<\/small>/);
  assert.match(opponent, /class="seat-name">2 飞马/);
  assert.match(opponent, /title="飞马座 · 庄家/);
  assert.match(opponent, /class="dealer-badge" aria-hidden="true">庄<\/span>/);
  assert.match(html, /data-play-seat="3" data-player="p1"[^>]*>[\s\S]*?class="played-name">2 飞马/);
  assert.match(seatButton(html, 'p2'), /class="avatar-seat">3<\/small>/);
  assert.match(html, /data-play-seat="0" data-player="p2"[^>]*>[\s\S]*?class="played-name">3 你/);
  assert.match(html, /等 2 飞马/);
  state.dealer = 2;
  assert.match(seatButton(renderTable(state), 'p2'), /title="云舒 · 你 · 庄家/);
});

test('table HUD styles only the target values disclosed to the current player or spectator', () => {
  const game = tableGame();
  const views = [
    ['public', 'play', 'over', 'matched'],
    ['hidden', 'bid', 'unknown', 'unknown'],
    ['hidden', 'play', 'over', 'matched'],
    ['secret', 'play', 'unknown', 'matched'],
    ['secret', 'trickEnd', 'unknown', 'matched'],
    ['secret', 'roundEnd', 'over', 'success'],
  ];
  for (const [predictionMode, phase, opponent, own] of views) {
    game.options.predictionMode = predictionMode;
    game.phase = phase;
    const html = renderTable(viewFor(game, 'p2'));
    const seat = seatButton(html, 'p1');
    assert.ok(seat.includes(`class="seat-plate" data-target-state="${opponent}"`), `${predictionMode}/${phase}`);
    assert.match(html, new RegExp(`class="own-status[^"]*"[^>]*data-target-state="${own}"`));
    const spectator = renderTable(spectatorView(game), '', true);
    assert.match(seatButton(spectator, 'p1'), new RegExp(`class="seat-plate" data-target-state="${opponent}"`));
    assert.doesNotMatch(spectator, /class="own-status/);
    if (opponent === 'unknown') {
      assert.match(seat, /预测已锁定，未公开/);
      for (const output of [html, spectator]) {
        assert.ok([...output.matchAll(/class="seat-plate" data-target-state="([^"]+)"/g)].every(([, state]) => state === 'unknown'));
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
  assert.match(html,/已预测 3 \/ 本轮 4 墩/); assert.match(html,/还差 1/); assert.match(html,/--bid-ratio:75%/);
  assert.match(html,/class="bid-options" data-bid-scope="\d+:bid"/);
  const waiting = renderTable(viewFor(game,'p1'),'p1');
  assert.match(waiting,/已预测 3 \/ 本轮 4 墩/);
  assert.doesNotMatch(waiting,/class="bid-workbench"|data-bid-forbidden/);
  html = renderTable(viewFor(game,'p2'),'p2',false,{pendingBid:0});
  assert.ok(bids(html).every(b=>b.includes('disabled=""')));
  assert.match(bids(html)[0],/data-submitting="true"/);
  for (const mode of ['hidden','secret']) {
    game.options.predictionMode = mode;
    for (const id of ['p2','p1','']) {
      const state = id ? viewFor(game,id) : spectatorView(game);
      const output = renderTable(state,id,!id);
      const summary = output.split('class="bid-summary"')[1].split(/class="bid-workbench"|<\/section>/)[0];
      assert.match(summary,/已提交 3 \/ 4 人/);
      assert.doesNotMatch(summary,/已预测|本轮|还差|持平|超叫|不可选|bid-forbidden|bid-summary-delta/);
      assert.doesNotMatch(output,/data-bid-forbidden/);
      assert.equal(output.includes('class="bid-workbench"'),id === 'p2');
    }
  }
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

test('hand confirmation follows selection, pending and collapse; suit separators follow the active sort', () => {
  const game = tableGame(); game.turn = 2;
  game.players[2].hand = [{id:'blue-3',kind:'number',suit:'blue',rank:3},{id:'red-5',kind:'number',suit:'red',rank:5}];
  const view = viewFor(game,'p2');
  const render = patch => renderTable(view,'p2',false,{handSort:'suit',...patch});
  assert.match(render({}),/>选择出牌<\/button>/);
  assert.match(render({selectedCard:'red-5'}),/>打出 红 5<\/button>/);
  assert.match(render({selectedCard:'red-5',pendingPlay:true}),/>正在提交…<\/button>/);
  assert.doesNotMatch(render({handCollapsed:true,selectedCard:'red-5'}),/id="confirm-play"|class="play-confirm"/);
  assert.equal((render({}).match(/data-suit-break="true"/g)||[]).length,1);
  assert.doesNotMatch(render({handSort:'rank'}),/data-suit-break/);
});

test('last trick is available to spectators; ordinary settlement keeps its outcome class and all signed deltas', () => {
  const game = tableGame();
  const view = spectatorView(game);
  assert.doesNotMatch(renderTable(view,'',true),/id="last-trick-toggle"/);
  game.completedTricks = 1; game.playedCards = game.players.map((p,player)=>({player,card:{kind:'number',id:'red-'+(player+1),suit:'red',rank:player+1}}));
  const html = renderTable(spectatorView(game),'',true,{lastTrickOpen:true});
  assert.match(html,/id="last-trick-toggle"[^>]*aria-expanded="true"/);
  assert.match(html,/id="last-trick-toggle"[^>]*>[\s\S]*?<span class="control-label">上墩<\/span><\/button>/);
  assert.match(html,/id="last-trick-panel" class="last-trick-panel" aria-labelledby=/);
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
