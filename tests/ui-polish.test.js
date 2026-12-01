import test from 'node:test';
import assert from 'node:assert/strict';
import { graphemes, fallbackGraphemes, avatarCharacter, shortName } from '../src/graphemes.js';
import { validateName } from '../src/player-names.js';
import { bidStatus, bidPrompt, bidSummary, forbiddenBid, suitHandCounts } from '../src/bid-status.js';
import { createGame, addPlayer, act, viewFor, spectatorView } from '../src/game.js';
import { DEFAULT_OPTIONS } from '../src/rules-options.js';

test('avatars and shortened names preserve complete emoji and supplementary characters, including fallback',()=>{
  for(const glyph of ['汉','A','🐧','👍🏽','🇨🇳','👨‍👩‍👧‍👦','𠮷','e\u0301','👩🏾‍🚀']) {
    assert.equal(avatarCharacter(glyph+'好友'),glyph);
    assert.equal(shortName(glyph+'好友'),glyph+'好');
    assert.deepEqual(graphemes(glyph+'X'),[glyph,'X']);
    assert.deepEqual(fallbackGraphemes(glyph+'X'),[glyph,'X']);
    assert.equal(validateName(glyph+'好友'),(glyph+'好友').normalize('NFC'));
  }
  assert.deepEqual(fallbackGraphemes('🇨🇳🇺🇸'),['🇨🇳','🇺🇸']);
  for(const unsafe of ['a\u200db','👩\u200dA','\u200d👩','👩\u200d','a\u202eb','a\u200bb','a\nb'])assert.throws(()=>validateName(unsafe));
});

function bidding(mode) {
  const g=createGame();for(let i=0;i<3;i++)addPlayer(g,'p'+i,'玩家'+i);
  act(g,'p0',{type:'start',options:{...DEFAULT_OPTIONS,predictionMode:mode}});
  if(g.phase==='trump')act(g,g.players[g.turn].id,{type:'trump',suit:'blue'});
  return g;
}
test('public prediction follows the current player and clears after submission and phase change',()=>{
  const g=bidding('public'),id=g.players[g.turn].id;
  let view=viewFor(g,id);
  assert.equal(bidStatus(view,id),'waiting');
  assert.equal(view.players.filter(p=>bidStatus(view,p.id)==='waiting').length,1);
  assert.equal(bidPrompt(view,id),'请预测');
  act(g,id,{type:'bid',value:0});view=viewFor(g,id);
  assert.equal(bidStatus(view,id),'submitted');
  assert.equal(bidStatus(view,g.players[g.turn].id),'waiting');
  g.phase='play';assert.equal(bidStatus(viewFor(g,id),id),'');
});
for(const mode of ['hidden','secret'])test(`${mode}: pending/submitted state survives public projections without exposing other bids`,()=>{
  const g=bidding(mode),view=()=>spectatorView(g);
  assert.equal(view().players.filter(p=>bidStatus(view(),p.id)==='waiting').length,3);
  act(g,'p0',{type:'bid',value:1});
  const watcher=view();
  assert.equal(watcher.players[0].bid,null);assert.equal(watcher.players[0].bidSubmitted,true);
  assert.equal(bidStatus(watcher,'p0'),'submitted');assert.equal(bidStatus(watcher,'p1'),'waiting');
  assert.equal(bidPrompt(watcher,''),'等待尚未提交的玩家预测');
  assert.equal(bidStatus({...watcher,lifecycle:{paused:true}},'p1'),'held');
  assert.equal(bidStatus({...watcher,lifecycle:{reconnecting:true}},'p1'),'held');
  assert.equal(bidStatus(watcher,'p1',{connected:false}),'held');
  assert.equal(bidStatus(viewFor(g,'p0'),'p0'),'submitted');
  act(g,'p1',{type:'bid',value:0});act(g,'p2',{type:'bid',value:0});
  assert.equal(g.phase,'play');assert.ok(view().players.every(p=>bidStatus(view(),p.id)===''));
});

test('public bid summary distinguishes deficit, exact and excess; bans only a missing legal last bid', () => {
  const state = { phase:'bid', canBid:true, options:{strict:true}, round:8, cardsPerRound:4,
    players:[{bid:1},{bid:2},{bid:null}], bids:[0,2,3,4] };
  let summary = bidSummary(state);
  assert.equal(summary.label, '已预测 3 / 本轮 4 墩');
  assert.equal(summary.submittedCount, 2);
  assert.equal(summary.deltaText, '还差 1');
  assert.equal(summary.tone, 'under');
  assert.equal(summary.forbiddenText, '不可选 1：加减预估总和不能等于 4');
  assert.equal(summary.ratio, .75);
  for (const patch of [{phase:'play'}, {canBid:false}, {options:{strict:false}},
    {players:[{bid:1},{bid:null},{bid:null}]}, {bids:[0,1,2,3,4]}, {players:[{bid:3},{bid:3},{bid:null}]}]) {
    assert.equal(forbiddenBid({...state,...patch}), null);
  }
  state.players[0].bid = 2;
  summary = bidSummary(state);
  assert.equal(summary.deltaText, '正好持平'); assert.equal(summary.tone, 'exact');
  state.players[0].bid = 4;
  summary = bidSummary(state);
  assert.equal(summary.deltaText, '已超叫 +2'); assert.equal(summary.ratio, 1);
  assert.equal(summary.tone, 'over');
});

test('private prediction summaries never access bid values, even for the viewer', () => {
  for (const mode of ['hidden','secret']) {
    const state = { phase:'bid', canBid:true, options:{strict:true,predictionMode:mode}, round:3,
      players:[true,false,false].map(bidSubmitted => ({bidSubmitted, get bid() { throw Error('read private bid'); }})) };
    assert.deepEqual(bidSummary(state), { mode, public:false, submittedCount:1, totalPlayers:3, cardsPerRound:3,
      label:'已提交 1 / 3 人', deltaText:'', tone:'secret', ratio:1/3, forbidden:null, forbiddenText:'' });
    assert.equal(forbiddenBid(state), null);
    assert.equal(bidSummary({...state,players:[]}).ratio, 0);
  }
});

test('trump counts include only own visible number cards and skip concealed hands entirely', () => {
  const state = { players:[{id:'me',hand:[{kind:'number',suit:'red'},{kind:'number',suit:'red'},{kind:'wizard',suit:'blue'}]},{id:'other'}] };
  assert.deepEqual(suitHandCounts(state,'me'), {blue:0,red:2,green:0,yellow:0});
  assert.equal(suitHandCounts(state,'other'), null);
  assert.equal(suitHandCounts({foresightActive:true,get players(){ throw Error('read concealed hand'); }},'me'), null);
});
