import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { copyShareValue } from '../src/share-link.js';
import { publicRoomCode } from '../src/backend-entry.js';
import { actionableTurn, nextTurnCue } from '../src/turn-cue.js';

function dialogFixture(t, supported = false) {
  const doc = {activeElement:null, createElement:tag => new Node(tag), querySelector:()=>doc.dialog?.isConnected ? doc.dialog : null};
  const body = {append:node => { doc.dialog = node; node.isConnected = true; }};
  doc.body = body;
  class Node extends EventTarget {
    constructor(tag) { super(); this.tagName = tag; this.attributes = new Map(); this.ownerDocument = doc; this.tabIndex = 0; }
    setAttribute(name,value) { this.attributes.set(name,value); }
    focus() { doc.activeElement = this; }
    select() { this.selected = true; }
    matches() { return !!this.disabled; }
    getClientRects() { return this.isConnected ? [this.getBoundingClientRect()] : []; }
    getBoundingClientRect() { return {left:50,right:350,top:50,bottom:250}; }
    append(...nodes) { this.children = nodes; nodes.forEach(node => { node.parentElement = this; node.isConnected = true; }); }
    closest() { return this.parentElement; }
    querySelectorAll() { return this.children.filter(node=>['input','button'].includes(node.tagName)); }
    remove() { this.isConnected = false; }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event('close')); }
  }
  if (supported) Object.defineProperty(Node.prototype, 'closedBy', {value:'any'});
  const original = globalThis.HTMLDialogElement;
  globalThis.HTMLDialogElement = Node;
  t.after(() => { if (original) globalThis.HTMLDialogElement = original; else delete globalThis.HTMLDialogElement; });
  return {doc, Node};
}
const pointer = (type, clientX, clientY) => Object.assign(new Event(type), {clientX,clientY});
const tab = shiftKey => Object.assign(new Event('keydown', {cancelable:true}), {key:'Tab',shiftKey});

test('clipboard copies the public prefixed code and the controller reports a three-second toast', async () => {
  const writes = [];
  for (const backend of ['aliyun','cloudflare']) {
    const code = publicRoomCode('ABCD2345', backend);
    assert.equal(await copyShareValue(code, {clipboard:{writeText:value=>writes.push(value)}}), true);
  }
  assert.deepEqual(writes, ['A-ABCD2345','C-ABCD2345']);
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(source, /copyShareValue\(publicRoomCode\(room\), \{name:'房间码'[^\n]+notify\('已复制房间码'\)/);
  const notice = {}, context = {
    updateUIDraft({status}) { notice.textContent = status; }, clearTimeout(){}, noticeTimer:null, status:'',
    setTimeout(fn,ms) { context.clear = fn; assert.equal(ms,3000); },
  };
  runInNewContext(source.slice(source.indexOf('function notify('),source.indexOf('function showHoveredCard(')),context);
  for (const value of ['已复制房间码','已复制邀请链接']) {
    context.notify(value);
    assert.equal(notice.textContent,value);
    context.clear();
    assert.equal(notice.textContent,'');
  }
});

test('manual room code dialog offers three dismissals, cycles Tab and resolves a rebuilt trigger', async t => {
  const {doc, Node} = dialogFixture(t);
  for (const dismiss of ['close button','backdrop','native close']) {
    const original = new Node('button');
    original.isConnected = false;
    const replacement = new Node('button');
    replacement.isConnected = true;
    const oldQuery = doc.querySelector;
    doc.querySelector = selector => selector === '#room-code-chip' ? replacement : oldQuery(selector);
    globalThis.document = doc;
    t.after(() => { delete globalThis.document; });
    assert.equal(await copyShareValue('C-ABCD2345', {
      name:'房间码', trigger:original, fallback:'#room-code-chip', clipboard:{writeText:()=>Promise.reject(Error('blocked'))}, document:doc,
    }), false);
    const dialog = doc.dialog;
    const [close, title, , input] = dialog.children;
    assert.equal(dialog.tagName,'dialog');
    assert.equal(dialog.attributes.get('closedby'),'any');
    assert.equal(title.textContent,'房间码');
    assert.equal(input.attributes.get('aria-labelledby'),title.id);
    assert.equal(input.value,'C-ABCD2345');
    assert.equal(input.selected,true);
    assert.equal(doc.activeElement,input);
    assert.equal(dialog.dispatchEvent(tab(false)),false);
    assert.equal(doc.activeElement,close);
    assert.equal(dialog.dispatchEvent(tab(true)),false);
    assert.equal(doc.activeElement,input);
    dialog.dispatchEvent(pointer('pointerdown',100,100));
    dialog.dispatchEvent(pointer('click',1,1));
    assert.equal(dialog.open,true, 'dragging from the input onto the backdrop keeps the dialog open');
    if (dismiss === 'close button') close.onclick();
    if (dismiss === 'backdrop') {
      dialog.dispatchEvent(pointer('pointerdown',1,1));
      dialog.dispatchEvent(pointer('click',1,1));
    }
    if (dismiss === 'native close') dialog.close(); // Same close event emitted by native Escape.
    assert.equal(dialog.open,false);
    assert.equal(doc.activeElement,replacement);
  }
});

const self = { id:'p0', online:true }, other = { id:'p1', online:true };
const play = { phase:'play', round:2, completedTricks:0, turn:0, players:[self,other], legal:['one'], lifecycle:{} };
const options = { connected:true, spectating:false, initial:false, lastTurnCue:'', turnSound:true };

test('turn cues deduplicate one actionable turn and suppress sound when muted', () => {
  const first = nextTurnCue(play,'p0',options);
  assert.deepEqual(first,{key:'2:0:play:0',playSound:true});
  assert.equal(nextTurnCue(play,'p0',{...options,lastTurnCue:first.key}),null);
  assert.equal(nextTurnCue({...play,completedTricks:1},'p0',{...options,lastTurnCue:first.key}).playSound,true);
  assert.deepEqual(nextTurnCue(play,'p0',{...options,turnSound:false}),{key:first.key,playSound:false});
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(source,/function resetRoomEffects\(\) \{\s*lastTurnCue = ''/);
  assert.match(source,/const music = createMusic\(\)/);
  assert.match(source,/music\.setSfxEnabled\(!turnSound, event\)/);
  assert.match(source,/if \(turnSound\) void music\.playSfx\('bid-confirm'\)/);
  assert.match(source,/if \(cue\.playSound\) void music\.playSfx\('turn-cue'/);
  assert.doesNotMatch(source,/turnAudio|createOscillator/);
});

test('turn cues ignore spectator, first snapshots, pause, reconnection and continuation vote', () => {
  for (const patch of [{spectating:true},{initial:true},{connected:false}]) {
    assert.equal(nextTurnCue(play,'p0',{...options,...patch}),null);
  }
  for (const lifecycle of [{paused:true},{reconnecting:true},{continuationVote:{}}]) {
    assert.equal(nextTurnCue({...play,lifecycle},'p0',options),null);
  }
  assert.equal(actionableTurn({...play,legal:[]},'p0',options),false);
  assert.equal(actionableTurn({...play,players:[{...self,online:false},other]},'p0',options),false);
  assert.equal(actionableTurn({...play,phase:'trump'},'p0',options),true);
  assert.equal(actionableTurn({...play,phase:'bid',turn:1,canBid:true,bids:[0,1]},'p0',options),true);
  assert.equal(actionableTurn({...play,phase:'bid',canBid:false,bids:[]},'p0',options),false);
});
