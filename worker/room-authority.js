import { assignNickname, enforceRequest, migrateCNGame, nicknameFromId } from '../src/site-policy.js';
import { createGame, normalizeGame, addPlayer, act, botAction, viewFor, spectatorView, SUIT_NAMES, phaseDuration, requiredPlayers, TRICK_REVIEW_MS } from '../src/game.js';
import { appendPublicEvent } from '../src/spectator-events.js';

export { ROUND_END_OFFLINE_WAIT_MS } from '../src/game.js';
export const NORMAL_RETENTION_MS = 30 * 60 * 1000;
export const PAUSED_RETENTION_MS = 4 * 60 * 60 * 1000;
export const PRACTICE_RETENTION_MS = 10 * 60 * 1000;
export const CONTINUATION_MS = 60000;
export const RESULTS_MS = 60000;
export const RECONNECT_GRACE_MS = 20000;
export const RECONNECT_MIN_MS = 10000;
const playableRound = game => ['trump', 'bid', 'play', 'trickEnd'].includes(game.phase) && game.round > 0;
const clone = value => structuredClone(value);

// A serializable room controller. Its clock is supplied by the DO, so tests can
// exercise four-hour lifetimes without sleeping or changing the process clock.
export class RoomAuthority {
  constructor(record, now = Date.now(), edition = 'global') {
    this.edition = edition;
    this.record = record || {
      version: 2, game: createGame(), identities: {}, hostId: null,
      lifecycle: { paused: false, pauseReason: '', hostOfflineSince: null, retentionDeadline: null,
        pauseOfflineDeadline: null, continuationVote: null, closeAfterRound: false,
        resultsDeadline: null, resultsConfirmed: [], closed: false },
      reconnectUntil: {}, task: null, frozen: null, savedAt: now,
    };
    this.record.game.siteEdition = edition;
    normalizeGame(this.record.game);
    this.enforcePolicy();
    this.record.reconnectUntil ||= {};
    this.record.lifecycle.resultsConfirmed ||= [];
    this.syncClock(now);
  }
  enforcePolicy() {
    if (this.edition !== 'cn') return;
    migrateCNGame(this.game);
    if (this.life.pauseReason) this.life.pauseReason = '房主主动暂停';
    this.record.requests = (this.record.requests || []).filter(entry => { try { enforceRequest('cn', JSON.parse(entry.payload)); return true; } catch { return false; } });
  }
  get game() { return this.record.game; }
  get life() { return this.record.lifecycle; }
  get closed() { return this.life.closed; }
  hostOnline() { return this.game.players.find(p => p.id === this.record.hostId)?.online === true; }
  join(hash, { host = false, name = '', automaticName = false, nicknameId, spectator = false } = {}, now = Date.now()) {
    this.tick(now);
    if (this.closed) throw new Error('房间已关闭，旧链接不能重新开启牌局。');
    if (spectator) {
      const id = `spectator:${hash}`;
      if (this.edition === 'cn') {
        this.game.spectatorNames ||= {};
        if (!this.game.spectatorNames[id]) this.game.spectatorNames[id] = assignNickname({ id }, [...this.game.players, ...Object.values(this.game.spectatorNames)], nicknameId);
      }
      return { id, spectator: true, host: false };
    }
    let id = this.record.identities[hash];
    if (!id) {
      if (!host && !this.record.hostId) throw new Error('等待原房主迁移牌局，请稍后重新连接。');
      if (this.edition === 'cn' && (name || nicknameId != null && !nicknameFromId(nicknameId))) throw Error('当前站点仅接受固定昵称编号。');
      id = crypto.randomUUID();
      addPlayer(this.game, id, name, false, automaticName, nicknameId);
      this.record.identities[hash] = id;
    }
    if (host && this.record.hostId && this.record.hostId !== id) throw new Error('房主身份不匹配。');
    if (host) this.record.hostId = id;
    const player = this.game.players.find(p => p.id === id);
    if (!player) throw new Error('该身份已离开座位，不能恢复。');
    const returning = !player.online;
    player.online = true;
    delete this.record.reconnectUntil[id];
    if (id === this.record.hostId) {
      this.life.hostOfflineSince = null;
      if (!this.life.paused) this.life.retentionDeadline = null;
    }
    this.syncClock(now);
    if (returning) this.grantReconnectTime(id, now);
    this.schedule(now);
    return { id, host: id === this.record.hostId, spectator: false };
  }
  disconnect(id, now = Date.now()) {
    this.tick(now);
    const player = this.game.players.find(p => p.id === id);
    if (!player || !player.online || player.bot || this.closed) return;
    player.online = false;
    this.record.reconnectUntil[id] = now + RECONNECT_GRACE_MS;
    if (id === this.record.hostId) {
      this.life.hostOfflineSince = now;
      if (this.life.paused) {
        this.life.pauseOfflineDeadline ??= now + PAUSED_RETENTION_MS;
        this.life.retentionDeadline = this.life.pauseOfflineDeadline;
      } else this.life.retentionDeadline = now + NORMAL_RETENTION_MS;
    }
    this.syncClock(now); this.schedule(now);
  }
  protections() {
    return this.record.turnProtection ? [this.record.turnProtection, ...(this.record.otherProtections || [])] : [];
  }
  held(now) {
    return this.life.paused || !!this.life.continuationVote || this.protections().some(p => p.holdUntil > now);
  }
  syncProtection(now) {
    const g = this.game;
    const paused = this.life.paused || !!this.life.continuationVote;
    const protectedPhase = !this.closed && (g.phase !== 'roundEnd' || (!g.options.turnSeconds && !this.life.closeAfterRound));
    const actors = protectedPhase ? requiredPlayers(g).filter(p => !p.bot) : [];
    const previous = this.protections();
    let thawAt = null;
    // Parallel bids share the phase clock. Each outstanding seat spends its
    // own grace in parallel, including when a different seat reconnects.
    const next = actors.map(player => {
      const scope = g.phase === 'play' ? `${g.round}:${g.completedTricks}:${g.trick.length}:${g.turn}`
        : `${g.phase}:${g.round}:${player.id}`;
      let protection = previous.find(p => p.scope === scope);
      if (!protection) {
        const legacy = g.phase === 'play' && !previous.length && this.record.frozen && !paused && !player.online
          ? this.record.reconnectUntil[player.id] : null;
        protection = { scope, freezeRemainingMs: Number.isFinite(legacy) ? 8000 : RECONNECT_GRACE_MS,
          reconnectCreditMs: RECONNECT_MIN_MS, holdStartedAt: Number.isFinite(legacy) ? legacy - 8000 : null,
          holdUntil: Number.isFinite(legacy) ? legacy : null };
      }
      protection.playerId = player.id;
      if (Number.isFinite(protection.holdUntil)) {
        const end = Math.min(now, protection.holdUntil);
        protection.freezeRemainingMs = Math.max(0, protection.freezeRemainingMs - Math.max(0, end - protection.holdStartedAt));
        protection.holdStartedAt = end;
        if (paused || player.online || now >= protection.holdUntil) {
          thawAt = Math.max(thawAt ?? end, end);
          protection.holdUntil = protection.holdStartedAt = null;
        }
      }
      if (!paused && !player.online && protection.freezeRemainingMs > 0 && protection.holdUntil == null) {
        protection.holdStartedAt = now;
        protection.holdUntil = now + protection.freezeRemainingMs;
      }
      return protection;
    });
    this.record.turnProtection = next[0] ?? null;
    this.record.otherProtections = next.slice(1);
    if (paused && this.record.frozen && thawAt != null && thawAt < now) {
      for (const key of ['remaining', 'taskRemaining']) {
        if (this.record.frozen[key] != null) this.record.frozen[key] = Math.max(0, this.record.frozen[key] - (now - thawAt));
      }
    }
    return thawAt ?? now;
  }
  disconnectIntervention(now) {
    if (this.closed || this.game.options.turnSeconds || this.life.closeAfterRound || this.held(now)) return null;
    const offline = requiredPlayers(this.game).filter(p => !p.bot && !p.online);
    if (!offline.length || !offline.every(player => this.protections().some(p => p.playerId === player.id && p.freezeRemainingMs === 0))) return null;
    return { phase: this.game.phase, playerIds: offline.map(p => p.id) };
  }
  grantReconnectTime(id, now) {
    const protection = this.protections().find(p => p.playerId === id);
    if (!protection || !this.game.options.turnSeconds || this.game.phase === 'roundEnd') return;
    const remaining = this.record.frozen?.remaining ?? (Number.isFinite(this.game.turnDeadline) ? Math.max(0, this.game.turnDeadline - now) : null);
    if (remaining == null) return;
    // A return with ample time needs no credit. Once topped up, the same
    // opportunity cannot be extended by disconnecting again.
    if (protection.reconnectCreditMs !== RECONNECT_MIN_MS) return;
    const extra = Math.min(protection.reconnectCreditMs, Math.max(0, RECONNECT_MIN_MS - remaining));
    if (!extra) return;
    protection.reconnectCreditMs = 0;
    if (this.record.frozen) this.record.frozen.remaining = remaining + extra;
    else this.game.turnDeadline = now + remaining + extra;
  }
  syncCollection(now) {
    const done = ['trickEnd', 'roundEnd', 'finished'].includes(this.game.phase);
    if (!done || !this.game.trick.length || this.closed) {
      this.record.collection = null;
      if (this.record.frozen) this.record.frozen.collectionRemaining = null;
      return;
    }
    const scope = `${this.game.round}:${this.game.completedTricks}`;
    if (this.record.collection?.scope === scope && Number.isFinite(this.record.collection.at)) return;
    const event = this.game.events?.findLast(event => event.type === 'trickEnd' &&
      event.round === this.game.round && event.completedTricks === this.game.completedTricks);
    const at = this.game.phase === 'trickEnd' && Number.isFinite(this.record.task?.at)
      ? this.record.task.at : Number.isFinite(event?.time) ? event.time + TRICK_REVIEW_MS : null;
    this.record.collection = Number.isFinite(at) ? { scope, at } : null;
    // Old records have no persisted presentation remainder. Their event age
    // gives a settled pose rather than starting a fresh animation on recovery.
    if (this.record.frozen) this.record.frozen.collectionRemaining = this.game.phase === 'trickEnd' && Number.isFinite(this.record.frozen.taskRemaining)
      ? this.record.frozen.taskRemaining : this.record.collection ? Math.max(0, this.record.collection.at - now) : null;
  }
  syncClock(now) {
    this.syncCollection(now);
    const duration = this.closed || (this.life.closeAfterRound && this.game.phase === 'roundEnd') ? null : phaseDuration(this.game);
    if (duration == null) {
      this.game.turnDeadline = null;
      if (this.record.frozen) this.record.frozen.remaining = null;
    } else if (this.record.frozen) {
      this.record.frozen.remaining ??= duration;
    } else if (!Number.isFinite(this.game.turnDeadline)) this.game.turnDeadline = now + duration;
    const thawAt = this.syncProtection(now);
    const held = this.held(now);
    if (held && !this.record.frozen) {
      this.record.frozen = {
        remaining: Number.isFinite(this.game.turnDeadline) ? Math.max(0, this.game.turnDeadline - now) : null,
        taskRemaining: this.record.task ? Math.max(0, this.record.task.at - now) : null,
        collectionRemaining: this.record.collection ? Math.max(0, this.record.collection.at - now) : null,
      };
      this.game.turnDeadline = null;
    } else if (!held && this.record.frozen) {
      if (duration != null) this.game.turnDeadline = thawAt + this.record.frozen.remaining;
      if (this.record.task && this.record.frozen.taskRemaining != null) this.record.task.at = thawAt + this.record.frozen.taskRemaining;
      if (this.record.collection && this.record.frozen.collectionRemaining != null) this.record.collection.at = thawAt + this.record.frozen.collectionRemaining;
      this.record.frozen = null;
    }
  }
  execute(actor, action, now, system = false) {
    enforceRequest(this.edition, action);
    if (!system && ['timeout', 'resolveDisconnected'].includes(action?.type)) throw new Error('自动出牌仅由房间服务执行。');
    if (this.life.closeAfterRound && ['configure', 'start', 'rematch'].includes(action?.type)) throw new Error('续赛仅完成当前轮，结果确认后关闭。');
    if (this.life.closeAfterRound && action?.type === 'next' && this.game.phase !== 'trickEnd') throw new Error('当前轮结束后关闭房间。');
    if (!system && action?.type === 'next' && ['trickEnd', 'roundEnd'].includes(this.game.phase) && now < (this.record.collection?.at ?? this.record.task?.at ?? now)) throw new Error('请先看完本墩结算，稍后会自动继续。');
    this.enforcePolicy();
    const before = spectatorView(this.game);
    const frozenDeadline = this.game.turnDeadline;
    const phase = this.game.phase, turn = this.game.turn;
    const host = this.game.players[0], wasOnline = host?.online;
    try {
      if (system && host) host.online = true;
      act(this.game, actor, action, undefined, now);
    } finally { if (system && host) host.online = wasOnline; }
    if (['chat', 'rename'].includes(action.type)) this.game.turnDeadline = frozenDeadline;
    this.recordPublicAction(before, actor, action, now);
    if (this.game.phase !== phase || this.game.turn !== turn) this.record.task = null;
    if (['roundEnd', 'finished'].includes(this.game.phase) && this.life.closeAfterRound) {
      this.life.resultsDeadline ??= now + RESULTS_MS;
      this.life.resultsConfirmed ||= [];
    }
    // A seat may have disconnected before it becomes active. Freeze its full
    // newly assigned budget as soon as the previous action hands it the turn.
    this.syncClock(now);
  }
  recordPublicAction(before, actor, action, now) {
    const after = spectatorView(this.game);
    const member = after.players.find(p => p.id === actor), name = member?.name || '玩家';
    const append = text => {appendPublicEvent(this.game,text,now);this.game.publicEvents.at(-1).source={actor,type:action.type,...(action.type==='rename'?{previousName:before.players.find(p=>p.id===actor)?.name,name}: {})};};
    const cardLabel = card => card.kind === 'wizard' ? '巫师 W' : card.kind === 'jester' ? '小丑 J' : `${SUIT_NAMES[card.suit]?.split(' · ')[0]} ${card.rank}`;
    if (['timeout', 'resolveDisconnected'].includes(action.type) && before.phase === 'trump') {
      append(`自动选择主牌：${SUIT_NAMES[after.trump]?.split(' · ')[0]}`);
    } else if (['timeout', 'resolveDisconnected'].includes(action.type) && before.phase === 'bid') {
      for (const p of after.players) if (p.bidSubmitted && !before.players.find(x => x.id === p.id)?.bidSubmitted) append(`${p.name} 已按默认规则预估`);
    } else if (before.phase === 'play' && ['play', 'timeout', 'resolveDisconnected'].includes(action.type)) {
      const play = after.trick.at(-1);
      if (play) append(`${after.players[play.player]?.name} ${action.type === 'timeout' ? '超时自动出牌' : action.type === 'resolveDisconnected' ? '离线代出' : '出牌'}：${cardLabel(play.card)}`);
    } else if (action.type === 'bid') append(member?.bid == null ? `${name} 已提交预估` : `${name} 预估 ${member.bid} 墩`);
    else if (action.type === 'trump') append(`${name} 选择主牌：${SUIT_NAMES[after.trump]?.split(' · ')[0]}`);
    else if (action.type === 'rename') append(`${before.players.find(p => p.id === actor)?.name || '玩家'} 改名为 ${name}`);
    else if (action.type === 'chat') { append(`${name} 发送消息：${action.text.trim()}`); const event=this.game.publicEvents.at(-1); event.source={chatSeq:this.game.chatSeq,actor}; }
    else if (action.type === 'configure') append('房主更新了整局规则');
    else if (action.type === 'rematch') append('房主开启新的一局');
    if (after.round > before.round) append(`第 ${after.round} 轮开始，每人 ${after.cardsPerRound} 张牌`);
    else if (action.type === 'next') append(`下一墩开始，${after.players[after.turn]?.name} 先出牌`);
    if (after.completedTricks > (before.completedTricks || 0) && after.lastWinner != null) append(`${after.players[after.lastWinner]?.name} 赢下第 ${after.completedTricks} 墩`);
    if (after.history.length > before.history.length) append(`第 ${after.round} 轮结算：${after.history.at(-1).result.map(result => `${after.players.find(p => p.id === result.id)?.name} ${result.delta >= 0 ? '+' : ''}${result.delta} 分`).join('，')}`);
  }
  handle(identity, message, now = Date.now()) {
    enforceRequest(this.edition, message);
    if (this.closed) throw new Error('房间已关闭。');
    const player = this.game.players.find(p => p.id === identity.id);
    if (identity.spectator || !player?.online) throw new Error('观众不能执行玩家操作。');
    const host = identity.id === this.record.hostId;
    const resolving = message.type === 'resolveDisconnected' || (message.type === 'action' && message.action?.type === 'resolveDisconnected');
    const controls = ['pause', 'resume', 'dissolve', 'addbot', 'remove'];
    if ((resolving || controls.includes(message.type)) && !host) throw new Error('只有房主可以执行此操作。');
    if (message.type === 'dissolve') { this.close('房主已解散房间。'); return; }
    if (message.type === 'leave') { this.disconnect(identity.id, now); return; }
    if (message.type === 'continuationVote') {
      const vote = this.life.continuationVote;
      if (!vote || now >= vote.deadline || !vote.voters.includes(identity.id) || typeof message.accept !== 'boolean') throw new Error('当前不能参与续赛投票。');
      if (vote.accepted.includes(identity.id)) throw new Error('你已确认续赛。');
      if (!message.accept) { this.close('续赛投票未获全员同意，房间已关闭。'); return; }
      vote.accepted.push(identity.id);
      if (vote.voters.every(id => vote.accepted.includes(id))) {
        this.life.continuationVote = null; this.life.closeAfterRound = true;
        this.life.paused = false; this.life.pauseReason = '';
        this.syncClock(now);
      }
      this.schedule(now); return;
    }
    if (message.type === 'confirmResults') {
      if (!this.life.resultsDeadline) throw new Error('当前没有待确认的续赛结果。');
      if (!this.life.resultsConfirmed.includes(identity.id)) this.life.resultsConfirmed.push(identity.id);
      const online = this.game.players.filter(p => !p.bot && p.online);
      if (online.every(p => this.life.resultsConfirmed.includes(p.id))) this.close('续赛结果已确认，房间已关闭。');
      return;
    }
    if (message.type === 'pause') {
      if (this.life.closeAfterRound || this.life.continuationVote) throw new Error('续赛投票或收尾期间不能另行暂停。');
      if (!this.life.paused) {
        this.life.paused = true;
        this.life.pauseReason = this.edition === 'cn' ? '房主主动暂停' : typeof message.reason === 'string' && message.reason.trim() ? message.reason.trim().slice(0, 100) : '房主主动暂停';
        this.life.pauseOfflineDeadline = null;
        this.syncClock(now);
      }
      return;
    }
    if (message.type === 'resume') {
      if (this.life.continuationVote) throw new Error('已开始续赛投票，房主返回不会取消投票。');
      this.life.paused = false; this.life.pauseReason = ''; this.life.pauseOfflineDeadline = null;
      this.life.retentionDeadline = this.hostOnline() ? null : now + NORMAL_RETENTION_MS;
      this.syncClock(now); this.schedule(now); return;
    }
    const social = message.type === 'action' && ['chat', 'rename'].includes(message.action?.type);
    if (this.life.continuationVote && !social) throw new Error('请先完成续赛投票。');
    if (this.life.paused && !social) throw new Error('房间已暂停，牌局和剩余时间已保留。');
    if (!social && !resolving && this.held(now)) throw new Error('断线保护中，请等待重连。');
    if (resolving) {
      this.syncClock(now);
      if (!this.disconnectIntervention(now)) throw new Error('当前没有可代为操作的离线玩家。');
      this.execute(identity.id, { type: 'resolveDisconnected' }, now, true);
    } else if (message.type === 'addbot') {
      const count = message.fill === true ? Math.max(0, 3 - this.game.players.length) : 1;
      for (let i = 0; i < count; i++) {
        addPlayer(this.game, crypto.randomUUID(), '', true, true);
        this.game.players.at(-1).botDifficulty = message.difficulty === 'simple' ? 'simple' : 'smart';
      }
    } else if (message.type === 'remove') {
      if (this.game.phase !== 'lobby' || message.id === this.record.hostId) throw new Error('只能在大厅移除其他玩家。');
      const index = this.game.players.findIndex(p => p.id === message.id);
      if (index < 0) throw new Error('没有这个席位。');
      this.game.players.splice(index, 1);
      for (const [hash, id] of Object.entries(this.record.identities)) if (id === message.id) delete this.record.identities[hash];
    } else if (message.type === 'action') this.execute(identity.id, message.action, now);
    else throw new Error('不支持的房间操作。');
    this.schedule(now);
  }
  close(reason) {
    this.life.closed = true; this.life.closeReason = reason;
    this.life.paused = false; this.life.continuationVote = null;
    this.game.turnDeadline = null; this.record.task = null; this.record.frozen = null; this.record.collection = null; this.record.turnProtection = null; this.record.otherProtections = [];
  }
  expire(now) {
    if (this.closed) return;
    const vote = this.life.continuationVote;
    if (vote) {
      if (now >= vote.deadline) this.close('60 秒续赛投票未获全员确认，房间已关闭。');
      return;
    }
    if (this.life.closeAfterRound) {
      if (this.life.resultsDeadline && now >= this.life.resultsDeadline) this.close('续赛结果展示期限已到，房间已关闭。');
      return;
    }
    if (this.hostOnline() || !this.life.retentionDeadline || now < this.life.retentionDeadline) return;
    const voters = this.game.players.filter(p => p.online && !p.bot).map(p => p.id);
    if (!voters.length || !playableRound(this.game)) { this.close('保留期限已到，房间已关闭。'); return; }
    this.life.continuationVote = { deadline: now + CONTINUATION_MS, voters, accepted: [] };
    this.syncClock(now);
  }
  automaticAction(now) {
    if (this.game.phase === 'trickEnd') return { actor: this.record.hostId, action: { type: 'next' } };
    if (this.game.phase === 'roundEnd' && !this.life.closeAfterRound && this.game.players.every(p => p.online)) return { actor: this.record.hostId, action: { type: 'next' } };
    if (['roundEnd', 'finished'].includes(this.game.phase)) return null;
    for (const p of this.game.players) {
      if (!p.bot && !(this.life.closeAfterRound && !p.online)) continue;
      if (!p.online && (this.record.reconnectUntil[p.id] || 0) > now) continue;
      const shadow = clone(this.game);
      const candidate = shadow.players.find(x => x.id === p.id);
      candidate.bot = true; candidate.online = true;
      const action = botAction(shadow, p.id);
      if (action) return { actor: p.id, action, substitute: !p.bot };
    }
    return null;
  }
  schedule(now) {
    if (this.closed || this.held(now)) return;
    const next = this.automaticAction(now);
    if (!next) { this.record.task = null; return; }
    const signature = `${this.game.phase}:${this.game.round}:${this.game.turn}:${this.game.trick.length}:${next.actor}`;
    if (this.record.task?.signature !== signature) {
      const result = ['trickEnd', 'roundEnd'].includes(this.game.phase);
      this.record.task = { signature, at: result ? this.record.collection?.at ?? now + TRICK_REVIEW_MS : now + 750 };
    }
  }
  tick(now = Date.now()) {
    this.expire(now);
    if (this.closed) return;
    this.syncClock(now);
    if (this.held(now)) return;
    if (Number.isFinite(this.game.turnDeadline) && now >= this.game.turnDeadline) {
      this.execute(this.record.hostId, { type: 'timeout' }, now, true);
    } else if (this.record.task && now >= this.record.task.at) {
      const next = this.automaticAction(now); this.record.task = null;
      if (next) {
        const p = this.game.players.find(x => x.id === next.actor), online = p?.online;
        try { if (p) p.online = true; this.execute(next.actor, next.action, now, true); }
        finally { if (p) p.online = online; }
      }
    }
    this.schedule(now);
  }
  nextAlarm(now = Date.now()) {
    if (this.closed) return null;
    const values = [];
    if (!this.hostOnline() && !this.life.closeAfterRound && !this.life.continuationVote && this.life.retentionDeadline) values.push(this.life.retentionDeadline);
    if (this.life.continuationVote) values.push(this.life.continuationVote.deadline);
    if (this.life.resultsDeadline) values.push(this.life.resultsDeadline);
    if (this.life.closeAfterRound) for (const until of Object.values(this.record.reconnectUntil)) if (until > now) values.push(until);
    if (!this.held(now)) {
      if (Number.isFinite(this.game.turnDeadline)) values.push(this.game.turnDeadline);
      if (this.record.task) values.push(this.record.task.at);
    } else for (const p of this.protections()) if (p.holdUntil > now) values.push(p.holdUntil);
    return values.length ? Math.max(now + 1, Math.min(...values)) : null;
  }
  view(identity, spectators = 0, now = Date.now()) {
    this.enforcePolicy();
    const result = identity.spectator ? spectatorView(this.game) : viewFor(this.game, identity.id);
    result.spectatorCount = spectators;
    const pending = this.protections().filter(p => p.holdUntil > now ||
      (this.life.paused && p.freezeRemainingMs > 0 && this.game.players.some(x => x.id === p.playerId && !x.online)));
    const waiting = pending.sort((a, b) => (b.holdUntil ?? b.freezeRemainingMs) - (a.holdUntil ?? a.freezeRemainingMs))[0];
    result.lifecycle = {
      paused: this.life.paused, pauseReason: this.life.pauseReason,
      hostOffline: !this.hostOnline(), hostOfflineSince: this.life.hostOfflineSince,
      retentionDeadline: this.life.retentionDeadline,
      retentionMs: this.life.paused ? PAUSED_RETENTION_MS : NORMAL_RETENTION_MS,
      continuationVote: this.life.continuationVote ? clone(this.life.continuationVote) : null,
      closeAfterRound: this.life.closeAfterRound, resultsDeadline: this.life.resultsDeadline,
      resultsConfirmed: [...this.life.resultsConfirmed],
      remainingMs: this.record.frozen?.remaining ?? (Number.isFinite(this.game.turnDeadline) ? Math.max(0, this.game.turnDeadline - now) : null),
      nextTrickAt: this.game.phase === 'trickEnd' ? this.record.task?.at ?? null : null,
      reviewRemainingMs: this.game.phase === 'trickEnd' ? this.record.frozen?.taskRemaining ?? Math.max(0, (this.record.task?.at ?? now) - now) : null,
      collectionAt: this.record.frozen ? null : this.record.collection?.at ?? null,
      collectionRemainingMs: this.record.frozen?.collectionRemaining ?? (this.record.collection ? Math.max(0, this.record.collection.at - now) : null),
      reconnecting: !!waiting && !this.life.paused && !this.life.continuationVote,
      reconnectUntil: waiting?.holdUntil ?? null,
      reconnectPlayerId: waiting?.playerId ?? null,
      reconnectRemainingMs: waiting?.holdUntil != null ? Math.max(0, waiting.holdUntil - now) : waiting?.freezeRemainingMs ?? 0,
      disconnectIntervention: this.disconnectIntervention(now),
      closed: this.closed,
    };
    if (this.held(now)) { result.legal = []; result.canBid = false; result.bids = []; }
    return result;
  }
}
