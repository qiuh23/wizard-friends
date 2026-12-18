import type { GameView } from './types';
import { shortCard, suitName } from '../table-summary.js';

export const BANNER_MS = 1100;
export const TRIGGER_MS = 3500;
export type Notice = { id: string; text: string; expires: number };
export type Feedback = { banner?: Notice; feed: Notice[] };

function phaseLabel(state: GameView) {
  const round = `第 ${state.round} 轮`;
  switch (state.phase) {
    case 'trump': return round + ' · 发牌选主';
    case 'bid': return round + ' · 叫墩预测';
    case 'play': return '出牌阶段 · ' + (state.trump ? '主牌 ' + suitName(state.trump) : '无主牌');
    case 'trickEnd': return `本墩结算 · ${state.players[state.lastWinner]?.name} 赢墩`;
    case 'finished':
    case 'roundEnd': return round + '结算';
  }
}

function suspended({ lifecycle }: GameView) {
  return lifecycle?.paused || lifecycle?.reconnecting || lifecycle?.continuationVote;
}

// Expiry uses the local clock. Event age alone uses the server's clock.
export function deriveFeedback(prev: GameView | undefined, state: GameView, active: Feedback,
  { initial = false, now = Date.now(), serverNow = now }: { initial?: boolean; now?: number; serverNow?: number } = {}): Feedback {
  if (initial || !prev || suspended(state) || suspended(prev) || ['lobby', 'rules'].includes(state.phase) ||
      state.round < prev.round || (state.eventSeq ?? 0) < (prev.eventSeq ?? 0)) return { feed: [] };
  const changedRound = state.round !== prev.round;
  const fresh = (state.events ?? []).filter(e => e.round === state.round && e.seq > (prev.eventSeq ?? 0));
  const age = (time: number) => Math.max(0, serverNow - time);
  const feed = changedRound ? [] : active.feed.filter(item => item.expires > now);
  let banner = active.banner && active.banner.expires > now ? active.banner : undefined;
  if (changedRound || state.phase !== prev.phase) {
    const text = phaseLabel(state);
    const last = fresh.at(-1);
    const elapsed = last ? age(last.time) : 0;
    banner = text && elapsed < BANNER_MS ? {
      id: `${state.round}-${state.phase}-${state.completedTricks}`, text, expires: now + BANNER_MS - elapsed,
    } : undefined;
  }
  for (const event of fresh) {
    const elapsed = age(event.time);
    if (!(elapsed < TRIGGER_MS)) continue;
    let text;
    if (event.type === 'round' && state.reveal) text = '翻出主牌 · ' + shortCard(state.reveal);
    if (event.type === 'play' && event.player != null && state.players[event.player]) {
      const name = state.players[event.player].name;
      if (event.card?.kind === 'wizard') text = name + ' 打出巫师压制';
      if (event.card?.kind === 'jester') text = name + ' 打出小丑避让';
    }
    if (event.type === 'trickEnd' && event.winner != null && state.players[event.winner]) {
      text = `${state.players[event.winner].name} 收下第 ${event.completedTricks} 墩`;
    }
    if (text) feed.push({ id: String(event.seq), text, expires: now + TRIGGER_MS - elapsed });
  }
  return { banner, feed: feed.slice(-3) };
}
