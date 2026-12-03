import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTrumpDisplay, trumpPresentation, TrumpReveal, TRUMP_REVEAL_MS, trumpRevealGeometry } from '../src/trump-display.js';

test('lead suit updates preserve the trump island and the focused reveal button', t => {
  class Element {
    children = [];
    dataset = {};
    style = { setProperty() {} };
    constructor(tag) { this.tagName = tag.toUpperCase(); }
    setAttribute(name, value) { this[name] = value; }
    append(child) { child.parent = this; this.children.push(child); }
    remove() {
      if (document.activeElement === this || this.children.includes(document.activeElement)) {
        document.activeElement = null;
      }
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
    }
    querySelector(selector) {
      return this.children.find(child => `.${child.className}` === selector) ?? null;
    }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { createElement: tag => new Element(tag), activeElement: null };
  t.after(() => previous ? Object.defineProperty(globalThis, 'document', previous) : delete globalThis.document);
  const table = new Element('section');
  const root = new Element('div');
  root.className = 'trump-display';
  table.append(root);
  const state = { phase: 'play', trump: 'blue', reveal: { kind: 'number', suit: 'blue', rank: 9 }, trick: [] };
  renderTrumpDisplay(table, state);
  const button = root.querySelector('.table-trump');
  assert.equal(button.tagName, 'BUTTON');
  document.activeElement = button;

  state.trick = [{ card: { kind: 'number', suit: 'red', rank: 2 } }];
  renderTrumpDisplay(table, state);
  const lead = root.querySelector('.table-lead-suit');
  assert.match(lead['aria-label'], /红/);
  state.trick[0].card.suit = 'green';
  renderTrumpDisplay(table, state);
  assert.equal(root.querySelector('.table-lead-suit'), lead);
  assert.match(lead['aria-label'], /绿/);
  renderTrumpDisplay(table, { ...state, trick: [] });
  assert.equal(root.querySelector('.table-lead-suit'), null);
  assert.equal(table.querySelector('.trump-display'), root);
  assert.equal(root.querySelector('.table-trump'), button);
  assert.equal(document.activeElement, button);
});

test('trump display uses the actual turned card, including a wizard after its suit is chosen', () => {
  const reveal = { id: 'blue-9', kind: 'number', suit: 'blue', rank: 9 };
  const numbered = trumpPresentation({ phase: 'bid', trump: 'blue', reveal });
  assert.equal(numbered.card, reveal);
  assert.equal(numbered.label, '本轮主牌：蓝色');
  assert.equal(numbered.compactLabel, '蓝主');
  const wizard = { id: 'wizard-0', kind: 'wizard' };
  assert.equal(trumpPresentation({ phase: 'trump', trump: null, reveal: wizard }).status, 'pending');
  assert.equal(trumpPresentation({ phase: 'trump', trump: null, reveal: wizard }).compactLabel, '待选');
  const chosen = trumpPresentation({ phase: 'bid', trump: 'red', reveal: wizard });
  assert.equal(chosen.card, wizard);
  assert.equal(chosen.suit, 'red');
  assert.match(chosen.label, /巫师指定/);
  assert.equal(chosen.compactLabel, '红主');
});

test('no-trump states distinguish jester, exhausted deck and monochrome without inventing a card', () => {
  const jester = { id: 'jester-0', kind: 'jester' };
  assert.equal(trumpPresentation({ phase: 'bid', trump: null, reveal: jester }).status, 'jester');
  assert.equal(trumpPresentation({ phase: 'bid', trump: null, reveal: jester }).compactLabel, '无主');
  const exhausted = trumpPresentation({ phase: 'bid', trump: null, reveal: null });
  assert.equal(exhausted.status, 'exhausted');
  assert.equal(exhausted.card, null);
  assert.match(exhausted.label, /牌库已用尽/);
  assert.equal(exhausted.compactLabel, '无主');
  const mono = trumpPresentation({ phase: 'bid', trump: null, reveal: null, options: { deckMode: 'mono' } });
  assert.equal(mono.card, null);
  assert.equal(mono.label, '本轮无主牌 · 单色牌库');
  assert.equal(mono.compactLabel, '无主');
});

function setup() {
  let now = 1000;
  const reveal = new TrumpReveal(() => now);
  const lobby = { phase:'lobby', round:0, eventSeq:0, events:[], trick:[] };
  const state = { phase:'bid', round:1, eventSeq:2, events:[{type:'round',round:1,seq:1,time:1000}],
    reveal:{id:'yellow-9',kind:'number',suit:'yellow',rank:9}, trump:'yellow', trick:[] };
  const sync = (snapshot = state, options = {}) => reveal.sync(snapshot, {scope:'room-a',serverNow:now,...options});
  sync(lobby, {initial:true});
  return {reveal,state,sync,advance:ms=>{now+=ms;}};
}

test('one real round event starts one reveal; duplicate and social snapshots preserve its progress', () => {
  const s = setup(), before = JSON.stringify(s.state); s.sync();
  assert.equal(s.reveal.effect.type, 'reveal');
  assert.equal(s.reveal.effect.display.card, s.state.reveal);
  const effect = s.reveal.effect;
  s.advance(250); s.sync(structuredClone(s.state));
  assert.equal(s.reveal.effect, effect);
  s.sync({...s.state,chat:[{text:'hello'}]}); assert.equal(s.reveal.effect, effect);
  s.advance(TRUMP_REVEAL_MS); s.reveal.draw();
  assert.equal(s.reveal.effect, null);
  s.sync(); assert.equal(s.reveal.effect, null);
  assert.equal(JSON.stringify(s.state), before);
});

test('initial snapshots, reconnects and old round journals settle without replay', () => {
  for (const options of [{initial:true},{scope:'another-room'}]) {
    const s = setup(); s.sync(s.state, options); assert.equal(s.reveal.effect, null);
    s.sync(s.state, options); assert.equal(s.reveal.effect, null);
  }
  const s = setup(); s.advance(TRUMP_REVEAL_MS+1); s.sync(); assert.equal(s.reveal.effect, null);
  const missing = setup(); missing.sync({...missing.state,events:[]}); assert.equal(missing.reveal.effect,null);
  missing.sync(); assert.equal(missing.reveal.effect,null);
});

test('a fresh but delayed round still has a complete extraction and readable hold', () => {
  const s=setup();s.advance(600);s.sync();assert.equal(s.reveal.effect.start,1600);
  s.advance(600);s.reveal.draw();assert.notEqual(s.reveal.effect,null);
  s.advance(TRUMP_REVEAL_MS-600);s.reveal.draw();assert.equal(s.reveal.effect,null);
});

test('wizard reveals the real wizard and pending label; selection emphasizes once without drawing again', () => {
  const s = setup(); Object.assign(s.state,{phase:'trump',trump:null,reveal:{id:'wizard-0',kind:'wizard'}});
  s.sync(); assert.equal(s.reveal.effect.display.card.kind,'wizard');
  assert.equal(s.reveal.effect.display.label,'等待庄家选择主牌');
  s.advance(120); Object.assign(s.state,{phase:'bid',trump:'red',eventSeq:3}); s.sync();
  assert.equal(s.reveal.effect,null); assert.equal(s.reveal.display.compactLabel,'红主');
  const at = s.reveal.pulseAt; assert.notEqual(at,null);
  s.advance(80); s.sync(); assert.equal(s.reveal.pulseAt,at);
});

test('jester shows its actual face; absent reveals only fade the no-trump text', () => {
  const jester = setup(); Object.assign(jester.state,{trump:null,reveal:{id:'jester-1',kind:'jester'}});
  jester.sync(); assert.equal(jester.reveal.effect.type,'reveal');
  assert.equal(jester.reveal.effect.display.card.kind,'jester');
  assert.match(jester.reveal.effect.display.label,/本轮无主牌/);
  for (const options of [{},{deckMode:'mono'}]) {
    const s = setup(); Object.assign(s.state,{trump:null,reveal:null,options}); s.sync();
    assert.equal(s.reveal.effect.type,'text'); assert.equal(s.reveal.effect.display.card,null);
    s.advance(221); s.reveal.draw(); assert.equal(s.reveal.effect,null);
  }
});

test('motion off, pause, played cards, room changes and cancellation cannot revive an old reveal', () => {
  const s = setup(); s.sync(); s.reveal.finish(); s.sync(); assert.equal(s.reveal.effect,null);
  for (const [change,options] of [[{}, {motion:false}],[{lifecycle:{paused:true}},{}],[{trick:[{card:{id:'red-1'}}]},{}]]) {
    const item=setup();item.sync({...item.state,...change},options);assert.equal(item.reveal.effect,null);
    item.sync();assert.equal(item.reveal.effect,null);
  }
  s.sync(null);assert.equal(s.reveal.effect,null);assert.equal(s.reveal.display,null);
});

test('each subsequent round uses its own event even when the same card is turned again', () => {
  const s=setup(); s.sync(); const first=s.reveal.effect.key;
  const next={...s.state,round:2,eventSeq:10,events:[{type:'round',seq:9,round:2,time:1000}]};
  s.sync(next);assert.notEqual(s.reveal.effect.key,first);assert.equal(s.reveal.effect.display.card,s.state.reveal);
  s.advance(500);s.sync(s.state,{initial:true});assert.equal(s.reveal.effect,null);
});

test('readable reveal hold sleeps until returning, then settles without further frames', () => {
  const s = setup(); s.sync();
  assert.equal(s.reveal.nextUpdateDelay(), 0);
  s.advance(800);
  assert.equal(s.reveal.nextUpdateDelay(), 1100);
  s.advance(1100);
  assert.equal(s.reveal.nextUpdateDelay(), 0);
  s.advance(500); s.reveal.draw();
  assert.equal(s.reveal.nextUpdateDelay(), 0); // confirmed icon pulse
  s.advance(321); s.reveal.draw();
  assert.equal(s.reveal.nextUpdateDelay(), null);
});


test('round reveal fills the safe display without clipping portrait, landscape, notch or keyboard viewport', () => {
  for (const [width,height,insets,left,top] of [
    [320,568,{},0,0],[390,844,{top:47,bottom:34},0,0],[430,932,{top:59,bottom:34},0,0],
    [568,320,{},0,0],[844,390,{left:47,right:47,bottom:21},0,0],[667,275,{},0,0],
    [1440,900,{},0,0],[390,360,{bottom:8},0,44],[260,440,{top:4},32,64],
  ]) {
    const g=trumpRevealGeometry({width,height,left,top},insets), {bounds:b,center:c}=g;
    assert.ok(c.x-g.width/2>=b.left-.001 && c.x+g.width/2<=b.right+.001);
    assert.ok(c.y-g.width*.75>=b.top-.001);
    assert.ok(g.labelTop+40<=b.bottom+.001);
    const availableWidth=b.right-b.left,availableHeight=b.bottom-b.top-48;
    assert.ok(Math.abs(g.width-availableWidth)<.001 || Math.abs(g.width*1.5-availableHeight)<.001,
      `card must fill one safe dimension: ${width}×${height}`);
    assert.ok(g.width>100, `no former 120px/center-lane cap: ${width}×${height}`);
  }
});
