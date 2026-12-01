import test from 'node:test';
import assert from 'node:assert/strict';
import { landscapeSeatPosition, relativeSeat, seatPosition, targetStatus, visibleTargetState, isSwipe, playBlockedReason, sortCards, desktopFan } from '../src/hand-model.js';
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
