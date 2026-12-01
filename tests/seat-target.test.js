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
 const css=readFileSync(new URL('../src/table-clarity.css',import.meta.url),'utf8');assert.match(css,/\.seat-details \{[\s\S]*?min-width:44px;min-height:44px/);assert.match(css,/data-low-height="true"[^\n]*width:26px/);const theme=readFileSync(new URL('../src/ui/theme.css',import.meta.url),'utf8');assert.match(theme,/^:focus-visible\s*\{\s*outline: 3px solid var\(--ui-focus\);\s*outline-offset: 3px;/m);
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

function renderTable(state, me = 'p2', spectating = false) {
  return renderToStaticMarkup(createElement(TableScreen, { model: {
    state, me, spectating, practice: false, networkReady: true, scoresOpen: false,
    cardTiming: () => ({ enterMs: 1000, collectMs: null }),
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
