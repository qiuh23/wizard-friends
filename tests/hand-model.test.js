import test from 'node:test';
import assert from 'node:assert/strict';
import { landscapeSeatPosition, relativeSeat, seatPosition, targetStatus, visibleTargetState, isSwipe, playBlockedReason, sortCards, desktopFan, autoSelectedCard, isUpwardPlaySwipe, shouldUseDesktopFan } from '../src/hand-model.js';
import { savePractice, readPractice, PRACTICE_SAVE_KEY, PRACTICE_KEEP_MS } from '../src/practice-save.js';
test('3–6 seats keep the viewer below without changing action indices', () => {
  for (let n = 3; n <= 6; n++) for (let self = 0; self < n; self++) {
    assert.deepEqual(Array.from({ length: n }, (_, i) => relativeSeat(i, self, n)).sort((a,b)=>a-b), Array.from({length:n},(_,i)=>i));
    assert.equal(seatPosition(self, self, n).y, 90);
  }
});
test('target text distinguishes provisional match and round success without hidden targets', () => {
  assert.equal(targetStatus({bid:2,won:2}).text, '暂时达标');
  assert.equal(targetStatus({bid:2,won:2},true).text, '本轮成功');
  assert.equal(targetStatus({bid:null,won:2}).state, 'unknown');
});

test('target status distinguishes overbids, deficits and exact predictions within visible phases', () => {
  assert.deepEqual(targetStatus({ bid: 1, won: 2 }), { text: '超出', value: 1, state: 'over' });
  assert.deepEqual(targetStatus({ bid: 2, won: 0 }, true), { text: '还差', value: 2, state: 'pending' });
  assert.deepEqual(targetStatus({ bid: undefined, won: 0 }), { text: '等待预估', value: '—', state: 'unknown' });
  assert.equal(visibleTargetState({ phase: 'play' }, { bid: 0, won: 0 }), 'matched');
  assert.equal(visibleTargetState({ phase: 'trickEnd' }, { bid: 0, won: 1 }), 'over');
  assert.equal(visibleTargetState({ phase: 'roundEnd' }, { bid: 1, won: 1 }), 'success');
  assert.equal(visibleTargetState({ phase: 'finished' }, { bid: 1, won: 0 }), 'pending');
  for (const phase of ['bid', 'trump']) {
    assert.equal(visibleTargetState({ phase }, { bid: 0, won: 0 }), 'unknown');
  }
  for (const bid of [null, undefined]) {
    assert.equal(visibleTargetState({ phase: 'play' }, { bid, won: 3, bidSubmitted: true }), 'unknown');
  }
});
test('drag threshold rejects swipes and sorting does not mutate authoritative hand', () => {
  assert.equal(isSwipe({x:0,y:0},{x:11,y:0}),true);
  assert.equal(isSwipe({x:0,y:0},{x:2,y:3}),false);
  const cards=[{id:'a',kind:'number',suit:'red',rank:13},{id:'b',kind:'number',suit:'blue',rank:1}];
  assert.equal(sortCards(cards)[0].id,'b');assert.equal(cards[0].id,'a');
});
test('permission changes make a selected card unplayable during pause, disconnect recovery, or next turn', () => {
  const s={phase:'play',turn:0,players:[{id:'me'},{id:'other'}],legal:['c'],lifecycle:{}};
  assert.equal(playBlockedReason(s,'me',{id:'c'}),'');
  s.lifecycle.paused=true;assert.match(playBlockedReason(s,'me',{id:'c'}),/暂停/);
  s.lifecycle.paused=false;s.turn=1;assert.match(playBlockedReason(s,'me',{id:'c'}),/尚未轮到/);
});
test('practice pause cannot extend a fixed ten minute browser return window', () => {
  const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const saved={me:'me',game:{players:[{id:'me'}],turnDeadline:5000}};
  savePractice(storage,saved,1000,true);savePractice(storage,saved,2000,true);
  assert.equal(JSON.parse(values.get(PRACTICE_SAVE_KEY)).leftAt,1000);
  assert.ok(readPractice(storage,1000+PRACTICE_KEEP_MS-1));
  assert.equal(readPractice(storage,1000+PRACTICE_KEEP_MS),null);
});

test('desktop shallow fan adapts few, fifteen, and twenty unique cards within its viewport',()=>{
 for(const count of [1,5,15,20]) {
  const fan=desktopFan(count,880,2,3);
  assert.equal(fan.poses.length,count);assert.ok(fan.cardWidth>=74);
  assert.ok(fan.poses.every(p=>p.x+p.push>=0 && p.x+p.push+fan.cardWidth<=880 && Math.abs(p.angle)<=13));
  if(count>=15)assert.ok(fan.step>=30);
 }
 const fan=desktopFan(20,880,3,4);
 assert.equal(fan.poses[3].lift,-18);assert.equal(fan.poses[4].lift,-26);
 assert.equal(fan.poses[2].push,-14);assert.equal(fan.poses[5].push,14);
 const selected=desktopFan(20,880,-1,4);
 assert.equal(selected.cardWidth,fan.cardWidth);
 assert.equal(selected.poses[4].lift,-26);
 assert.equal(selected.poses[3].push,-14);assert.equal(selected.poses[5].push,14);
});

test('all screen layouts keep successive seats in a physical clockwise cycle for every viewer', () => {
  for (const count of [3,4,5,6]) for (let self = 0; self < count; self++) {
    for (const position of [seatPosition, landscapeSeatPosition]) {
      const ring = Array.from({length:count}, (_, offset) => position((self + offset) % count, self, count));
      const area = ring.reduce((sum, a, i) => { const b = ring[(i + 1) % count]; return sum + a.x*b.y - b.x*a.y; }, 0);
      assert.ok(area > 0, 'screen coordinates trace clockwise');
      assert.equal(ring[0].seat, 0);
      assert.ok(ring[1].x < ring.at(-1).x, 'next player is on the clockwise left side');
    }
  }
});

test('preselection requires exactly one legal card still in the active visible hand', () => {
  const state = {phase:'play', turn:0, players:[{id:'me',hand:[{id:'a'},{id:'b'}]}], legal:['b']};
  assert.equal(autoSelectedCard(state,'me'), 'b');
  for (const options of [{connected:false},{spectating:true},{handCollapsed:true}]) assert.equal(autoSelectedCard(state,'me',options),null);
  for (const patch of [{phase:'bid'},{turn:1},{legal:[]},{legal:['c']},{legal:['a','b']},
    ...['paused','reconnecting','continuationVote'].map(key=>({lifecycle:{[key]:true}}))]) {
    assert.equal(autoSelectedCard({...state,...patch},'me'),null);
  }
});

test('quick-play swipe must travel at least 48px upwards and dominate horizontal travel', () => {
  const start = {x:100,y:100};
  for (const [x,y,expected] of [[100,52,true],[100,53,false],[110,50,true],[140,52,false],[100,148,false],[50,100,false]]) {
    assert.equal(isUpwardPlaySwipe(start, {x,y}), expected);
  }
});

test('fine and coarse pointers switch to a strip before card corners get too narrow', () => {
  const desktop = {desktop:true,landscape:false,finePointer:true,expanded:false};
  // A 1024px table reserves the side HUDs, leaving 464px for the actual hand.
  assert.ok(desktopFan(20,464).step < 36);
  assert.equal(shouldUseDesktopFan({...desktop,count:20,width:464}),false);
  assert.equal(shouldUseDesktopFan({...desktop,count:20,width:880}),true);
  const touch = {...desktop,finePointer:false};
  for (const [count,width,landscape,expected] of [[10,530,false,true],[10,468,false,false],[11,880,false,false],
    [8,400,true,true],[8,320,true,false],[9,700,true,false],[1,30,true,true]]) {
    assert.equal(shouldUseDesktopFan({...touch,count,width,landscape}),expected);
  }
  assert.equal(shouldUseDesktopFan({...desktop,count:11,width:900,landscape:true}),false);
  assert.equal(shouldUseDesktopFan({...desktop,count:1,width:900,expanded:true}),false);
  assert.equal(shouldUseDesktopFan({...desktop,count:1,width:390,desktop:false}),false);
});

test('a one-card hand fan scales smoothly from 900×540 to 900×541', async t => {
  const { HandMotion } = await import('../src/hand-motion.js');
  const before = new Map();
  const styles = () => ({
    getPropertyValue: name => before.get(name),
    setProperty: (name, value) => before.set(name, value),
  });
  const classList = { contains: () => false, toggle() {} };
  const card = { dataset: { card: 'only-card' }, style: styles(), classList };
  const hand = { clientWidth: 500, style: styles(), classList };
  const motion = Object.assign(new HandMotion(() => {}), { hand, nodes: [card], updateScroll() {} });
  const globals = {
    window: { innerWidth: 900, innerHeight: 540 },
    document: { body: { dataset: { tableLayout: 'strip' } } },
    matchMedia: query => ({ matches: !query.includes('min-height') || window.innerHeight >= 541 }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  motion.layout();
  assert.equal(motion.fan, true);
  const props = ['--fan-card-width', '--fan-x', '--fan-y'];
  const initial = props.map(prop => parseFloat(before.get(prop)));
  window.innerHeight = 541;
  document.body.dataset.tableLayout = 'ring';
  motion.layout();
  assert.equal(motion.fan, true);
  props.forEach((prop, index) => {
    const change = Math.abs(parseFloat(before.get(prop)) - initial[index]);
    assert.ok(change > 0 && change < 1, prop);
  });
});

test('HandMotion remeasures the mounted hand, lifts only playable faces and maintains both scroll edges', async t => {
  const { HandMotion } = await import('../src/hand-motion.js');
  let resize;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = { innerWidth: 900, innerHeight: 720 };
  globalThis.document = { body:{ dataset:{tableLayout:'ring'} } };
  globalThis.matchMedia = query => ({ matches: !query.includes('reduce') });
  globalThis.ResizeObserver = class {
    constructor(cb) { resize=cb; }
    observe() {}
    disconnect() {}
  };
  t.after(()=>{
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
    delete globalThis.document; delete globalThis.matchMedia; delete globalThis.ResizeObserver;
  });
  const element = (...initial) => {
    const classes = new Set(initial), styles = new Map();
    return { dataset:{}, classList:{contains:k=>classes.has(k),remove:k=>classes.delete(k),
      toggle(k,on){ if(on) classes.add(k); else classes.delete(k); }},
      style:{setProperty:(k,v)=>styles.set(k,v),getPropertyValue:k=>styles.get(k),removeProperty:k=>styles.delete(k)} };
  };
  const nodes = Array.from({length:8},(_,i)=>Object.assign(element(...(i===1?['playable']:[])),{dataset:{card:String(i)}}));
  const callbacks = new Map();
  const hand = Object.assign(element('hand-strip'),{clientWidth:700,scrollWidth:700,scrollLeft:0,querySelectorAll:()=>nodes,
    addEventListener:(k,cb)=>callbacks.set(k,cb), removeEventListener:(k,cb)=>{assert.equal(callbacks.get(k),cb); callbacks.delete(k);} });
  const motion = new HandMotion(()=>{}, {retainNodes:false});
  motion.attach(hand,null,null);
  assert.ok(hand.classList.contains('desktop-fan'));
  assert.equal(nodes[0].style.getPropertyValue('--hand-lift'),'0px');
  assert.equal(nodes[1].style.getPropertyValue('--hand-lift'),'-6px');
  window.innerHeight = 390;
  document.body.dataset.tableLayout = 'strip'; resize();
  assert.equal(nodes[1].style.getPropertyValue('--hand-lift'),'-4px');
  hand.clientWidth = 220; resize();
  assert.equal(hand.classList.contains('desktop-fan'),false);
  assert.equal(hand.dataset.scrollBefore,'false'); assert.equal(hand.dataset.scrollAfter,'true');
  hand.scrollLeft=100; callbacks.get('scroll')(); assert.equal(hand.dataset.scrollBefore,'true');
  hand.scrollLeft=480; callbacks.get('scroll')(); assert.equal(hand.dataset.scrollAfter,'false');
  hand.clientWidth=700; resize(); assert.ok(hand.classList.contains('desktop-fan'));
  motion.attach(null,null,null); assert.equal(callbacks.size,0);
});
