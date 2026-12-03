import type { CSSProperties } from 'react';
import { rankPlayers, seatColor } from '../table-summary.js';
import { shortSeatName } from '../table-layout.js';
import type { RoomModel } from './types';
import { Icon } from './primitives';

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}`;

/** Presentation consumes the permitted view; the room authority advances play. */
export function Settlement({ model }: { model: RoomModel }) {
  const { state, me, isHost, spectating, pendingSettlement: pending } = model;
  if (!['trickEnd', 'roundEnd', 'finished'].includes(state.phase)) return null;
  const roundEnd = state.phase !== 'trickEnd', finished = state.phase === 'finished';
  const confirmAllowed = Boolean(
    roundEnd &&
    state.lifecycle?.closeAfterRound &&
    (state.lifecycle?.resultsDeadline === undefined || Number.isFinite(state.lifecycle?.resultsDeadline))
  );
  const player = state.players.find(p => p.id === me);
  const finalRound = state.history.at(-1)?.round === state.round ? state.history.at(-1) : undefined;
  const own = finalRound?.result.find(r => r.id === me);
  const lastWinner = state.players[state.lastWinner]?.name;
  if (!finished && !confirmAllowed) {
    const wait = state.lifecycle?.paused ? '已暂停' : !roundEnd ? '下一墩'
      : state.lifecycle?.closeAfterRound ? '等待玩家确认结果'
      : state.players.some(p => !p.online) ? '等待重连' : '下轮自动发牌';
    const label = roundEnd ? `第 ${state.round} 轮结算${own ? `，实赢 ${own.won}，预测 ${own.bid}，得分 ${signed(own.delta)}，累计 ${own.total}` : ''}` : `${lastWinner} 赢得本墩`;
    return <div className={`table-result${roundEnd && own ? own.bid === own.won ? ' result-hit' : ' result-miss' : ''}`} role="status" aria-label={label} data-has-deltas={roundEnd && finalRound?.result?.length ? 'true' : undefined}>
      <div className="table-result-headline">
        {roundEnd ? own && <><span className="result-icon"><Icon name={own.bid === own.won ? 'check' : 'miss'} />{own.bid === own.won ? '命中' : '未中'}</span><strong>{signed(own.delta)}</strong></> : <span className="result-icon"><Icon name="trophy" /><span className="trick-winner-name" title={lastWinner}>{lastWinner}</span> 赢墩</span>}
        <small id={roundEnd ? undefined : 'trick-review-timer'} role={roundEnd ? undefined : 'timer'}>{wait}</small>
      </div>
      {roundEnd && !!finalRound?.result?.length && <div className="round-delta-chips" aria-label="全桌本轮得分">
        {finalRound.result.map(result => {
          const index = state.players.findIndex(p => p.id === result.id);
          const seat = state.players[index];
          if (!seat) return null;
          return <span key={seat.id} className={`round-delta-chip${seat.id === me ? ' is-self' : ''}`} title={seat.name}>
            <i className="round-delta-dot" style={{ '--chip-color': seatColor(index) } as CSSProperties} />
            <span className="round-delta-name">{shortSeatName(seat.name, index, seat.id === me)}</span>
            <b className={`round-delta-val ${result.delta >= 0 ? 'positive' : 'negative'}`}>{signed(result.delta)}</b>
          </span>;
        })}
      </div>}
    </div>;
  }
  const ranking = finished ? rankPlayers(state.players) : [];
  const winners = ranking.filter(entry => entry.rank === 1).map(entry => entry.player.name);
  const title = finished ? `${winners.join('、')}${winners.length > 1 ? ' 并列获胜' : ' 赢得本局'}` : `第 ${state.round} 轮结算`;
  const boardPeek = finished && !!model.settlementBoardPeek;
  const confirmed = state.lifecycle?.resultsConfirmed?.includes(me);
  const summary = <div className="settlement-summary"><div className="action-title"><h3 title={title}>{title}</h3></div></div>;
  const actions = <div className="settlement-actions">
    {finished && <button type="button" id="toggle-settlement-peek" onClick={model.actions?.toggleSettlementPeek} className="settlement-peek-toggle" aria-pressed={boardPeek}>{boardPeek ? '展开终局榜单' : '查看终局牌面'}</button>}
    {confirmAllowed && !spectating && player && !player.bot
      ? <button id="confirm-results" onClick={() => model.actions?.submitSettlement('confirmResults')} className="primary" disabled={!!confirmed || pending}>{confirmed ? '已确认，等待其他玩家' : pending ? '正在确认…' : '确认结果并离开'}</button>
      : state.lifecycle?.closeAfterRound ? <span className="settlement-wait">等待玩家确认结果</span>
      : isHost && !spectating ? <button id="rematch" onClick={() => model.actions?.submitSettlement('rematch')} className="primary" disabled={pending || (!model.practice && !model.networkReady) || !!(state.lifecycle?.paused || state.lifecycle?.reconnecting || state.lifecycle?.continuationVote)} aria-busy={pending}>{pending ? '正在提交…' : '再来一局'}</button> : <span className="settlement-wait">本局结束</span>}
  </div>;
  return <section className={`action-panel settlement-panel${finished ? '' : ' round-settlement'}`} data-board-peek={boardPeek ? 'true' : undefined} aria-label={finished ? '整局结果' : '本轮结果确认'}>
    {finished && <section className="final-results" hidden={boardPeek} tabIndex={0} aria-label="最终分数播报，可滚动" aria-live="polite"><h4>最终分数 · 共 {state.round} 轮</h4><table>
      <colgroup><col className="final-col-rank" /><col className="final-col-player" /><col className="final-col-bid" /><col className="final-col-delta" /><col className="final-col-total" /></colgroup>
      <thead><tr><th scope="col">名次</th><th scope="col">玩家</th><th scope="col" aria-label="末轮实赢 / 预测">赢 / 估</th><th scope="col">末轮得分</th><th scope="col">总分</th></tr></thead>
      <tbody>{ranking.map(({ player: p, rank }) => {
        const result = finalRound?.result.find(r => r.id === p.id);
        return <tr key={p.id} className={`final-score-row${p.id === me ? ' settlement-self' : ''}${rank === 1 ? ' final-row-first' : ''}`} data-player={p.id}>
          <td className={rank === 1 ? 'final-rank final-rank-first' : 'final-rank'}>{rank}</td><th scope="row" className="final-player">{p.name}{p.id === me ? ' · 你' : ''}</th>
          <td className="final-bid-won">{result ? `${result.won}/${result.bid}` : '—'}</td><td className={`final-delta${result ? result.delta >= 0 ? ' positive' : ' negative' : ''}`}>{result ? signed(result.delta) : '—'}</td><td className="final-total">{p.score}</td>
        </tr>;
      })}</tbody>
    </table></section>}
    {finished ? <div className="settlement-footer">{summary}{actions}</div> : <>{summary}{actions}</>}
  </section>;
}
