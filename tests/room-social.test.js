import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomSocial } from '../src/room-social.js';
import { chatDOM } from './social-dom.js';

function setup(t) {
  const dom = chatDOM(t), sent = [];
  const social = new RoomSocial((action, id) => { sent.push({action, id}); return true; });
  const controls = dom.makeNode();
  const state = {phase:'lobby',players:[{id:'me',name:'星河'}],chat:[],chatSeq:0};
  const update = () => social.update(state,'me',controls);
  const submit = form => social.root.querySelector('#'+form+'-form').onsubmit({preventDefault(){}});
  update();
  social.chat.hidden = social.rename.hidden = true;
  t.after(()=>clearTimeout(social.noticeTimer));
  return {social, sent, state, update, submit};
}

test('request-specific failures retain text through retry, editing and authoritative deduplication', t => {
  const {social,sent,state,update,submit} = setup(t);
  social.openChat();
  social.input.value = '  再来一局  ';
  submit('chat');
  const row = social.list.children[0];
  assert.equal(social.input.value,'');
  assert.equal(row.dataset.delivery,'sending');
  assert.ok(sent[0].id);
  assert.equal(row.dataset.requestId,sent[0].id);
  assert.equal(social.handleSendFailure('other','无关'), false);
  social.handleSendFailure(sent[0].id,'发送太快');
  assert.equal(row.dataset.delivery,'failed');
  assert.equal(row.children[1].textContent,'发送太快');
  row.children.find(n=>n.dataset.chatRetry).onclick();
  assert.notEqual(sent[1].id,sent[0].id);
  assert.deepEqual(sent[1].action,sent[0].action);
  social.input.value = sent[0].action.text;
  submit('chat');
  state.chat.push({seq:++state.chatSeq,player:'me',name:'星河',text:'再来一局'});
  update(); update();
  assert.equal(social.outbox.size,1);
  assert.equal(social.list.children.length,2);
  social.handleSendFailure(sent[2].id,'拒绝');
  social.list.children[1].children.find(n=>n.dataset.chatRestore).onclick();
  assert.equal(social.input.value,sent[0].action.text);
  assert.equal(document.activeElement,social.input);
  assert.equal(social.outbox.size,0);
  social.send = () => false;
  submit('chat');
  assert.equal(social.list.children.at(-1).dataset.delivery,'failed');
});

test('rename rejects stale replies, keeps the draft on failure and closes only on a matching snapshot', t => {
  const {social,sent,state,update,submit} = setup(t);
  social.renameButton.onclick();
  social.nameInput.value = '青山';
  submit('rename'); submit('rename');
  assert.equal(sent.length,1);
  assert.ok(sent[0].id);
  update();
  assert.equal(social.rename.hidden,false);
  assert.equal(social.nameInput.disabled,true);
  social.handleSendFailure(sent[0].id,'已重名');
  assert.equal(social.rename.hidden,false);
  assert.equal(social.renameError.textContent,'已重名');
  assert.equal(social.nameInput.value,'青山');
  assert.equal(social.nameInput.disabled,false);
  social.nameInput.value = '青山客';
  submit('rename');
  assert.equal(social.handleSendFailure(sent[0].id,'旧错误'),false);
  state.players[0].name = '青山客';
  update();
  assert.equal(social.rename.hidden,true);
  assert.equal(social.renameRequest,null);
  assert.equal(social.nameInput.disabled,false);
});

test('hover, keyboard and modal suppression freeze the remaining notice lifetime and defer new arrivals', t => {
  const {social,state,update} = setup(t);
  let now = 1000;
  t.mock.method(Date,'now',()=>now);
  const arrive = () => {
    state.chat.push({seq:++state.chatSeq, player:'other', name:'云', text:'你好'});
    update();
  };
  arrive();
  const region = social.noticeRegion;
  now += 3000;
  region.onpointerenter();
  region.events.focusin();
  now += 20000;
  region.onpointerleave();
  assert.equal(social.notices.pausedAt,4000);
  region.events.focusout({relatedTarget:null});
  assert.equal(social.notices.items[0].expiresAt-now,5000);
  social.setSuppressed(true);
  now += 10000;
  arrive();
  assert.equal(region.hidden,true);
  assert.equal(region.children.length,1);
  now += 9000;
  social.setSuppressed(false);
  assert.equal(region.hidden,false);
  assert.deepEqual(social.notices.items.map(item=>item.expiresAt-now),[5000,8000]);
  now += 5220;
  social.renderNotices();
  assert.equal(region.children.length,1);
  now += 3000;
  social.renderNotices();
  assert.equal(region.children.length,0);
});

test('a synchronous practice snapshot confirms the pending row before send returns', t => {
  const {social,state,update,submit} = setup(t);
  social.send = action => {
    state.chat.push({...action,seq:++state.chatSeq,player:'me',name:'星河'});
    update();
    return true;
  };
  social.input.value = '练习';
  submit('chat');
  assert.equal(social.outbox.size,0);
  assert.equal(social.list.children.length,1);
  assert.equal(social.list.children[0].dataset.seq,'1');
});
