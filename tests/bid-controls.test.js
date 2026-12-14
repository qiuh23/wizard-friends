import test from 'node:test';
import assert from 'node:assert/strict';
import { mountUI, homeModel } from './ui-dom.js';
import { DEFAULT_OPTIONS } from '../src/rules-options.js';

function bidding(size, forbidden) {
  const ui = mountUI();
  const submitted = [];
  const state = {
    round: size, maxRounds: 20, cardsPerRound: size, phase: 'bid', canBid: true, turn: 0,
    options: { ...DEFAULT_OPTIONS, strict: true }, history: [], log: [], trick: [], legal: [],
    bids: Array.from({ length: size + 1 }, (_, i) => i).filter(n => n !== forbidden),
    players: [
      { id: 'me', name: '星河', online: true, won: 0, hand: [], bid: null },
      { id: 'other', name: '青云', online: true, won: 0, bid: size - forbidden },
    ],
  };
  const render = () => ui.renderUI({ ...homeModel, state, me: 'me', practice: true,
    actions: { submitBid: value => submitted.push(value) } });
  render();
  return { ...ui, state, submitted, render };
}

test('round eight fits nine direct choices and preserves the forbidden value', () => {
  const ui = bidding(8, 2);
  assert.equal(ui.find('.bid-direct').children.length, 9);
  assert.equal(ui.find('[data-bid="2"]').getAttribute('disabled'), '');
  ui.dispatch('click', ui.find('[data-bid="8"]'));
  ui.render();
  assert.deepEqual(ui.submitted, []);
  assert.equal(ui.find('[data-bid="8"]').getAttribute('aria-pressed'), 'true');
  ui.dispatch('click', ui.find('#confirm-bid'));
  assert.deepEqual(ui.submitted, [8]);
});

test('rounds nine and twenty start on the smallest legal draft and skip forbidden values in either direction', async () => {
  for (const size of [9, 20]) {
    const ui = bidding(size, 1);
    assert.ok(ui.find('[data-bid-quick="' + size + '"]'));
    assert.equal(ui.find('.bid-commit').getAttribute('data-bid-commit'), '0');
    ui.dispatch('click', ui.find('[aria-label="增加一墩"]'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ui.find('.bid-commit').getAttribute('data-bid-commit'), '2');
    ui.dispatch('keydown', ui.find('.bid-commit'), { key: 'ArrowLeft' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ui.find('.bid-commit').getAttribute('data-bid-commit'), '0');
    ui.dispatch('click', ui.find('.bid-commit'));
    assert.deepEqual(ui.submitted, [0]);
  }
  const ui = bidding(9, 0);
  assert.equal(ui.find('.bid-commit').getAttribute('data-bid-commit'), '1');
});

test('waiting for a public or secret bid leaves the lower dock free', () => {
  const ui = bidding(9, 2);
  ui.state.canBid = false;
  ui.state.turn = 1;
  for (const predictionMode of ['public', 'hidden', 'secret']) {
    ui.state.options.predictionMode = predictionMode;
    ui.render();
    assert.ok(ui.find('.bid-wait-pill'));
    assert.equal(ui.find('.action-panel'), undefined);
    assert.equal(ui.find('.own-badge'), undefined);
    assert.equal(ui.find('.hand-section').getAttribute('data-hand-peek'), 'true');
  }
});

test('draft shortcuts and keyboard navigation only submit through the shared commit button', () => {
  for (const size of [8,9,20]) {
    const ui = bidding(size, 1);
    const first = ui.find(size === 8 ? '[data-bid="0"]' : '[data-bid-quick="0"]');
    ui.dispatch('keydown',first,{key:'ArrowRight'});
    ui.render();
    assert.equal(ui.find('#confirm-bid').dataset.bidCommit,'2');
    ui.dispatch('click',ui.find(size === 8 ? '[data-bid="8"]' : `[data-bid-quick="${size}"]`));
    ui.render();
    assert.deepEqual(ui.submitted,[]);
    assert.equal(ui.find('#confirm-bid').dataset.bidCommit,String(size));
    ui.state.bids = [0,2];
    ui.render();
    ui.dispatch('click',ui.find('#confirm-bid'));
    assert.deepEqual(ui.submitted,[0]);
  }
});

test('trump selection needs confirmation and resets on a fresh round', () => {
  const ui = mountUI(), submitted = [];
  const model = {...homeModel, me:'me', practice:true, actions:{submitTrump:suit=>submitted.push(suit)},
    state:{phase:'trump',round:2,options:DEFAULT_OPTIONS,trick:[],history:[],log:[],turn:0,
      players:[{id:'me',name:'星河',online:true,hand:[]}]}};
  ui.renderUI(model);
  assert.equal(ui.find('#confirm-trump').getAttribute('disabled'),'');
  ui.dispatch('click',ui.find('[data-trump="blue"]'));
  ui.renderUI({...model});
  assert.equal(ui.find('[data-trump="blue"]').getAttribute('aria-pressed'),'true');
  assert.deepEqual(submitted,[]);
  ui.dispatch('click',ui.find('#confirm-trump'));
  assert.deepEqual(submitted,['blue']);
  ui.renderUI({...model,state:{...model.state,round:3}});
  assert.equal(ui.find('#confirm-trump').getAttribute('disabled'),'');
});
