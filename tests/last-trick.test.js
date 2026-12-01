import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, addPlayer, act, viewFor, spectatorView } from '../src/game.js';
import { parseLastTrick } from '../src/last-trick.js';

const number = (suit, rank) => ({id:`${suit}-${rank}`,kind:'number',suit,rank});
function gameWithTrick(count) {
  const game = createGame();
  Object.assign(game, {phase:'lobby',completedTricks:0,round:3,cardsPerRound:3,turn:count-1,maxRounds:6});
  for (let i=0; i<count; i++) {
    addPlayer(game,`p${i}`,`玩家${i}`);
    Object.assign(game.players[i],{hand:[number('red',i+1),number('blue',i+1)],bid:0});
  }
  game.phase = 'play';
  for (let i=0;i<count;i++) {
    const seat = game.players[game.turn];
    act(game,seat.id,{type:'play',card:seat.hand[0].id});
  }
  return game;
}

test('public event sequence reconstructs 3–6 seat tricks for either viewing role', () => {
  for (const count of [3,4,5,6]) {
    const game = gameWithTrick(count);
    for (const view of [viewFor(game,'p0'),spectatorView(game)]) {
      view.events.reverse();
      view.playedCards = [];
      const last = parseLastTrick(view, view.spectator ? '' : 'p0');
      assert.equal(last.round,3); assert.equal(last.trickNumber,1);
      assert.equal(last.trump,null); assert.equal(last.leadSuit,'red'); assert.equal(last.deckMode,'standard');
      assert.match(last.reason,/首攻红色/);
      assert.equal(last.winnerIndex,count-1); assert.equal(last.winnerName,`玩家${count-1}`);
      for (const [i, play] of last.plays.entries()) {
        const seat = (count-1+i)%count;
        assert.equal(play.player,seat); assert.equal(play.playerId,`p${seat}`);
        assert.equal(play.order,i+1); assert.equal(play.card.rank,seat+1);
        assert.equal(play.isLead,i===0); assert.equal(play.isWinner,i===0); assert.ok(play.color);
      }
      assert.match(last.plays[1].shortName, view.spectator ? /玩家/ : /你/);
    }
  }
});

test('current round and trick delimit both the event window and fallback ledger slice', () => {
  const view = spectatorView(gameWithTrick(3));
  const ledger = view.playedCards;
  const target = ledger.map(({player,card}) => ({player,card:{...card,suit:'blue',id:'blue-'+card.rank}}));
  Object.assign(view,{completedTricks:2,playedCards:[...ledger,...target,ledger[0]],
    events:[{type:'play',seq:8,round:2,trick:2,...ledger[0]},{type:'play',seq:9,round:3,trick:1,...ledger[1]}]});
  assert.deepEqual(parseLastTrick(view).plays.map(p=>p.card),target.map(p=>p.card));
  const wizard = {id:'wizard-0',kind:'wizard'};
  view.events.push({type:'play',seq:10,round:3,trick:2,...target[1],card:wizard});
  assert.deepEqual(parseLastTrick(view).plays.map(p=>p.card),[target[0].card,wizard,target[2].card]);
  assert.equal(parseLastTrick(view).winnerIndex,target[1].player);
  view.events.push({type:'trickEnd',seq:11,round:3,completedTricks:2,winner:2});
  assert.equal(parseLastTrick(view).winnerIndex,2);
  for (const state of [null,{}, {...view,completedTricks:0},{...view,completedTricks:1.5},{...view,players:[]},
    {...view,round:4,playedCards:[]},{...view,events:[],playedCards:[null]}]) assert.equal(parseLastTrick(state),null);
});

test('ledger-only hands use engine lead, trump, wizard and mono rules', () => {
  const state = viewFor(gameWithTrick(3),'p2');
  const check = (cards, deckMode, trump, lead, winner, reason) => {
    const result = parseLastTrick({...state,events:[],trump,options:{deckMode},playedCards:cards.map((card, player)=>({card,player}))});
    assert.equal(result.winnerIndex,winner); assert.equal(result.leadSuit,lead); assert.match(result.reason,reason);
  };
  check([number('red',4),number('green',8),number('green',2)],'standard','green','red',1,/主牌/);
  check([number('red',4),number('green',8),number('blue',8)],'mono',null,null,1,/同点数/);
  check([{kind:'wizard'},{kind:'wizard'},number('green',8)],'standard','green',null,0,/最先打出的巫师/);
  check([{kind:'jester'},number('yellow',5),number('red',9)],'standard',null,'yellow',1,/首攻黄色/);
});
