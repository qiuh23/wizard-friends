import { memo, useEffect, useLayoutEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { RoomModel, CardView, PlayerView, Suit } from './types';
import { Card, Icon, IconButton, cardLabel } from './primitives';
import { SUITS, SUIT_NAMES, winner } from '../game.js';
import { leadInfo, seatColor } from '../table-summary.js';
import { bidStatus, bidPrompt, bidSummary, suitHandCounts } from '../bid-status.js';
import { avatarCharacter } from '../graphemes.js';
import { relativeSeat, isSwipe, isUpwardPlaySwipe, followSuitHint, playBlockedReason, sortCards, visibleTargetState } from '../hand-model.js';
import { shortSeatName } from '../table-layout.js';
import { CARD_ENTER_MS } from '../table-motion.js';
import { Scores } from './scores';
import { Settlement } from './settlement';
import { actionableTurn } from '../turn-cue.js';

import { parseLastTrick } from '../last-trick.js';
import { bindBidControls } from '../bid-controls.js';
import { icon } from '../ui-icons.js';

function SeatDetails({ model, player, index, dealer, lead, children }: { model: RoomModel; player: PlayerView; index: number; dealer?: boolean; lead?: { label: string } | null; children: ReactNode }) {
  const prediction = bidStatus(model.state, player.id, { connected: model.practice || model.networkReady });
  const detail = `${player.name}${player.id === model.me ? ' · 你' : ''}${dealer ? ' · 庄家' : ''}${lead ? ` · ${lead.label}` : ''}${prediction === 'submitted' ? ' · 已预测' : prediction ? ' · 等待预测' : ''}`;
  return <button type="button" className="seat-details" data-player-details={player.id} onClick={() => model.actions?.showPlayerDetails(player.id)} aria-controls="table-score-panel" aria-expanded={model.scoresOpen && model.scoreSource === player.id} aria-label={`查看 ${detail} 的信息`} title={detail}>
    <span className="avatar" data-bid-state={prediction} style={{ '--avatar-color': seatColor(index) } as CSSProperties} aria-hidden="true">
      <span className="avatar-glyph">{avatarCharacter(player.name)}</span>
      <small className="avatar-seat">{index + 1}</small>
      {dealer && <span className="dealer-badge" aria-hidden="true">庄</span>}
      {lead && <span className="lead-badge" aria-hidden="true">先</span>}
      {prediction && <span className="bid-state-mark" aria-hidden="true">{prediction === 'submitted' ? '✓' : '…'}</span>}
    </span>{children}
  </button>;
}

function OwnStatus({ model, player, yourTurn }: { model: RoomModel; player?: PlayerView; yourTurn: boolean }) {
  if (!player) return null;
  const { state, me, practice, networkReady } = model;
  const lead = leadInfo(state), index = state.players.findIndex(p => p.id === player.id);
  const ownTurn = state.players[state.turn]?.id === me;
  const disconnected = !practice && !networkReady;
  const selected = player.hand?.find(card => card.id === model.selectedCard);
  const reason = model.pendingPlay ? '正在提交，等待房间确认' : selected ? disconnected ? '连接恢复中，重新连接后再选择' : playBlockedReason(state, me, selected) : '';
  const actionIcon = disconnected ? 'reconnect' : state.lifecycle?.paused ? 'pause' : state.lifecycle?.reconnecting ? 'reconnect' : ownTurn ? 'play' : 'clock';
  const actionText = disconnected ? '重连中' : state.lifecycle?.paused ? '已暂停' : state.lifecycle?.reconnecting ? '等待重连' : state.lifecycle?.continuationVote ? '续赛投票中' : yourTurn ? '轮到你了' : ownTurn ? '等待牌局更新' : `等 ${shortSeatName(state.players[state.turn]?.name, state.turn)}`;
  return <section className={`own-status ${(state.phase === 'bid' ? state.canBid : ['play', 'trump'].includes(state.phase) && ownTurn) ? 'active' : ''}`} aria-label="你的本轮预测和成绩" data-target-state={visibleTargetState(state, player)}>
    <SeatDetails model={model} player={player} index={index} dealer={index === state.dealer} lead={lead?.seat === index ? lead : null}><span className="own-name" title={player.name}>{player.name}<small>你</small></span></SeatDetails><div className="own-metrics"><span aria-label={`实赢 ${player.won} 墩`}><Icon name="trophy" /><small>赢</small><b>{player.won}</b></span><span aria-label={`预测 ${player.bid ?? '未提交'} 墩`}><Icon name="target" /><small>估</small><b>{player.bid ?? '—'}</b></span></div>
    {state.phase === 'play' && <div className="own-action"><span><b><Icon name={actionIcon} />{actionText}</b><small className="follow-requirement">{ownTurn ? followSuitHint(state, me) : ''}</small><small className="play-block-reason" role="status" aria-live="polite" hidden={!reason}>{reason}</small></span><span id="turn-countdown" role="timer" /></div>}
  </section>;
}

type HandPointer = { x: number; y: number; pointerId: number; selected: string | null };
const handCard = (target: EventTarget) => (target as Element).closest<HTMLButtonElement>('[data-card]');

function Hand({ model, player, myTurn, yourTurn }: { model: RoomModel; player?: PlayerView; myTurn: boolean; yourTurn: boolean }) {
  const { state, me, handExpanded, handCollapsed, handSort, selectedCard, pendingPlay, networkReady, practice, quickPlay, selectionAuto, actions } = model;
  const hand = useRef<HTMLDivElement>(null);
  const start = useRef<HandPointer | null>(null);
  const dragged = useRef(false);
  const cards: CardView[] = sortCards(player?.hand || [], handSort);
  const total = cards.length;
  useLayoutEffect(() => {
    const node = hand.current;
    if (!node) return;
    const narrow = matchMedia('(max-width: 580px)');
    const decorate = () => node.classList.toggle('large-hand', total > 9 || (narrow.matches && total > 5));
    decorate();
    narrow.addEventListener('change', decorate);
    return () => narrow.removeEventListener('change', decorate);
  }, [total, handExpanded, state.foresightActive]);
  useEffect(() => {
    start.current = null;
    dragged.current = false;
  }, [model.roomEpoch, state.foresightActive]);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const card = handCard(event.target);
    const swipeCard = quickPlay && event.pointerType === 'touch' && selectedCard && !selectionAuto &&
      !pendingPlay && !handCollapsed && (practice || networkReady) &&
      card?.dataset.card === selectedCard && !playBlockedReason(state, me, { id: selectedCard });
    start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, selected: swipeCard ? selectedCard : null };
    dragged.current = false;
    if (swipeCard) {
      try { card?.setPointerCapture?.(event.pointerId); } catch {}
    }
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (start.current?.pointerId === event.pointerId && isSwipe(start.current, { x: event.clientX, y: event.clientY })) dragged.current = true;
  }
  function pointerCancel(event: PointerEvent<HTMLDivElement>) {
    if (start.current?.pointerId !== event.pointerId) return;
    start.current = null;
    dragged.current = true;
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const gesture = start.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    start.current = null;
    const end = { x: event.clientX, y: event.clientY };
    dragged.current ||= isSwipe(gesture, end);
    if (quickPlay && event.pointerType === 'touch' && gesture.selected && !selectionAuto &&
        gesture.selected === selectedCard && isUpwardPlaySwipe(gesture, end)) actions?.submitPlay(gesture.selected);
  }
  function clickCard(event: MouseEvent<HTMLDivElement>) {
    const id = handCard(event.target)?.dataset.card;
    if (!id || (event.detail !== 0 && dragged.current)) {
      dragged.current = false;
      return;
    }
    if (!pendingPlay && !handCollapsed) actions?.selectHandCard(id);
  }

  if (state.foresightActive) return <section className="concealed-hand" aria-label="你的手牌" role="status">手牌暂时保密，全员预测后揭晓</section>;
  const selected = cards.find(card => card.id === selectedCard);
  const hovered = cards.find(card => card.id === model.hoveredCard && card.id !== selectedCard);
  const reason = pendingPlay ? '正在提交，等待房间确认' : selected ? !networkReady && !practice ? '连接恢复中，重新连接后再选择' : playBlockedReason(state, me, selected) : '';
  return <>
    <div className="hover-preview" hidden={!hovered} aria-live="polite">{hovered && <><Card card={hovered} /><span>查看 {cardLabel(hovered)}</span><small>点击选中，再确认出牌</small></>}</div>
    <div className="selected-preview" aria-live="polite" hidden={!selected || !!hovered}>{selected && <><Card card={selected} /><span>已选 {cardLabel(selected)}</span>{reason && <small>{reason}</small>}</>}</div>
    <section inert={state.phase === 'trickEnd'} className={`hand-section ${handExpanded ? 'expanded' : ''} ${handCollapsed ? 'collapsed' : ''}`} aria-label="你的手牌" data-your-turn={yourTurn && !handCollapsed ? 'true' : undefined}>
      <div ref={hand} className={`hand ${handExpanded ? 'hand-grid' : 'hand-strip'}`} tabIndex={0} data-swipe-ready={String(!!selectedCard && !selectionAuto)}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel} onClick={clickCard}
        onPointerLeave={event => { if (event.pointerType === 'mouse') actions?.inspectHandCard(null); }}
        onScroll={event => actions?.scrollHand(event.currentTarget)}>
        {total ? cards.map((card, i) => {
          const offset = i - (total - 1) / 2;
          const style = {
            '--fan': `${offset * Math.min(3.2, 25 / total)}deg`,
            '--lift': `${(total > 1 ? offset / ((total - 1) / 2) : 0) ** 2 * 4}px`,
            '--order': i,
          } as CSSProperties;
          return <Card key={card.id} card={card} style={style}
            onPointerEnter={event => { if (event.pointerType === 'mouse' && card.id) actions?.inspectHandCard(card.id); }}
            onFocus={() => { if (card.id) actions?.inspectHandCard(card.id); }} onBlur={() => actions?.inspectHandCard(null)}
            suitBreak={handSort === 'suit' && i > 0 && (card.suit || card.kind) !== (cards[i-1].suit || cards[i-1].kind)}
            inspectable legal={myTurn && state.legal.includes(card.id!)} selected={card.id === selectedCard} />;
        }) : <p className="muted" aria-label="本轮手牌已出完" />}
      </div>
      {!handCollapsed && state.phase === 'play' && myTurn && !state.lifecycle?.paused && !state.lifecycle?.continuationVote && (practice || networkReady) && <div className="play-confirm" data-submitting={String(pendingPlay)} aria-busy={pendingPlay}><button id="confirm-play" onClick={() => { if (selectedCard) actions?.submitPlay(selectedCard); }} className="primary" aria-label={pendingPlay ? '正在提交出牌' : selected ? `确认打出 ${cardLabel(selected)}${reason ? `，${reason}` : ''}` : '请先选择手牌后确认出牌'} disabled={!selected || !!reason || !!state.lifecycle?.reconnecting} title={reason || (selected ? `打出 ${cardLabel(selected)}` : '请先选择手牌')}>{pendingPlay ? '正在提交…' : selected ? `打出 ${cardLabel(selected)}` : '选择出牌'}</button></div>}
    </section>
  </>;
}

/** Sibling of the table, matching the established floating tool placement. */
export function HandTools({ model }: { model: RoomModel }) {
  const { state, me, handCollapsed, handExpanded, handSort, spectating } = model;
  if (spectating || state.foresightActive) return null;
  const player = state.players.find(p => p.id === me);
  return <div className="hand-tools" aria-label="手牌工具"><span className="hand-count" aria-label={`手牌 ${player?.count ?? player?.hand?.length ?? 0} 张`}><Icon name="cards" />{player?.count ?? player?.hand?.length ?? 0}</span>
    <IconButton id="hand-collapse" onClick={model.actions?.toggleHandCollapsed} name={handCollapsed ? 'up' : 'down'} label={handCollapsed ? '显示手牌' : '收起手牌'} aria-expanded={!handCollapsed} data-your-turn={handCollapsed && state.phase === 'play' && actionableTurn(state, me, {connected:model.practice || model.networkReady,spectating}) ? 'true' : undefined}>{handCollapsed ? '手牌' : '收起'}</IconButton>
    <IconButton id="hand-sort" onClick={model.actions?.toggleHandSort} name="sort" label={`手牌按${handSort === 'suit' ? '花色' : '点数'}排序，切换为${handSort === 'suit' ? '点数' : '花色'}排序`}>{handSort === 'suit' ? '花色' : '点数'}</IconButton>
    <IconButton id="hand-expand" onClick={model.actions?.toggleHandExpanded} name={handExpanded ? 'fan' : 'expand'} label={handExpanded ? '收起展开手牌' : '展开全部手牌'} aria-expanded={handExpanded}>{handExpanded ? '扇形' : '展开'}</IconButton>
  </div>;
}

function Foresight({ model }: { model: RoomModel }) {
  const { state, me, spectating, foresightSort, handSort } = model;
  if (!state.foresightActive || spectating) return null;
  const mode = foresightSort || handSort;
  const label = mode === 'suit' ? '花色' : '点数';
  const sortLabel = `其他玩家手牌按${label}排序，切换为${mode === 'suit' ? '点数' : '花色'}排序`;
  return <section id="foresight-hands" data-sort={mode} className="foresight-hands" tabIndex={0} aria-label="先见之明：其他玩家手牌，可上下滚动"><header className="foresight-heading"><b>其他玩家手牌</b><button id="foresight-sort" type="button" className="table-icon-button" aria-label={sortLabel} title={sortLabel}
    onClick={model.actions?.toggleForesightSort} dangerouslySetInnerHTML={{__html: `${icon('sort')}<span class="control-label">${label}</span>`}} /></header>
    {state.players.filter(p => p.id !== me).map(p => <section key={p.id} className="foresight-player" data-foresight-player={p.id} aria-label={`${p.name}的手牌`}><h3>{p.name}<small>{p.count} 张</small></h3><div className="foresight-cards">{sortCards(p.hand || [], foresightSort || handSort).map((card: CardView) => <Card key={card.id} card={card} />)}</div></section>)}
  </section>;
}

function BidWorkbench({ model }: { model: RoomModel }) {
  const { state, pendingBid } = model;
  const summary = bidSummary(state);
  const count = summary.cardsPerRound + 1;
  const scope = `${state.round}:${state.phase}`;
  const optionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!optionsRef.current) return;
    return bindBidControls(optionsRef.current, `${model.roomEpoch ?? 0}:${scope}`);
  }, [scope, state.canBid, count, model.roomEpoch]);
  const locked = pendingBid != null || model.spectating || (!model.practice && !model.networkReady) ||
    !!(state.lifecycle?.paused || state.lifecycle?.continuationVote || state.lifecycle?.reconnecting);
  return <>
    <div className="bid-summary" data-bid-scope={scope} data-tone={summary.tone} aria-live="polite">
      <div className="bid-summary-row"><span className="bid-summary-count">{summary.label}</span>
        {summary.public && <span className="bid-summary-delta">{summary.deltaText}</span>}</div>
      <div className="bid-progress-track" aria-hidden="true"><div className="bid-progress-fill" style={{ '--bid-ratio': `${summary.ratio * 100}%` } as CSSProperties} /></div>
      {summary.forbiddenText && <small className="bid-forbidden-note">{summary.forbiddenText}</small>}
    </div>
    {state.canBid && <div className="bid-workbench">
      <div ref={optionsRef} className="bid-options" data-bid-scope={scope} style={{ '--bid-columns': count <= 11 ? count : Math.min(7, Math.ceil(count / 2)) } as CSSProperties} role="group" aria-label="选择预测赢墩数">
        {Array.from({ length: count }, (_, value) => {
          const forbidden = value === summary.forbidden;
          return <button type="button" key={value} className="bid" data-bid={value} onClick={() => model.actions?.submitBid(value)}
            disabled={locked || !state.bids.includes(value)} data-bid-forbidden={forbidden || undefined}
            aria-disabled={forbidden || undefined} title={forbidden ? summary.forbiddenText : undefined}
            aria-label={forbidden ? summary.forbiddenText : `预测赢 ${value} 墩`} data-submitting={pendingBid === value || undefined}>{value}</button>;
        })}
      </div>
      <div className="bid-strip-controls" hidden>
        <button type="button" className="bid-strip-nav" aria-label="上一页预测数字">‹</button>
        <button type="button" className="bid-strip-nav" aria-label="下一页预测数字">›</button>
        <button type="button" className="bid-strip-expand" aria-expanded="false">全部 0-{count - 1}</button>
      </div>
    </div>}
  </>;
}

function TrumpOptions({ model }: { model: RoomModel }) {
  const { state, me, pendingTrump } = model;
  const counts = suitHandCounts(state, me);
  return <div className="trump-options">{(SUITS as Suit[]).map(suit => {
    const name = SUIT_NAMES[suit].split(' · ')[0];
    return <button key={suit} type="button" data-trump={suit} onClick={() => model.actions?.submitTrump(suit)} className={`suit-chip ${suit}`}
      disabled={pendingTrump != null || !actionableTurn(state, me, { connected: model.practice || model.networkReady, spectating: model.spectating })}
      data-submitting={pendingTrump === suit || undefined} aria-label={`选择${name}色为主牌${counts ? `，手牌 ${counts[suit]} 张` : ''}`}>
      <Icon name={suit} />{counts ? <>{name}<small className="suit-hand-count"> · {counts[suit]}张</small></> : `${name}色`}
    </button>;
  })}</div>;
}

export const LastTrickPeek = memo(function LastTrickPeek({ model }: { model: RoomModel }) {
  const last = parseLastTrick(model.state, model.me);
  if (!last) return null;
  const suitLabel = (suit: Suit | null, fallback: string) => suit ? SUIT_NAMES[suit].split(' · ')[0] : fallback;
  return <>
    <div className="last-trick-anchor"><IconButton id="last-trick-toggle" onClick={model.actions?.toggleLastTrick} name="history" label="回看上一墩"
      aria-expanded={model.lastTrickOpen} aria-controls="last-trick-panel">上墩</IconButton></div>
    <section id="last-trick-panel" className="last-trick-panel" hidden={!model.lastTrickOpen} aria-labelledby="last-trick-title">
      <header className="last-trick-header"><div className="last-trick-title-group">
        <h3 id="last-trick-title"><Icon name="history" />第 {last.round} 轮 · 第 {last.trickNumber} 墩</h3>
        <span className="last-trick-meta"><span className="last-trick-tag">主牌 · {suitLabel(last.trump, '无主')}</span>
          <span className="last-trick-tag">领出 · {suitLabel(last.leadSuit, '无花色')}</span></span>
      </div><button type="button" id="close-last-trick" onClick={model.actions?.closeLastTrick} aria-label="关闭上一墩回看">×</button></header>
      <ol className="last-trick-cards">{last.plays.map(play => <li key={play.playerId} className={`last-trick-entry${play.isWinner ? ' is-winner' : ''}`}>
        <span className="last-trick-order">{play.order}</span>
        {(play.isWinner || play.isLead) && <span className={`last-trick-badge ${play.isWinner ? 'winner' : 'lead'}`}>{play.isWinner ? play.isLead ? '首攻 · 赢墩' : '赢墩' : '首攻'}</span>}
        <Card card={play.card} /><span className="last-trick-owner" title={play.playerName}><i className="round-delta-dot" style={{ '--chip-color': play.color } as CSSProperties} />
          <span className="last-trick-owner-name">{play.shortName}</span></span><small className="last-trick-card-label">{cardLabel(play.card)}</small>
      </li>)}</ol>
      <div className="last-trick-footer"><b>{last.winnerName} 赢得本墩</b><small>{last.reason}</small></div>
    </section>
  </>;
}, ({ model: prev }, { model: next }) => {
  const before = prev.state, after = next.state;
  if (prev.lastTrickOpen !== next.lastTrickOpen || prev.me !== next.me) return false;
  if (!before.completedTricks && !after.completedTricks) return true;
  if (before.round !== after.round || before.completedTricks !== after.completedTricks ||
    before.trump !== after.trump || before.options?.deckMode !== after.options?.deckMode) return false;
  if (before.players !== after.players && (before.players.length !== after.players.length ||
    before.players.some((player, i) => player.id !== after.players[i].id || player.name !== after.players[i].name))) return false;
  const count = after.players.length, trick = after.completedTricks;
  const plays = (state: RoomModel['state']) => state.playedCards?.slice((trick - 1) * count, trick * count);
  const events = (state: RoomModel['state']) => state.events?.filter(event => event.round === state.round &&
    (event.type === 'play' && event.trick === trick || event.type === 'trickEnd' && (event.completedTricks ?? event.trick) === trick));
  return (before.playedCards === after.playedCards || JSON.stringify(plays(before)) === JSON.stringify(plays(after))) &&
    (before.events === after.events || JSON.stringify(events(before)) === JSON.stringify(events(after)));
});

export function TableScreen({ model }: { model: RoomModel }) {
  const { state, me, spectating, practice, networkReady, domestic } = model;
  const player = state.players.find(p => p.id === me), selfIndex = state.players.findIndex(p => p.id === me);
  const myTurn = !spectating && state.players[state.turn]?.id === me;
  const done = ['trickEnd', 'roundEnd', 'finished'].includes(state.phase);
  const lead = leadInfo(state);
  const currentWinner = state.trick.length ? winner(state.trick, state.trump, state.options.deckMode) : null;
  const yourTurn = actionableTurn(state, me, {connected:practice || networkReady, spectating});
  const prompt = state.phase === 'bid' ? bidPrompt(state, me) : myTurn ? state.phase === 'trump' ? '选择本轮主牌' : '轮到你出牌' : `等待 ${state.players[state.turn]?.name} ${state.phase === 'trump' ? '选色' : '出牌'}`;
  const turnPrompt = yourTurn && state.phase !== 'play' ? `轮到你了 · ${prompt}` : prompt;
  const star = ['bid', 'trump'].includes(state.phase) && <span className="ritual-star" aria-hidden="true">◆</span>;
  const links = useRef<SVGSVGElement>(null);
  const hasPlays = state.trick.length > 0;
  useLayoutEffect(() => { if (!hasPlays) links.current?.replaceChildren(); }, [hasPlays]);
  const ownAction = state.phase === 'bid' ? state.canBid : myTurn && ['play', 'trump'].includes(state.phase);
  return <div className="game-layout"><main>
    <div className="roundbar" aria-label={`第 ${state.round} 轮，共 ${state.maxRounds} 轮；已完成 ${state.completedTricks} 墩，共 ${state.cardsPerRound} 墩；顺时针出牌`}><span>轮 <b>{state.round}</b> / {state.maxRounds}</span><span className="trick-progress">墩 <b>{state.completedTricks}</b> / {state.cardsPerRound}</span></div>
    <section className="table"><div id="scene-host" className="scene-host" aria-hidden="true" /><div className="table-props" aria-hidden="true"><i className="prop-candle candle-left" /><i className="prop-candle candle-right" /><i className="prop-book">✦</i><i className="prop-orb" /><i className="prop-deck" /><i className="prop-coins" /></div><div className="table-ring" />
      <div className="opponents" data-count={state.players.length} aria-label="围桌席位">{state.players.filter(p => p.id !== me).map(p => {
        const index = state.players.findIndex(other => other.id === p.id), seat = relativeSeat(index, selfIndex, state.players.length);
        const identity = `${p.name} · 实赢 ${p.won} · 预测 ${p.bid ?? (p.bidSubmitted ? '已锁定' : '未预测')}${index === state.dealer ? ' · 庄家' : ''}${!p.online ? ' · 离线' : ''}`;
        const active = !done && !(state.phase === 'bid' && state.options.predictionMode !== 'public') && state.turn === index;
        return <div key={p.id} className={`player ${lead?.seat === index ? 'lead-seat' : ''} ${!p.online ? 'offline' : ''} ${active ? 'active' : ''}`} role="group" aria-label={identity} data-seat={seat} data-player={p.id} title={identity}>
          <SeatDetails model={model} player={p} index={index} dealer={index === state.dealer} lead={lead?.seat === index ? lead : null}>
            <span className="seat-plate" data-target-state={visibleTargetState(state, p)}>
              <span className="seat-name">{shortSeatName(p.name, index)}{domestic && (p.nicknameBadge ?? 0) > 1 && <small>#{p.nicknameBadge}</small>}{domestic && p.bot && <small>电脑</small>}</span>
              <span className="prediction">
                <span aria-label={`实赢 ${p.won} 墩`}><small>赢</small><b>{p.won}</b></span>
                <span aria-label={Number.isInteger(p.bid) ? `预测 ${p.bid} 墩` : p.bidSubmitted ? '预测已锁定，未公开' : '尚未预测'} className={Number.isInteger(p.bid) ? '' : 'target-secret'}><small>估</small><b>{p.bid ?? (p.bidSubmitted ? <Icon name="lock" /> : '—')}</b></span>
              </span>
            </span>
          </SeatDetails>
          {active && <span className="turn-label"><Icon name={state.phase === 'play' ? 'play' : 'target'} />{state.phase === 'play' ? '出牌' : state.phase === 'bid' ? '预测' : '选色'}</span>}
        </div>;
      })}</div>
      <Foresight model={model} />
      <div className={`played-cards ${state.players.length >= 5 ? 'compact-trick' : ''}`} style={{ inset: 0 }}><svg ref={links} className="played-links" aria-hidden="true" />{state.trick.map((play, index) => {
        const seat = relativeSeat(play.player, selfIndex, state.players.length), motion = model.cardTiming(play.card.id!);
        const owner = state.players[play.player], winning = currentWinner === play.player;
        const status = winning ? done ? '赢墩' : '领先' : index === 0 ? '首攻' : '';
        return <div key={play.card.id} className={`played ${winning ? 'winner' : ''} ${motion.enterMs < CARD_ENTER_MS ? 'card-enter' : ''} ${motion.collectMs !== null ? 'collect-winner' : ''}`} role="img" aria-label={`${owner.name}：${cardLabel(play.card)}${winning ? done ? '，赢墩' : '，当前领先' : ''}`} data-card-id={play.card.id} data-play-seat={seat} data-player={owner.id}><Card card={play.card} /><span className="card-contact-shadow" aria-hidden="true" /><small title={owner.name}><span className="played-name">{shortSeatName(owner.name, play.player, owner.id === me)}</span><span className="played-state" data-compact={status}>{status || '\u00a0'}</span><span className="played-value">{cardLabel(play.card)}</span></small></div>;
      })}</div><div className="table-caption">已完成 {state.completedTricks} / {state.cardsPerRound} 墩</div>
    </section>
    <OwnStatus model={model} player={player} yourTurn={yourTurn} />
    {done ? <Settlement model={model} /> : <section className={`action-panel bid-phase-${state.phase} ${ownAction ? 'your-action' : ''}`} tabIndex={-1} data-your-turn={yourTurn && (state.phase === 'bid' || state.phase === 'trump') ? 'true' : undefined}>
      {state.phase === 'play' && !player && <span id="turn-countdown" role="timer" />}
      <div className="action-title"><h3>{star}{state.lifecycle?.paused ? '牌局已暂停' : turnPrompt}{star}</h3><small className="win-reason">{state.phase === 'play' ? followSuitHint(state, me) : ''}</small></div>
      {state.phase === 'bid' && <BidWorkbench model={model} />}
      {myTurn && state.phase === 'trump' && <TrumpOptions model={model} />}
    </section>}
    {!spectating && <Hand model={model} player={player} myTurn={myTurn} yourTurn={yourTurn && state.phase === 'play'} />}
  </main><LastTrickPeek model={model} /><Scores model={model} /></div>;
}
