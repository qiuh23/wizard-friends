import { bidSummary } from '../bid-status.js';
import { leadSuit, winner } from '../game.js';
import { shortCard, suitName } from '../table-summary.js';
import type { GameView, Suit } from './types';

type Hint = { text: string; risk: 'safe' | 'caution' | 'danger' };

export function deriveTacticalHelper(state: GameView, me: string): Hint | null {
  const player = state.players.find(p => p.id === me);
  const life = state.lifecycle;
  if (!player || life?.paused || life?.reconnecting || life?.continuationVote) return null;
  if (state.phase === 'bid' && state.canBid) {
    const summary = bidSummary(state);
    const { submittedCount, totalPlayers, cardsPerRound, forbidden } = summary;
    if (!('predicted' in summary)) return {
      text: `已交 ${submittedCount}/${totalPlayers} 人 · 本轮 ${cardsPerRound} 墩`, risk: 'safe',
    };
    const base = `全桌已叫 ${summary.predicted}/${cardsPerRound} 墩`;
    if (forbidden != null) return { text: `${base} · 尾家禁叫 ${forbidden} 墩`, risk: 'danger' };
    const { diff } = summary;
    if (!submittedCount || !diff) return { text: base, risk: 'safe' };
    return { text: base + (diff > 0 ? ` · 超叫 +${diff}` : ` · 缺口 ${-diff}`), risk: 'caution' };
  }
  if (state.phase !== 'play' || state.players[state.turn] !== player) return null;
  const { trick, trump, options: { deckMode } } = state;
  const lead: Suit | null = leadSuit(trick, deckMode);
  const mustFollow = lead && player.hand?.some(c => c.kind === 'number' && c.suit === lead);
  const rule = !trick.length ? '领出 · 任意出牌' : !lead ? '无领出花色 · 任意出牌'
    : mustFollow ? `须跟 ${suitName(lead)}` : `缺${suitName(lead)} · 任意出牌`;
  const best = trick.length ? winner(trick, trump, deckMode) : null;
  const card = trick.find(play => play.player === best)?.card;
  const contested = card?.kind === 'wizard' || (trump && card?.suit === trump);
  const { won, bid } = player;
  const forced = state.legal?.length === 1 && player.hand?.find(c => c.id === state.legal[0]);
  const forcedWin = forced && card && winner([...trick, { player: state.turn, card: forced }], trump, deckMode) === state.turn;
  const danger = bid != null && (won > bid || (won === bid && (mustFollow || forcedWin)));
  return { text: rule + (card ? ` · 当前最大：${shortCard(card)}` : ''),
    risk: danger ? 'danger' : mustFollow || contested ? 'caution' : 'safe' };
}
