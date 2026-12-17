import type { CSSProperties } from 'react';
import { rankPlayers, seatColor } from '../table-summary.js';
import { shortSeatName } from '../table-layout.js';
import type { RoomModel } from './types';
import { deriveTableViewModel, type TableViewModel } from './view-model';
import { Deadline } from './timers';
import { Icon } from './primitives';

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}`;

type Props = { model: RoomModel; vm?: TableViewModel };

function ConfirmResults({model, vm}: Required<Props>) {
  const confirmed = model.state.lifecycle?.resultsConfirmed?.includes(model.me);
  if (!vm.confirmAllowed) return <span className="settlement-wait">等待玩家确认结果</span>;
  return <button id="confirm-results" onClick={() => model.actions?.submitSettlement('confirmResults')} className="primary"
    disabled={!!confirmed || model.pendingSettlement || !(model.practice || model.networkReady)}>
    {confirmed ? '已确认，等待其他玩家' : model.pendingSettlement ? '正在确认…' : '确认结果并离开'}
  </button>;
}

export function Settlement({ model, vm = deriveTableViewModel(model) }: Props) {
  const { state, me } = model;
  if (vm.finishedShell) return <FinishedShell model={model} vm={vm}/>;
  if (!['trickEnd', 'roundEnd'].includes(state.phase)) return null;
  const roundEnd = state.phase === 'roundEnd';
  const finalRound = state.history.at(-1)?.round === state.round ? state.history.at(-1) : undefined;
  const own = finalRound?.result.find(r => r.id === me);
  const lastWinner = state.players[state.lastWinner]?.name;
  const wait = state.lifecycle?.paused ? '已暂停' : !roundEnd ? '下一墩'
    : state.lifecycle?.closeAfterRound ? '等待玩家确认结果'
    : state.lifecycle?.disconnectIntervention ? '等待房主处理'
    : state.turnDeadline ? '到时自动发牌'
    : state.players.some(p => !p.online) ? '等待重连' : '下轮自动发牌';
  const label = roundEnd ? `第 ${state.round} 轮结算${own ? `，实赢 ${own.won}，预测 ${own.bid}，得分 ${signed(own.delta)}，累计 ${own.total}` : ''}` : `${lastWinner} 赢得本墩`;
  return <div className={`table-result${roundEnd && own ? own.bid === own.won ? ' result-hit' : ' result-miss' : ''}`} role="status" aria-label={label} data-has-deltas={roundEnd && finalRound?.result?.length ? 'true' : undefined}>
    <div className="table-result-headline">
      {roundEnd ? own && <><span className="result-icon"><Icon name={own.bid === own.won ? 'check' : 'miss'} />{own.bid === own.won ? '命中' : '未中'}</span><strong>{signed(own.delta)}</strong></> : <span className="result-icon"><Icon name="trophy" /><span className="trick-winner-name" title={lastWinner}>{lastWinner}</span> 赢墩</span>}
      {roundEnd ? <small>{wait}</small> : <Deadline id="trick-review-timer" deadline={state.lifecycle?.nextTrickAt} paused={state.lifecycle?.paused}/>}
      {vm.interactionState.canHostResume && <button type="button" id="inline-resume" className="primary" onClick={model.actions?.togglePause}>继续对局</button>}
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
    {roundEnd && state.lifecycle?.closeAfterRound && vm.confirmAllowed && <div className="settlement-actions"><ConfirmResults model={model} vm={vm}/></div>}
  </div>;
}

export function FinishedShell({ model, vm = deriveTableViewModel(model) }: Props) {
  const { state, me, isHost, spectating, pendingSettlement: pending, actions } = model;
  if (!vm.finishedShell) return null;
  const finalRound = state.history.at(-1)?.round === state.round ? state.history.at(-1) : undefined;
  const ranking = rankPlayers(state.players);
  const winners = ranking.filter(entry => entry.rank === 1).map(entry => entry.player.name);
  const title = `${winners.join('、')}${winners.length > 1 ? ' 并列获胜' : ' 赢得本局'}`;
  const boardPeek = !!model.settlementBoardPeek;
  return <section className="action-panel settlement-panel finished-shell" data-board-peek={boardPeek ? 'true' : undefined} aria-label="整局结果">
    <section className="final-results" hidden={boardPeek} tabIndex={0} aria-label="最终分数播报，可滚动" aria-live="polite"><h4>最终分数 · 共 {state.round} 轮</h4><table>
      <colgroup><col className="final-col-rank" /><col className="final-col-player" /><col className="final-col-bid" /><col className="final-col-delta" /><col className="final-col-total" /></colgroup>
      <thead><tr><th scope="col">名次</th><th scope="col">玩家</th><th scope="col" aria-label="末轮实赢 / 预测">赢 / 估</th><th scope="col">末轮得分</th><th scope="col">总分</th></tr></thead>
      <tbody>{ranking.map(({ player: p, rank }) => {
        const result = finalRound?.result.find(r => r.id === p.id);
        return <tr key={p.id} className={`final-score-row${p.id === me ? ' settlement-self' : ''}${rank === 1 ? ' final-row-first' : ''}`} data-player={p.id}>
          <td className={rank === 1 ? 'final-rank final-rank-first' : 'final-rank'}>{rank}</td><th scope="row" className="final-player">{p.name}{p.id === me ? ' · 你' : ''}</th>
          <td className="final-bid-won">{result ? `${result.won}/${result.bid}` : '—'}</td><td className={`final-delta${result ? result.delta >= 0 ? ' positive' : ' negative' : ''}`}>{result ? signed(result.delta) : '—'}</td><td className="final-total">{p.score}</td>
        </tr>;
      })}</tbody>
    </table></section>
    <div className="settlement-footer">
      <div className="settlement-summary"><div className="action-title"><h3 title={title}><span aria-hidden="true">♛ </span>{title}</h3></div></div>
      <div className="settlement-actions">
        <button type="button" id="toggle-settlement-peek" onClick={actions?.toggleSettlementPeek} className="settlement-peek-toggle" aria-pressed={boardPeek}>{boardPeek ? '展开终局榜单' : '查看终局牌面'}</button>
        {state.lifecycle?.closeAfterRound ? <ConfirmResults model={model} vm={vm}/> :
          isHost && !spectating && <button id="rematch" onClick={() => actions?.submitSettlement('rematch')} className="primary" disabled={!vm.canRematch} aria-busy={pending}>{pending ? '正在提交…' : '再来一局'}</button>}
        <button type="button" id="finished-lobby" onClick={event => actions?.returnToLobby(event.currentTarget)}>返回游戏大厅</button>
        <button type="button" id="finished-leave" onClick={event => actions?.leave(event.currentTarget)}>退出房间</button>
      </div>
    </div>
  </section>;
}
