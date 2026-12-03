import { memo, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { RoomModel } from './types';
import { IconButton, Prediction } from './primitives';
import { rankPlayers, scoreHistoryRows, scrollScorePanelToPlayer } from '../table-summary.js';
import { shortSeatName } from '../table-layout.js';

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}`;

function ScoreHistory({ model }: { model: RoomModel }) {
  const { state, me, scoreSource } = model;
  const columnClass = (id: string) => [id === me && 'ledger-self', id === scoreSource && 'ledger-focus'].filter(Boolean).join(' ');
  return <section className="score-ledger">
    <p className="ledger-hint">上行实赢/预测，下行本轮得分。</p>
    <div className="history-scroll" role="region" tabIndex={0} aria-label="逐轮明细，可横向滚动"><table>
      <caption className="sr-only">逐轮实赢、预测、得分和累计分</caption>
      <thead><tr><th scope="col">轮次</th>{state.players.map((p, index) =>
        <th key={p.id} scope="col" title={p.name} data-player-col={p.id} className={columnClass(p.id)}>{shortSeatName(p.name, index, p.id === me, false)}</th>)}</tr></thead>
      <tbody>{scoreHistoryRows(state).map(h => <tr key={h.round}>
        <th scope="row">R{h.round}</th>{state.players.map(p => {
          const r = h.result.find(row => row.id === p.id);
          const delta = r && h.settled ? signed(r.delta) : '…';
          return <td key={p.id} data-player-col={p.id} className={columnClass(p.id)} title={r && `累计 ${r.total} 分`}
            aria-label={r && `实赢 ${r.won}，预测 ${r.bid ?? '未公开'}，得分 ${delta}，累计 ${r.total}`}>
            {r ? <div className="ledger-cell"><Prediction player={r}/><b>{delta}</b></div> : '—'}
          </td>;
        })}
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function ScoreTabs({ model, panel }: { model: RoomModel; panel: RefObject<HTMLElement | null> }) {
  const { state, me, scoreSource } = model;
  const [tab, setTab] = useState('ranking');
  useLayoutEffect(() => {
    if (tab === 'history' && scoreSource) scrollScorePanelToPlayer(panel.current, scoreSource);
  }, [tab, scoreSource]);
  const finalRound = ['roundEnd', 'finished'].includes(state.phase) && state.history.find(h => h.round === state.round);
  return <div>
    <div className="score-tabs" role="tablist" aria-label="记分簿">
      {['ranking', 'history'].map(id => <button type="button" key={id} id={`tab-${id}`} role="tab" aria-controls={`panel-${id}`}
        aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === 'Home' ? 'ranking' : event.key === 'End' || id === 'ranking' ? 'history' : 'ranking';
          setTab(next);
          panel.current?.querySelector<HTMLButtonElement>(`#tab-${next}`)?.focus();
        }}>{id === 'ranking' ? '总分榜' : '逐轮明细'}</button>)}
    </div>
    <div id="panel-ranking" role="tabpanel" aria-labelledby="tab-ranking" hidden={tab !== 'ranking'}>
      <section className="panel scoreboard" aria-label="总分排名">
        <div className="score-columns" aria-hidden="true"><span>名次</span><span>玩家</span><span>赢/估</span><span>总分</span></div>
        {rankPlayers(state.players).map(({ player, rank }) => {
          const result = finalRound && finalRound.result.find(r => r.id === player.id);
          const rowClass = `score-row${player.id === me ? ' score-row-self' : ''}${player.id === scoreSource ? ' score-row-focus' : ''}`;
          return <div key={player.id} className={rowClass} data-player-row={player.id}>
            <span className="rank" data-rank={rank}>{rank}</span>
            <span className="score-name" title={player.name}>{player.name}{player.id === me && <small>你</small>}</span>
            <Prediction player={result || player}/>
            <b className="score-total">{player.score}{result && <small>{signed(result.delta)}</small>}</b>
          </div>;
        })}
      </section>
      <details className="journal-details"><summary>对局记录</summary><section className="panel journal">
        {state.log.slice(-7).map((line, i) => <p key={i}>{line}</p>)}
      </section></details>
    </div>
    <div id="panel-history" role="tabpanel" aria-labelledby="tab-history" hidden={tab !== 'history'}>
      {tab === 'history' && <ScoreHistory model={model}/>}
    </div>
  </div>;
}

export const Scores = memo(function Scores({ model }: { model: RoomModel }) {
  const panel = useRef<HTMLElement>(null);
  return <aside ref={panel} id="table-score-panel" aria-label="记分簿" hidden={!model.scoresOpen}>
    <IconButton className="close-scores" name="close" label="关闭记分簿" onClick={model.actions?.closeScores}/>
    {model.scoresOpen && <ScoreTabs key={model.scoreSource ?? 'all'} model={model} panel={panel}/>}
  </aside>;
});
