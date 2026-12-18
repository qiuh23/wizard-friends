import { memo, useState, useLayoutEffect, useRef, type RefObject } from 'react';
import type { GameView, RoomModel, ScoreTab } from './types';
import { IconButton, Prediction } from './primitives';
import { rankPlayers, scoreHistoryRows, scrollScorePanelToPlayer, publicEstimate, signed } from '../table-summary.js';
import { shortSeatName } from '../table-layout.js';

import { CardMatrix } from './card-matrix';

export function hitRate(state: GameView, id: string) {
  let count = 0, hits = 0;
  for (const round of state.history) {
    const result = round.result.find(r => r.id === id);
    if (result?.bid == null) continue;
    count++;
    if (result.bid === result.won) hits++;
  }
  return count ? Math.round(100 * hits / count) : null;
}

function ScoreSummary({ model }: { model: RoomModel }) {
  const { state, me, scoreSource } = model;
  const settled = state.history.find(h => h.round === state.round);
  return <section className="inspector-summary panel scoreboard" aria-label="总分排名">
    <div className="score-columns" aria-hidden="true"><span>名次</span><span>玩家</span><span>赢/估</span><span>总分</span></div>
    {rankPlayers(state.players).map(({ player, rank }) => {
      const result = settled?.result.find(r => r.id === player.id);
      const estimate = publicEstimate(state, player);
      const delta = result?.delta ?? estimate.delta;
      const rate = hitRate(state, player.id);
      const selected = player.id === scoreSource;
      const rowClass = `score-row${player.id === me ? ' score-row-self' : ''}${selected ? ' score-row-focus' : ''}`;
      return <button type="button" key={player.id} className={rowClass} data-player-row={player.id}
        aria-pressed={selected} onClick={() => model.actions?.focusScorePlayer(player.id)}>
        <span className="rank" data-rank={rank}>{rank}</span>
        <span className="score-identity">
          <span className="score-name" title={player.name}>{player.name}{player.id === me && <small>你</small>}</span>
          <span className="hit-rate" data-empty={rate == null || undefined}>命中率 {rate == null ? '—' : rate + '%'}
            <span className="hit-track" aria-hidden="true"><i style={{ transform: `scaleX(${(rate ?? 0) / 100})` }}/></span>
          </span>
        </span>
        <Prediction player={result ?? { won: player.won, bid: estimate.bid, bidSubmitted: player.bidSubmitted }}/>
        <b className="score-total">{player.score}{delta != null && <small data-gain={delta >= 0}
          title={result ? '本轮得分' : '按当前赢墩数估算'}>{signed(delta)}</small>}</b>
      </button>;
    })}
  </section>;
}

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
  const { state, scoreSource } = model;
  const tab = model.scoreTab ?? 'ranking';
  const [mobile, setMobile] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia('(max-width: 768px)');
    const resize = () => setMobile(media.matches);
    resize();
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  // Preserve the desktop ranking to history shortcut. Mobile opens the matrix second.
  const tabs: ScoreTab[] = mobile ? ['ranking', 'matrix', 'history', 'log'] : ['ranking', 'history', 'matrix', 'log'];
  const labels = { ranking: '总分榜', matrix: mobile ? '记牌矩阵' : '已出牌矩阵', history: '逐轮明细', log: '对局记录' };
  const focused = state.players.find(p => p.id === scoreSource);
  const positions = useRef({ranking: 0, matrix: 0, history: 0, log: 0, column: 0, row: 0, source: null as string | null});
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node || !model.scoresOpen) return;
    const history = node.querySelector<HTMLElement>('.history-scroll');
    const saved = positions.current;
    node.scrollTop = saved[tab];
    if (history) {
      history.scrollLeft = saved.column;
      history.scrollTop = saved.row;
      if (scoreSource && saved.source !== scoreSource) scrollScorePanelToPlayer(node, scoreSource);
      saved.source = scoreSource;
    } else if (tab === 'ranking' && scoreSource) {
      node.querySelector('.score-row-focus')?.scrollIntoView?.({block: 'nearest'});
    }
    return () => {
      saved[tab] = node.scrollTop;
      if (history) { saved.column = history.scrollLeft; saved.row = history.scrollTop; }
    };
  }, [panel, model.scoresOpen, tab, scoreSource]);
  if (!model.scoresOpen) return null;
  const logLine = (text: string, key: number) => <p key={key}
    className={focused && text.includes(focused.name) ? 'log-focus' : undefined}>{text}</p>;
  return <div className="inspector-layout">
    {!mobile && <ScoreSummary model={model}/>}
    <div className="inspector-detail">
      <div className="score-tabs" role="tablist" aria-label="记分簿">
        {tabs.map((id, index) => <button type="button" key={id} id={`tab-${id}`} role="tab" aria-controls={`panel-${id}`}
          aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => model.actions?.selectScoreTab(id)}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 'ranking' : event.key === 'End' ? 'log'
              : tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
            model.actions?.selectScoreTab(next);
            panel.current?.querySelector<HTMLButtonElement>(`#tab-${next}`)?.focus();
          }}>{labels[id]}</button>)}
      </div>
      {focused && <div className="score-context"><strong>{focused.name}</strong>
        <button type="button" onClick={() => model.actions?.selectScoreTab('history')}>查看逐轮明细</button>
      </div>}
      <div id="panel-ranking" role="tabpanel" aria-labelledby="tab-ranking" hidden={tab !== 'ranking'}>
        {mobile ? <ScoreSummary model={model}/> : tab === 'ranking' && <CardMatrix state={state} focus={scoreSource}/>}
      </div>
      <div id="panel-matrix" role="tabpanel" aria-labelledby="tab-matrix" hidden={tab !== 'matrix'}>
        {tab === 'matrix' && <CardMatrix state={state} focus={scoreSource} detailed/>}
      </div>
      <div id="panel-history" role="tabpanel" aria-labelledby="tab-history" hidden={tab !== 'history'}>
        {tab === 'history' && <ScoreHistory model={model}/>}
      </div>
      <div id="panel-log" role="tabpanel" aria-labelledby="tab-log" hidden={tab !== 'log'}>
        {tab === 'log' && <section className="panel journal">{model.spectating && state.publicEvents?.length
          ? state.publicEvents.map(event => logLine(event.text, event.seq))
          : state.log.map(logLine)}</section>}
      </div>
    </div>
  </div>;
}

export const Scores = memo(function Scores({ model }: { model: RoomModel }) {
  const panel = useRef<HTMLElement>(null);
  return <aside ref={panel} id="table-score-panel" aria-label="记分簿" hidden={!model.scoresOpen}>
    <IconButton className="close-scores" name="close" label="关闭记分簿" onClick={model.actions?.closeScores}/>
    <ScoreTabs model={model} panel={panel}/>
  </aside>;
});
