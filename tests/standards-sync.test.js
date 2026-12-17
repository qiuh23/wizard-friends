import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from '../server/index.js';
import { SecurityStore } from '../server/security-store.js';
import { RoomDirectory, RoomRelay } from '../worker/index.js';
import { ConnectionGuard, SecurityLedger, DEFAULT_MAX_ACTIVE_ROOMS, CREATE_ROOM_RATE_LIMIT, API_RATE_LIMIT } from '../worker/security.js';
import { RoomAuthority, NORMAL_RETENTION_MS, ROUND_END_OFFLINE_WAIT_MS } from '../worker/room-authority.js';
import { act, createGame, addPlayer, SUITS, TURN_ENTRY_MS, viewFor } from '../src/game.js';
import { DEFAULT_OPTIONS } from '../src/rules-options.js';
import { restorePracticeClock } from '../src/practice-save.js';
import { deriveTableViewModel } from '../src/ui/view-model.ts';
import { homeModel, mountUI } from './ui-dom.js';

const full = '当前房间已满，请稍后再试。', frequent = '请求过于频繁，请稍后重试。';
const rooms = ['ABCDEFGH', 'BCDEFGHJ', 'CDEFGHJK'];
const hello = { type: 'hello', version: 2, host: true, name: '房主', token: crypto.randomUUID() };
const post = (path, data) => new Request('https://internal/' + path, { method: 'POST', body: JSON.stringify(data) });

function context() {
  const sockets = [], records = new Map();
  return { sockets, records, getWebSockets: () => sockets, blockConcurrencyWhile: fn => fn(), setWebSocketAutoResponse() {},
    storage: {
      get: async key => structuredClone(records.get(key)),
      put: async (key, value) => {
        for (const [id, data] of typeof key === 'object' ? Object.entries(key) : [[key, value]]) records.set(id, structuredClone(data));
      },
      list: async ({prefix}) => new Map([...records].filter(([key]) => key.startsWith(prefix))),
      delete: async key => records.delete(key), setAlarm: async () => {}, deleteAlarm: async () => {},
    } };
}

test('directory serializes the last slot, retains hidden rooms across restart and expires abandoned reservations', async t => {
  t.mock.timers.enable({apis:['Date'], now:1000});
  const ctx = context(), env = { MAX_ACTIVE_ROOMS: '1' };
  let dir = new RoomDirectory(ctx, env);
  const reserve = room => dir.fetch(post('reserve', {room}));
  const results = await Promise.all(rooms.map(reserve));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 503, 503]);
  assert.equal((await results.find(r => !r.ok).json()).error, full);
  const winner = rooms[results.findIndex(r => r.ok)], next = rooms.find(r => r !== winner);
  await dir.fetch(post('update', {room:winner, descriptor:null, active:true}));
  dir = new RoomDirectory(ctx, env);
  t.mock.timers.tick(120000);
  assert.equal((await reserve(next)).status, 503);
  await dir.fetch(post('update', {room:winner, active:false}));
  assert.ok((await reserve(next)).ok);
  t.mock.timers.tick(120000);
  assert.ok((await reserve(winner)).ok);
});

test('Worker relay returns a terminal 503, permits rejoining, and releases on expiry and dissolve', async t => {
  t.mock.timers.enable({apis:['Date'], now:100000});
  const directory = new RoomDirectory(context(), {MAX_ACTIVE_ROOMS:'1', SITE_EDITION:'cn'});
  const env = {SITE_EDITION:'cn', DIRECTORY:{getByName:() => ({fetch:(url, init) => directory.fetch(new Request(url,init))})}};
  const relays = rooms.map(() => new RoomRelay(context(), env));
  async function open(index) {
    const relay = relays[index];
    const ws = { data:{room:rooms[index], ip:'192.0.2.7', created:Date.now()}, sent:[],
      deserializeAttachment(){return this.data;}, serializeAttachment(data){this.data=data;},
      send(raw){this.sent.push(JSON.parse(raw));}, close(){} };
    relay.ctx.sockets.push(ws);
    await relay.webSocketMessage(ws, JSON.stringify({...hello, name:''}));
    return ws;
  }
  const a = await open(0);
  assert.equal(a.sent[0].type, 'ready');
  assert.deepEqual((await open(1)).sent[0], {type:'fatal', status:503, message:full});
  const upgrade = new Request('https://site/api/rooms/' + rooms[1] + '/ws?create=1');
  assert.equal((await relays[1].fetch(upgrade)).status, 503);
  await relays[0].webSocketClose(a);
  const rejoined = await open(0);
  assert.equal(rejoined.sent[0].type, 'ready');
  await relays[0].webSocketClose(rejoined);
  assert.equal((await open(1)).sent[0].status, 503);
  t.mock.timers.tick(NORMAL_RETENTION_MS);
  await relays[0].alarm();
  const b = await open(1);
  assert.equal(b.sent[0].type, 'ready');
  await relays[1].webSocketMessage(b, JSON.stringify({type:'close-room'}));
  assert.equal((await open(2)).sent[0].type, 'ready');
});

// Exercise the real Node upgrade handler, SQLite staging and relay queues without
// opening a listening socket. Only the ws framing boundary is replaced.
async function nodeAdapter(t, edition) {
  const app = await createServer({ databasePath:':memory:', onError() {}, env:{SITE_EDITION:edition, MAX_ACTIVE_ROOMS:'1'} });
  const wires = [];
  t.mock.method(WebSocketServer.prototype, 'handleUpgrade', (_req, socket, _head, accept) => accept(socket));
  t.after(async () => { for (const ws of wires) ws.emit('close'); await app.close(); });
  const upgrade = app.server.listeners('upgrade')[0];
  async function connect(room, explicit = false) {
    const ws = Object.assign(new EventEmitter(), { readyState:WebSocket.OPEN, remoteAddress:'192.0.2.33', sent:[],
      end(response) { this.http = response; }, send(raw){ this.sent.push(JSON.parse(raw)); }, close(){ this.emit('close'); } });
    wires.push(ws);
    await upgrade({url:'/api/rooms/' + room + '/ws' + (explicit ? '?create=1' : ''), headers:{}, socket:ws}, ws);
    ws.message = async data => {
      ws.emit('message', JSON.stringify(data), false);
      await app.contexts.get(room).queue;
    };
    ws.start = () => ws.message({...hello, name:edition === 'cn' ? '' : hello.name});
    return ws;
  }
  return {app, connect};
}

for (const edition of ['cn','global']) test('Node ' + edition + ' atomically caps hosts, rejects HTTP/WS and releases committed rooms', async t => {
  const {app, connect} = await nodeAdapter(t, edition);
  const clients = await Promise.all(rooms.slice(0,2).map(room => connect(room)));
  await Promise.all(clients.map(client => client.start()));
  const winner = clients.find(c => c.sent[0].type === 'ready');
  assert.ok(winner);
  assert.deepEqual(clients.find(c => c !== winner).sent[0], {type:'fatal', status:503, message:full});
  const rejected = await connect(rooms[2], true);
  assert.match(rejected.http, /^HTTP\/1.1 503/);
  assert.ok(rejected.http.includes(full));
  await winner.message({type:'close-room'});
  const last = await connect(rooms[2]);
  await last.start();
  assert.equal(last.sent[0].type, 'ready');
  const ctx = app.contexts.get(rooms[2]);
  last.emit('close'); await ctx.queue;
  ctx.controller.authority.life.retentionDeadline = Date.now() - 1;
  await ctx.execute(() => ctx.controller.alarm());
  assert.equal(ctx.record.closed, true);
  const next = await connect('DEFGHJKL');
  await next.start();
  assert.equal(next.sent[0].type, 'ready');
});

test('both SQLite ledgers and the CN guard keep separate per-IP creation and connection windows', async t => {
  assert.deepEqual([DEFAULT_MAX_ACTIVE_ROOMS, CREATE_ROOM_RATE_LIMIT, API_RATE_LIMIT], [20,20,120]);
  const store = new SecurityStore(':memory:'), db = new DatabaseSync(':memory:');
  t.after(() => { store.close(); db.close(); });
  const ledger = new SecurityLedger({storage:{
    sql:{exec(query,...args) { if (!args.length && query.startsWith('CREATE')) return db.exec(query); return db.prepare(query).all(...args); }},
    getAlarm:async()=>null, setAlarm:async()=>{},
  }}, {});
  const dir = new RoomDirectory(context(), {SITE_EDITION:'cn'});
  for (const submit of [
    data => store.fetch('https://ledger/append', {body:JSON.stringify(data)}),
    data => ledger.fetch(post('append',data)),
    data => dir.fetch(post(data.kind === 'network.connect' ? 'connect' : 'check', {...data, room:rooms[0]})),
  ]) {
    for (const [kind, count] of [['network.create',20], ['network.connect',120]]) {
      const event = {kind, ip:'192.0.2.1'};
      for (let i=0; i<count; i++) assert.equal((await submit(event)).status, 200);
      const denied = await submit(event);
      assert.equal(denied.status, 429);
      assert.equal((await denied.json()).error, frequent);
      assert.ok((await submit({...event,ip:'192.0.2.2'})).ok);
    }
  }
  const guard = new ConnectionGuard();
  for (let i=0; i<20; i++) assert.ok(guard.allowCreate('ip',0));
  assert.equal(guard.allowCreate('ip',59999), false);
  assert.ok(guard.allowCreate('ip',60000));
});

const now = 100000;
function table(phase, predictionMode = 'public', turnSeconds = 45) {
  const room = new RoomAuthority(undefined, now);
  const members = ['甲','乙','丙'].map((name,i) => room.join('key'+i,{name,host:i===0},now));
  const [host, actor, other] = members;
  const game = room.game;
  Object.assign(game, {phase, turn:1, dealer:1, round:1, cardsPerRound:1, maxRounds:5, completedTricks:0,
    options:{...DEFAULT_OPTIONS, predictionMode, turnSeconds}});
  game.players.forEach((p,i) => {
    p.hand = [{kind:'number', id:'red-'+(i+1), suit:'red', rank:i+1}];
    if (phase === 'play' || phase === 'roundEnd') p.bid = 0;
  });
  room.syncClock(now); room.schedule(now);
  return {room, game, host, actor, other, members};
}
const phases = [['trump'], ['bid','public'], ['bid','hidden'], ['bid','secret'], ['play']];

test('host settings and practice restoration cover all five presets, with no invented clock for unlimited play', () => {
  for (const seconds of [0,30,45,60,90]) {
    const game = createGame();
    for (const id of ['甲','乙','丙']) addPlayer(game,id,id);
    const options = {...DEFAULT_OPTIONS,turnSeconds:seconds};
    assert.throws(() => act(game,'乙',{type:'configure',options}), /房主/);
    act(game,'甲',{type:'configure',options});
    assert.equal(viewFor(game,'乙').options.turnSeconds,seconds);
    act(game,'甲',{type:'start'},()=>0.5,now);
    assert.equal(game.turnDeadline, seconds ? now + seconds * 1000 : null);
    for (const [phase,mode] of phases) {
      const {game:g} = table(phase,mode,seconds);
      const duration = seconds ? phase === 'trump' ? 30000 : seconds*1000 + (phase === 'play' ? TURN_ENTRY_MS : 0) : null;
      assert.equal(g.turnDeadline, duration ? now + duration : null);
      g.turnDeadline = null;
      assert.equal(restorePracticeClock({game:g},now), duration);
    }
  }
  const {game,host} = table('lobby');
  for (const value of [-1,1,46,'45',null]) assert.throws(() => act(game,host.id,{type:'configure',options:{...DEFAULT_OPTIONS,turnSeconds:value}}), /规则/);
});

test('timeout picks first suit, avoids a forbidden zero, and follows smallest legal play order', () => {
  const {room, game} = table('trump');
  room.tick(now+30000);
  assert.equal(game.trump, SUITS[0]);
  assert.equal(game.turnDeadline,now+75000);
  game.options.strict = true;
  room.tick(game.turnDeadline);
  assert.equal(game.players[2].bid,0);
  room.handle({id:game.players[0].id},{type:'action',action:{type:'bid',value:1}},now+75001);
  room.tick(game.turnDeadline);
  assert.equal(game.players[1].bid,1);
  assert.equal(game.phase,'play');
  for (const expected of ['jester','number','wizard']) {
    const {room:r,game:g} = table('play');
    const cards = [{kind:'wizard',id:'wizard-1'}, ...g.players[1].hand, {kind:'jester',id:'jester-1'}];
    g.players[1].hand = cards.slice(0, 3-['jester','number','wizard'].indexOf(expected));
    r.tick(g.turnDeadline);
    assert.equal(g.trick[0].card.kind,expected);
  }
});

for (const mode of ['hidden','secret']) test(mode + ' shares a deadline, preserves submitted values and fills only missing bids', () => {
  const {room,game,host,other} = table('bid',mode);
  room.handle(host,{type:'action',action:{type:'bid',value:1}},now+5000);
  assert.equal(game.turnDeadline,now+45000);
  room.disconnect(host.id,now+10000);
  assert.equal(game.turnDeadline,now+45000);
  room.tick(now+45000);
  assert.deepEqual(game.players.map(p=>p.bid),[1,0,0]);
  assert.equal(room.view(other).players[0].bid,mode === 'secret' ? null : 1);
  assert.equal(game.phase,'play');
});

for (const [phase,mode] of phases) test([phase,mode].filter(Boolean).join(' ') + ' freezes grace and time independently, restores once and times out', () => {
  const {room,game,actor,host} = table(phase,mode);
  const deadline = game.turnDeadline;
  const at = deadline - 2000;
  room.disconnect(actor.id,at);
  assert.equal(room.nextAlarm(at),at+20000);
  room.handle(host,{type:'pause'},at+5000);
  const resumed = new RoomAuthority(structuredClone(room.record),at+65000);
  const life = resumed.view(host,0,at+65000).lifecycle;
  assert.equal(life.remainingMs,2000);
  assert.equal(life.reconnectRemainingMs,15000);
  resumed.handle(host,{type:'resume'},at+65000);
  assert.equal(resumed.nextAlarm(at+65000),at+80000);
  resumed.join('key1',{},at+70000);
  assert.equal(resumed.game.turnDeadline,at+80000);
  resumed.disconnect(actor.id,at+78000);
  resumed.join('key1',{},at+79000);
  assert.equal(resumed.game.turnDeadline,at+81000);
  resumed.disconnect(actor.id,at+79000);
  assert.equal(resumed.nextAlarm(at+79000),at+88000);
  resumed.tick(at+88000);
  assert.equal(resumed.game.turnDeadline,at+90000);
  resumed.tick(at+90000);
  assert.ok(resumed.game.phase !== phase || resumed.game.turn !== 1);
});

test('offline round end auto-deals exactly once after 15s, excluding time paused', () => {
  assert.equal(ROUND_END_OFFLINE_WAIT_MS,15000);
  for (const index of [0,1]) {
    const {room,game,host,members} = table('roundEnd');
    room.disconnect(members[index].id,now);
    assert.equal(room.nextAlarm(now),now+15000);
    let end = now+15000;
    if (index) {
      room.handle(host,{type:'pause'},now+1000);
      room.handle(host,{type:'resume'},now+6000);
      end += 5000;
    }
    room.tick(end-1); assert.equal(game.round,1);
    room.tick(end); room.tick(end+1);
    assert.equal(game.round,2);
    assert.equal(game.dealer,2);
    assert.equal(game.players[index].online,false);
  }
});

for (const [phase,mode] of [...phases,['roundEnd']]) test([phase,mode].filter(Boolean).join(' ') + ' unlimited requires a live host decision after grace', () => {
  const {room,game,actor,other,host} = table(phase,mode,0);
  const resolve = {type:'resolveDisconnected'};
  room.disconnect(actor.id,now);
  assert.throws(() => room.handle(host,resolve,now+19999));
  room.tick(now+90000);
  assert.equal(game.phase,phase);
  assert.equal(game.turnDeadline,null);
  assert.deepEqual(room.view(host,0,now+90000).lifecycle.disconnectIntervention.playerIds,[actor.id]);
  assert.throws(() => room.handle(other,resolve,now+90000),/房主/);
  assert.throws(() => room.handle(host,{type:'action', action:{type:'timeout'}},now+90000),/服务/);
  room.handle(host,{type:'pause'},now+90000);
  assert.throws(() => room.handle(host,resolve,now+90000),/暂停/);
  room.handle(host,{type:'resume'},now+96000);
  room.handle(host,resolve,now+96000);
  assert.equal(game.players[1].online,false);
  if (phase === 'bid') {
    assert.equal(game.players[1].bid,0);
    assert.equal(game.players[2].bid,null);
  } else if (phase === 'roundEnd') assert.equal(game.round,2);
  else if (phase === 'trump') assert.equal(game.trump,SUITS[0]);
  else assert.equal(game.trick.length,1);
  assert.throws(() => room.handle(host,resolve,now+96001));
});

test('countdowns cover the acting phases and offline deal, intervention offers two host-only choices', () => {
  const ui = mountUI();
  for (const [phase,mode] of [...phases,['roundEnd']]) {
    const {room,host,actor} = table(phase,mode);
    if (phase === 'roundEnd') room.disconnect(actor.id,now);
    const model = {...homeModel, isHost:true, me:host.id, networkReady:true, state:room.view(host,0,now)};
    assert.equal(deriveTableViewModel(model,now+1000).interactionState.countdown.remainingSeconds,
      phase === 'roundEnd' ? 14 : phase === 'trump' ? 29 : phase === 'play' ? 45 : 44);
    ui.renderUI(model);
    assert.ok(ui.find('#turn-countdown'));
  }
  const {room,host,actor} = table('play','public',0);
  room.disconnect(actor.id,now); room.tick(now+20000);
  const model = {...homeModel,isHost:true,me:host.id,networkReady:true,state:room.view(host,0,now+20000)};
  ui.renderUI(model);
  assert.ok(ui.find('#resolve-disconnected')); assert.ok(ui.find('#pause-wait'));
  ui.renderUI({...model,isHost:false});
  assert.equal(ui.find('#resolve-disconnected'),undefined);
});

test('one finished navigation, rematch/resume, inspection controls, global anchored chat and CN zero chat', () => {
  const ui = mountUI();
  const {room,host} = table('finished');
  for (const domestic of [true,false]) {
    const state = room.view(host);
    const model = {...homeModel,domestic,state,me:host.id,isHost:true,networkReady:true};
    ui.renderUI(model);
    for (const id of ['finished-lobby','table-scores','table-menu','rules','rematch']) assert.ok(ui.find('#'+id),id);
    assert.equal(ui.find('.game-toolbar'),undefined);
    assert.equal(ui.find('[data-lobby-navigation=""]'),undefined);
    assert.equal(!!ui.find('[data-chat-host=""]'),!domestic);
    ui.renderUI({...model,state:{...state,lifecycle:{paused:true}}});
    assert.ok(ui.find('#banner-resume'));
    assert.equal(ui.find('#rematch').getAttribute('disabled'), '');
  }
});

test('rules, product and exit prompts describe actual defaults, retention, and seat ownership', () => {
  const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const rules = read('src/ui/rules-modal.tsx'), product = read('PRODUCT.md'), main = read('src/main.js');
  for (const term of ['庄家逐轮顺时针轮换','选主阶段','三种预估','不限时','45 秒','30 秒','15 秒','小丑 → 数字牌 → 巫师',
    '最小合法墩数','第一个合法花色','20 秒累计冻结','10 秒重连保底','暂停等待','代为执行默认动作','全员在线','续赛投票',
    '60 秒或全员确认','跨局胜场','默认 3 人快速局','策略','简单','暂停不延长']) assert.ok(rules.includes(term),term);
  for (const term of ['30 分钟','4 小时','10 分钟','座位仍保留']) for (const text of [rules,product,main]) assert.ok(text.includes(term),term);
  assert.doesNotMatch(main,/放弃座位/);
  assert.match(product,/Global.*CN.*零聊天/);
  assert.match(main,/startPractice\(seconds = 0/);
  assert.match(read('src/styles/overlays.css'),/z-index: var\(--z-banner\)/);
});

test('a failed Node commit publishes no ready frame and rolls back its reserved slot', async t => {
  const {app, connect} = await nodeAdapter(t, 'global');
  const save = t.mock.method(app.store, 'save', () => { throw Error('simulated SQLite failure'); });
  const first = await connect(rooms[0]);
  await first.start();
  assert.deepEqual(first.sent, []);
  assert.deepEqual(app.store.all(), []);
  save.mock.restore();
  const second = await connect(rooms[1]);
  await second.start();
  assert.equal(second.sent[0].type, 'ready');
});

for (const edition of ['cn','global']) test('Node ' + edition + ' charges a create upgrade only once and reports 429 on both paths', async t => {
  const {connect} = await nodeAdapter(t, edition);
  const first = await connect(rooms[0], true);
  await first.start();
  for (let i = 1; i < 20; i++) {
    const denied = await connect(rooms[1]);
    await denied.start();
    assert.equal(denied.sent[0].status,503);
  }
  const limited = await connect(rooms[1]);
  await limited.start();
  assert.deepEqual(limited.sent[0], {type:'fatal',status:429,message:frequent});
  const http = await connect(rooms[1], true);
  assert.match(http.http,/^HTTP\/1.1 429/);
  assert.ok(http.http.includes(frequent));
  const returning = await connect(rooms[0]);
  await returning.start();
  assert.equal(returning.sent[0].type,'ready');
});

test('overlapping secret bid disconnects freeze once, preserve per-seat remainders and cannot authorize a stale intervention', () => {
  const {room,game,host,actor,other} = table('bid','secret');
  room.disconnect(actor.id,now);
  room.disconnect(other.id,now+5000);
  assert.throws(() => room.handle(host,{type:'action',action:{type:'bid',value:0}},now+5001), /断线保护/);
  room.join('key1',{},now+10000);
  assert.equal(game.turnDeadline,null);
  assert.equal(room.view(host,0,now+10000).lifecycle.reconnectPlayerId, other.id);
  room.tick(now+26000);
  assert.equal(game.turnDeadline,now+70000);
  assert.throws(() => room.handle(host,{type:'resolveDisconnected'},now+26000));
  const unlimited = table('bid','hidden',0);
  unlimited.room.disconnect(unlimited.actor.id,now);
  unlimited.room.tick(now+20000);
  unlimited.room.join('key1',{},now+21000);
  assert.throws(() => unlimited.room.handle(unlimited.host,{type:'action',action:{type:'resolveDisconnected'}},now+21000));
  assert.equal(unlimited.game.players[1].bid,null);
});

test('lobby and quick practice expose numeric presets, with the lobby choice locked for visitors', () => {
  const ui = mountUI(), calls = [];
  const actions = { changePracticeSeconds:seconds => calls.push(seconds), configureRules:(key,value) => calls.push([key,value]) };
  ui.renderUI({...homeModel,practiceSeconds:0,actions});
  const quick = ui.find('.timer-setting').find('select');
  assert.deepEqual(quick.children.map(option => option.textContent), ['不限时','30 秒','45 秒','60 秒','90 秒']);
  quick.value='90'; ui.dispatch('change',quick);
  const {room,host} = table('lobby');
  const model = {...homeModel,state:room.view(host),me:host.id,isHost:true,networkReady:true,lobbyPanel:'rules',actions};
  ui.renderUI(model);
  const setting = ui.find('.timer-setting').find('select');
  setting.value='0'; ui.dispatch('change',setting);
  assert.deepEqual(calls,[90,['turnSeconds',0]]);
  ui.renderUI({...model,isHost:false});
  assert.equal(setting.getAttribute('disabled'),'');
});
