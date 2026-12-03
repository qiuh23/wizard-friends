import { predictionState } from './hand-model.js';
import { shortSeatName } from './table-layout.js';
import { winner, SUIT_NAMES } from './game.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = value => `${value >= 0 ? '+' : ''}${value}`;

const avatarColors = ['#94d6cb', '#eeb9a4', '#a9caff', '#f1d37b', '#c9b4ec', '#b9d59a'];
export function seatColor(index) { return avatarColors[index % avatarColors.length]; }

/**
 * @template {{score: number}} T
 * @param {readonly T[]} players
 */
export function rankPlayers(players) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  let rank = 1;
  return sorted.map((player, index) => {
    if (index && player.score !== sorted[index - 1].score) rank = index + 1;
    return { player, rank, tiedFirst: rank === 1 && sorted[1]?.score === player.score };
  });
}

export function scrollScorePanelToPlayer(panel, playerId) {
  const scroller = panel?.querySelector('.score-ledger .history-scroll');
  if (!scroller) return false;
  const targetTh = [...scroller.querySelectorAll('th[data-player-col]')].find(th => th.dataset.playerCol === playerId);
  if (!targetTh) return false;
  const firstTh = scroller.querySelector('thead th:first-child');
  const stickyWidth = firstTh?.offsetWidth || 0;
  const maxScroll = scroller.scrollWidth - scroller.clientWidth;
  panel.scrollTop = 0;
  scroller.scrollLeft = Math.max(0, Math.min(maxScroll, targetTh.offsetLeft - stickyWidth - 8));
  return true;
}

export function leadInfo(state) {
  const count = state.players.length, first = (state.dealer + 1) % count;
  if (state.phase === 'finished') return null;
  if (state.phase === 'roundEnd') return { seat: (first + 1) % count, label: '下轮首攻' };
  if (state.phase === 'trickEnd') return { seat: state.lastWinner, label: '下墩先手' };
  if (['trump', 'bid'].includes(state.phase)) return { seat: first, label: '首墩先手' };
  return { seat: state.trick[0]?.player ?? state.turn, label: '本墩首攻' };
}
export function playerTotals(state, id) {
  const settled = state.history.flatMap(h => h.result.filter(r => r.id === id));
  const player = state.players.find(p => p.id === id);
  const currentSettled = state.history.some(h => h.round === state.round);
  return {
    tricks: settled.reduce((sum, r) => sum + r.won, 0) + (currentSettled ? 0 : player?.won ?? 0),
    exactRounds: settled.filter(r => r.bid === r.won).length,
    matchWins: player?.matchWins ?? 0,
  };
}
export function winnerReason(trick, trump, deckMode = 'standard') {
  if (!trick.length) return '';
  const winning = trick.find(play => play.player === winner(trick, trump, deckMode)).card;
  if (winning.kind === 'wizard') return '最先打出的巫师获胜，后出的巫师不能超过它。';
  if (winning.kind === 'jester') return '本墩全是小丑，最先出的小丑获胜。';
  if (deckMode === 'mono') {
    const tied = trick.filter(play => play.card.kind === 'number' && play.card.rank === winning.rank).length > 1;
    return `单色牌库比较数字，最大点数 ${winning.rank} 获胜${tied ? '；同点数时先出者胜' : ''}。`;
  }
  const suit = SUIT_NAMES[winning.suit].split(' · ')[0];
  return winning.suit === trump ? `本墩没有巫师，最大的${suit}色主牌 ${winning.rank} 获胜。` : `本墩没有巫师或主牌，首攻${suit}色中最大的 ${winning.rank} 获胜。`;
}
/** @param {import('./ui/types').GameView} state */
export function scoreHistoryRows(state) {
  const rows = state.history.map(h => ({ ...h, settled: true }));
  if (state.round && !rows.some(h => h.round === state.round)) rows.push({ round: state.round, settled: false, result: state.players.map(p => ({ id: p.id, bid: p.bid, won: p.won, total: p.score, bidSubmitted: p.bidSubmitted, delta: 0 })) });
  return rows;
}
export function scoreHistoryHTML(state, me, focusId) {
  const columnClass = id => [id === me && 'ledger-self', id === focusId && 'ledger-focus'].filter(Boolean).join(' ');
  const headings = state.players.map((p, i) => `<th scope="col" class="${columnClass(p.id)}" data-player-col="${escape(p.id)}" title="${escape(p.name)}">${escape(shortSeatName(p.name, i, p.id === me, false))}</th>`);
  const rows = scoreHistoryRows(state).map(h => {
    const cells = state.players.map(p => {
      const r = h.result.find(row => row.id === p.id);
      if (!r) return '<td>—</td>';
      const target = predictionState(r);
      const mark = target === 'matched' ? '✓' : target === 'over' ? '✕' : '';
      const delta = h.settled ? signed(r.delta) : '…';
      return `<td class="${columnClass(p.id)}" data-player-col="${escape(p.id)}" title="累计 ${r.total} 分" aria-label="实赢 ${r.won}，预测 ${r.bid ?? '未公开'}，得分 ${delta}，累计 ${r.total}"><div class="ledger-cell"><span class="prediction" data-target-state="${target}">${r.won}/${r.bid ?? '—'}<i aria-hidden="true">${mark}</i></span><b>${delta}</b></div></td>`;
    });
    return `<tr><th scope="row">R${h.round}</th>${cells.join('')}</tr>`;
  });
  return `<section class="score-ledger"><p class="ledger-hint">上行实赢/预测，下行本轮得分。</p><div class="history-scroll" role="region" tabindex="0" aria-label="逐轮明细，可横向滚动"><table><thead><tr><th scope="col">轮次</th>${headings.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`;
}
