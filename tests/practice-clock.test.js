import test from 'node:test';
import assert from 'node:assert/strict';
import { restorePracticeClock, savePractice, readPractice, syncPracticeCollection, pausePracticeCollection,
  resumePracticeCollection, practiceCollectionLifecycle } from '../src/practice-save.js';
import { TRICK_REVIEW_MS, TURN_MS, TURN_ENTRY_MS } from '../src/game.js';

test('practice restore preserves old 30s budgets and expired zero remainders', () => {
  for (const remainingMs of [30000, 12000, 0]) {
    const saved = {game:{phase:'play',turnDeadline:40000},remainingMs};
    assert.equal(restorePracticeClock(saved,100000), remainingMs);
    assert.equal(saved.game.turnDeadline, 100000 + remainingMs);
  }
});
test('practice missing clocks get shared defaults while old absolute clocks keep their budget', () => {
  const saved = {game:{phase:'play'}};
  assert.equal(restorePracticeClock(saved,1000), TURN_MS + TURN_ENTRY_MS);
  assert.equal(saved.game.turnDeadline,1000 + TURN_MS + TURN_ENTRY_MS);
  const old = {game:{phase:'play',turnDeadline:31000}};
  assert.equal(restorePracticeClock(old,1000),30000);
  const settled = {game:{phase:'roundEnd',turnDeadline:null}};
  assert.equal(restorePracticeClock(settled,1000),null);
});
test('practice pause survives local save and refresh without starting a running deadline', () => {
  const values = new Map(), storage = {getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
  const saved = {me:'p0',game:{phase:'play',players:[{id:'p0'}],turnDeadline:null},paused:true,remainingMs:6500};
  assert.equal(savePractice(storage,saved,1000),true);
  const restored = readPractice(storage,150000);
  assert.equal(restorePracticeClock(restored,150000),6500);
  assert.equal(restored.game.turnDeadline,null);
});

test('active practice saves never read the old snapshot; a repeated departure keeps its first timestamp', () => {
  let raw = '{broken legacy save', reads = 0;
  const storage = { getItem() { reads++; return raw; }, setItem(_key, value) { raw = value; } };
  const saved = { me: 'p0', game: { turnDeadline: 7000 } };
  assert.equal(savePractice(storage, saved, 1000), true);
  assert.equal(reads, 0);
  assert.equal(JSON.parse(raw).leftAt, null);
  assert.equal(JSON.parse(raw).remainingMs, 6000);
  assert.equal(savePractice(storage, saved, 2000, true), true);
  assert.equal(savePractice(storage, saved, 2100, true), true);
  assert.equal(reads, 2);
  assert.equal(JSON.parse(raw).leftAt, 2000);
  savePractice(storage, { ...saved, me: 'new-practice' }, 2200, true);
  assert.equal(JSON.parse(raw).leftAt, 2200);
  raw = '{broken legacy save';
  assert.equal(savePractice(storage, saved, 2300, true), true);
  assert.equal(JSON.parse(raw).leftAt, 2300);
});

test('practice trick review emits a deadline, freezes across restore and resumes the same countdown', () => {
  const game = { phase: 'trickEnd', round: 2, completedTricks: 1, events: [
    { type: 'trickEnd', round: 2, completedTricks: 1, time: 1000 },
    { type: 'trickEnd', round: 2, completedTricks: 1, time: null },
  ] };
  const now = 1650, at = 1000 + TRICK_REVIEW_MS, remaining = at - now;
  const collection = syncPracticeCollection(game, null, false, now);
  assert.deepEqual(practiceCollectionLifecycle(game.phase, collection, false, now), {
    collectionAt: at, collectionRemainingMs: remaining, nextTrickAt: at, reviewRemainingMs: remaining,
  });
  const paused = pausePracticeCollection(collection, now);
  const recovered = syncPracticeCollection(game, JSON.parse(JSON.stringify(paused)), true, 20000);
  assert.deepEqual(practiceCollectionLifecycle(game.phase, recovered, true, 20000), {
    collectionAt: null, collectionRemainingMs: remaining, nextTrickAt: null, reviewRemainingMs: remaining,
  });
  const resumed = resumePracticeCollection(recovered, 21000);
  const lifecycle = practiceCollectionLifecycle(game.phase, resumed, false, 21200);
  assert.equal(lifecycle.nextTrickAt, 21000 + remaining);
  assert.equal(lifecycle.reviewRemainingMs, remaining - 200);
  assert.equal(Math.ceil((lifecycle.nextTrickAt - 21200) / 1000), 3);
  assert.equal(practiceCollectionLifecycle(game.phase, resumed, false, 30000).reviewRemainingMs, 0);
});

test('practice old trick saves without a timed event receive a fresh review window', () => {
  const game = { phase: 'trickEnd', round: 2, completedTricks: 1, events: [
    { type: 'trickEnd', round: 2, completedTricks: 0, time: 900 },
    { type: 'trickEnd', round: 2, completedTricks: 1, time: null },
  ] };
  for (const paused of [false, true]) {
    const collection = syncPracticeCollection(game, null, paused, 1000);
    const lifecycle = practiceCollectionLifecycle(game.phase, collection, paused, 1000);
    assert.equal(lifecycle.nextTrickAt, paused ? null : 1000 + TRICK_REVIEW_MS);
    assert.equal(lifecycle.reviewRemainingMs, TRICK_REVIEW_MS);
    const round = practiceCollectionLifecycle('roundEnd', collection, paused, 1000);
    assert.equal(round.nextTrickAt, null);
    assert.equal(round.reviewRemainingMs, null);
  }
});
