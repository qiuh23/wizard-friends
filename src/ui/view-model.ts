import { bidStatus, bidSummary } from '../bid-status.js';
import { relativeSeat, visibleTargetState } from '../hand-model.js';
import { leadInfo } from '../table-summary.js';
import { actionableTurn } from '../turn-cue.js';
import { turnStatus } from '../turn-status.js';
import type { RoomModel, UIModel } from './types';

type FreezeReason = 'disconnected' | 'reconnecting' | 'continuation-vote' | 'paused' |
  'actor-offline' | 'pending-ack' | 'spectating' | 'waiting-others' | null;
type DockMode = 'trump' | 'bid' | 'play' | 'trickEnd' | 'roundEnd' | 'finished' | 'freeze' | 'wait' | 'spectating';
type Countdown = {
  visible: boolean; mode: 'turn' | 'reconnect' | 'paused' | 'syncing' | 'reconnecting-local' | 'unlimited' | 'hidden';
  text: string; label: string; urgent: boolean; remainingSeconds: number | null;
};
const hidden: Countdown = { visible: false, mode: 'hidden', text: '', label: '', urgent: false, remainingSeconds: null };
const seconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

function freeze(model: RoomModel): FreezeReason {
  const { state, me, spectating } = model;
  const connected = model.practice || model.networkReady;
  if (!connected) return model.disconnected ? 'disconnected' : 'reconnecting';
  const life = state.lifecycle;
  if (life?.continuationVote) return 'continuation-vote';
  if (life?.paused) return 'paused';
  if (life?.reconnecting) return 'actor-offline';
  if (model.pendingBid != null || model.pendingTrump != null || model.pendingPlay || model.pendingSettlement) return 'pending-ack';
  if (spectating) return 'spectating';
  return actionableTurn(state, me, { connected, spectating }) ? null : 'waiting-others';
}

/** Only this time-dependent part of the projection needs to run on clock ticks. */
export function projectCountdown({ state }: RoomModel, reason: FreezeReason, actorName: string, now: number): Countdown {
  const life = state.lifecycle;
  if (!['trump', 'bid', 'play', 'trickEnd', 'roundEnd'].includes(state.phase) || reason === 'continuation-vote') return hidden;
  const capsule = (mode: Countdown['mode'], text: string, remainingSeconds: number | null = null, label = text, urgent = false) =>
    ({ visible: true, mode, text, label, urgent, remainingSeconds });
  if (reason === 'disconnected' || reason === 'reconnecting') return capsule('reconnecting-local', reason === 'disconnected' ? '网络已断开' : '重连中');
  if (reason === 'paused') {
    const ms = state.phase === 'trickEnd' ? life?.reviewRemainingMs :
      state.phase === 'roundEnd' && state.players.every(p => p.online) ? life?.collectionRemainingMs : life?.remainingMs;
    const left = ms == null ? null : seconds(ms);
    const grace = life?.reconnectRemainingMs ? ` · 断线保护 ${seconds(life.reconnectRemainingMs)}s` : '';
    return capsule('paused', (left == null ? '已暂停' : `已暂停 · 剩余 ${left}s`) + grace, left);
  }
  const status = turnStatus(state, { now });
  if (reason === 'actor-offline') {
    const left = seconds(Number.isFinite(life?.reconnectUntil) ? life!.reconnectUntil! - now : life?.reconnectRemainingMs ?? 0);
    return capsule('reconnect', `${actorName} 断线保护 ${left}s`, left, status.label);
  }
  if (state.phase === 'trickEnd') return hidden;
  if (state.phase === 'roundEnd' && !Number.isFinite(state.turnDeadline)) {
    const deadline = life?.resultsDeadline ?? life?.collectionAt;
    if (deadline != null && (life?.resultsDeadline || state.players.every(p => p.online || p.bot))) {
      const left = seconds(deadline - now);
      return capsule('turn', `${left}s · ${life?.resultsDeadline ? '关房' : '发牌'}`, left);
    }
    if (!life?.disconnectIntervention) return hidden;
  }
  if (state.options?.turnSeconds === 0) return capsule('unlimited', life?.disconnectIntervention ? '等待房主处理' : '不限时');
  if (!Number.isFinite(state.turnDeadline)) return capsule('syncing', '同步中');
  const left = seconds(state.turnDeadline! - now);
  return capsule('turn', state.phase === 'roundEnd' ? `${left}s · 发牌` : `${left}s`, left, status.label, status.urgent);
}

function waitText(state: RoomModel['state'], reason: FreezeReason, name: string, countdown: Countdown) {
  switch (reason) {
    case null: return '';
    case 'disconnected': return '网络已断开，等待恢复连接';
    case 'reconnecting': return '连接恢复中，正在同步牌局与计时';
    case 'continuation-vote': return '正在进行到期续赛投票';
    case 'paused': return state.lifecycle?.pauseReason ? `已暂停 · ${state.lifecycle.pauseReason}` : '已暂停';
    case 'actor-offline': return countdown.text;
    case 'pending-ack': return '正在提交，等待房间确认';
    case 'spectating': return '观战中 · 仅公开信息';
  }
  if (state.phase === 'bid') {
    const bid = bidSummary(state);
    return 'predicted' in bid ? `等${name}叫墩 · 已叫 ${bid.predicted}/${bid.cardsPerRound}`
      : `等待预估 · 已交 ${bid.submittedCount}/${bid.totalPlayers} 人`;
  }
  return state.phase === 'trump' ? `等${name}选主` : state.phase === 'play' ? `等${name}出牌` : '等待下一阶段';
}

function dock(model: RoomModel, reason: FreezeReason): DockMode {
  const phase = model.state.phase;
  if (phase === 'trickEnd' || phase === 'roundEnd' || phase === 'finished') return phase;
  if (reason === 'spectating') return 'spectating';
  if (reason === 'waiting-others') return 'wait';
  if (phase === 'lobby' || phase === 'rules') return 'wait';
  if (reason === null || (reason === 'pending-ack' && !model.spectating &&
      (phase === 'bid' && model.pendingBid != null || phase === 'trump' && model.pendingTrump != null ||
       phase === 'play' && model.pendingPlay))) return phase;
  return 'freeze';
}

export function deriveTableViewModel(model: UIModel, nowMs = Date.now() + (model.serverClockOffset ?? 0)) {
  const { state, me, practice, networkReady, isHost, spectating } = model;
  const phase = state?.phase;
  const phaseShell = !state ? 'home' : phase === 'lobby' || phase === 'rules' ? 'lobby'
    : phase === 'roundEnd' || phase === 'finished' ? phase : 'playing';
  const room = model as RoomModel;
  const life = state?.lifecycle;
  const players = state?.players ?? [];
  const self = spectating ? -1 : players.findIndex(p => p.id === me);
  const simultaneous = phase === 'bid' && (state?.options?.predictionMode ?? 'public') !== 'public';
  const reconnectIndex = life?.reconnecting ? players.findIndex(p => p.id === life.reconnectPlayerId) : -1;
  const actorSeat = reconnectIndex >= 0 ? reconnectIndex : state && phaseShell === 'playing' &&
    phase !== 'trickEnd' && (!simultaneous || life?.reconnecting) && players[state.turn] ? state.turn : null;
  const actor = actorSeat === null ? null : players[actorSeat];
  const actorName = actor?.name ?? '当前玩家';
  const freezeReason = state ? freeze(room) : 'waiting-others';
  const countdown = state ? projectCountdown(room, freezeReason, actorName, nowMs) : hidden;
  const canHostResume = !!(isHost && !spectating && life?.paused && (practice || networkReady));
  const interactionState = {
    canAct: freezeReason === null, freezeReason, actorSeat, actorId: actor?.id ?? null, actorName, countdown,
    statusText: state ? waitText(state, freezeReason, actorName, countdown) : '', canHostResume,
    bannerAction: canHostResume ? 'resume' : null,
  };
  const lead = state && phaseShell !== 'lobby' ? leadInfo(state) : null;
  const active = phaseShell === 'playing' && phase !== 'trickEnd' && !simultaneous &&
    (freezeReason === null || freezeReason === 'waiting-others' || freezeReason === 'spectating');
  const seatStates = players.map((player, index) => ({
    id: player.id, index, relativeSeat: relativeSeat(index, self, players.length), isSelf: index === self,
    isDealer: index === state?.dealer, isLead: lead?.seat === index, leadLabel: lead?.seat === index ? lead.label : '',
    isActive: active && index === actorSeat && !!player.online, isOffline: !player.online,
    isReconnectTarget: !!life?.reconnecting && actorSeat === index,
    targetState: visibleTargetState(state, player), bidState: bidStatus(state, player.id, { connected: practice || networkReady }),
  }));
  const confirmAllowed = !!(life?.closeAfterRound && (phase === 'roundEnd' || phase === 'finished') &&
    (life.resultsDeadline === undefined || Number.isFinite(life.resultsDeadline)) &&
    self >= 0 && !players[self].bot);
  return {
    phaseShell, interactionState, dockMode: state ? dock(room, freezeReason) : 'wait', seatStates,
    showHand: !!state && !spectating && phaseShell === 'playing',
    northStatus: { round: state?.round, maxRounds: state?.maxRounds, trump: state?.trump, countdown },
    finishedShell: phaseShell === 'finished', confirmAllowed,
    canRematch: phaseShell === 'finished' && isHost && !spectating && !life?.closeAfterRound && freezeReason === 'waiting-others',
  } as const;
}
export type TableViewModel = ReturnType<typeof deriveTableViewModel>;
