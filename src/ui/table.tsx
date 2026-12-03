import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { RoomModel, CardView, PlayerView, Suit } from './types';
import { Card, Icon, IconButton, Prediction, cardLabel } from './primitives';
import { SUITS, SUIT_NAMES, winner } from '../game.js';
import { leadInfo, seatColor } from '../table-summary.js';
import { bidStatus, bidSummary, suitHandCounts } from '../bid-status.js';
import { avatarCharacter } from '../graphemes.js';
import { relativeSeat, isSwipe, isUpwardPlaySwipe, playBlockedReason, sortCards, visibleTargetState } from '../hand-model.js';
import { shortSeatName } from '../table-layout.js';
import { CARD_ENTER_MS } from '../table-motion.js';
import { Scores } from './scores';
import { Settlement } from './settlement';
import { actionableTurn } from '../turn-cue.js';

import { parseLastTrick } from '../last-trick.js';
import { icon } from '../ui-icons.js';

function SeatDetails({ model, player, index, dealer, lead, children }: { model: RoomModel; player: PlayerView; index: number; dealer?: boolean; lead?: { label: string } | null; children: ReactNode }) {
  const prediction = bidStatus(model.state, player.id, { connected: model.practice || model.networkReady });
  const detail = `${player.name}${player.id === model.me ? ' · 你' : ''}${dealer ? ' · 庄家' : ''}${lead ? ` · ${lead.label}` : ''}${prediction === 'submitted' ? ' · 已预测' : prediction ? ' · 等待预测' : ''}`;
  return <button type="button" className="seat-details" data-player-details={player.id} onClick={() => model.actions?.showPlayerDetails(player.id)} aria-controls="table-score-panel" aria-expanded={model.scoresOpen && model.scoreSource === player.id} aria-label={`查看 ${detail}，实赢 ${player.won}，预测 ${player.bid ?? (player.bidSubmitted ? '已锁定' : '未提交')}`} title={detail}>
    <span className="avatar" data-bid-state={prediction} style={{ '--avatar-color': seatColor(index) } as CSSProperties} aria-hidden="true">
      <span className="avatar-glyph">{avatarCharacter(player.name)}</span>

      {dealer && <span className="dealer-badge" aria-hidden="true">庄</span>}
      {lead && <span className="lead-badge" aria-hidden="true">先</span>}
      {prediction && <span className="bid-state-mark" aria-hidden="true">{prediction === 'submitted' ? '✓' : '…'}</span>}
    </span>{children}
  </button>;
}

function OwnBadge({ model, player }: { model: RoomModel; player?: PlayerView }) {
  if (!player || model.state.phase === 'bid') return null;
  const index = model.state.players.indexOf(player);
  return <div className="own-dock"><button type="button" className="own-badge" data-player-details={player.id}
    data-target-state={visibleTargetState(model.state, player)}
    aria-label={`你，实赢 ${player.won}，预测 ${player.bid ?? '未提交'}，查看总分榜`}
    aria-controls="table-score-panel" aria-expanded={model.scoresOpen && model.scoreSource === player.id}
    onClick={() => model.actions?.showPlayerDetails(player.id)}>
    <span className="avatar" style={{ '--avatar-color': seatColor(index) } as CSSProperties} aria-hidden="true">{avatarCharacter(player.name)}</span>
    你 <Prediction player={player} target={visibleTargetState(model.state, player)} />
  </button></div>;
}

type HandPointer = { x: number; y: number; pointerId: number; selected: string | null };
const handCard = (target: EventTarget) => (target as Element).closest<HTMLButtonElement>('[data-card]');

function Hand({ model, player, myTurn, yourTurn }: { model: RoomModel; player?: PlayerView; myTurn: boolean; yourTurn: boolean }) {
  const { state, me, handExpanded, handPeekOpen, handSort, selectedCard, pendingPlay, networkReady, practice, quickPlay, selectionAuto, actions } = model;
  const isPeeking = !model.spectating && !handExpanded && !state.foresightActive &&
    ['play', 'trickEnd', 'trump'].includes(state.phase) && !(myTurn && state.phase === 'trump') &&
    !yourTurn && !handPeekOpen && !selectedCard;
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
      !pendingPlay && (practice || networkReady) &&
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
    if (!pendingPlay) actions?.selectHandCard(id);
  }

  if (state.foresightActive) return <section className="concealed-hand" aria-label="你的手牌" role="status">手牌暂时保密，全员预测后揭晓</section>;
  const selected = cards.find(card => card.id === selectedCard);
  const hovered = cards.find(card => card.id === model.hoveredCard && card.id !== selectedCard);
  const reason = pendingPlay ? '正在提交，等待房间确认' : selected ? !networkReady && !practice ? '连接恢复中，重新连接后再选择' : playBlockedReason(state, me, selected) : '';
  return <>
    <div className="hover-preview" hidden={!hovered || isPeeking} aria-live="polite">{hovered && <><Card card={hovered} /><span>查看 {cardLabel(hovered)}</span><small>点击选中，再确认出牌</small></>}</div>
    <section className={`hand-section ${handExpanded ? 'expanded' : ''} ${isPeeking ? 'is-peeking' : ''}`}
      aria-label="你的手牌" data-hand-peek={isPeeking} data-your-turn={yourTurn && state.phase === 'play' || undefined}
      onTransitionEnd={event => {
        if (event.target === event.currentTarget && event.propertyName === 'transform') actions?.handTransitionEnd();
      }}
      onClickCapture={event => {
        if (isPeeking) { event.stopPropagation(); actions?.setHandPeekOpen(true); }
      }}>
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
            onPointerEnter={event => { if (!isPeeking && event.pointerType === 'mouse' && card.id) actions?.inspectHandCard(card.id); }}
            onFocus={() => { if (card.id) actions?.inspectHandCard(card.id); }} onBlur={() => actions?.inspectHandCard(null)}
            suitBreak={handSort === 'suit' && i > 0 && (card.suit || card.kind) !== (cards[i-1].suit || cards[i-1].kind)}
            inspectable legal={myTurn && state.legal.includes(card.id!)} selected={card.id === selectedCard} />;
        }) : <p className="muted" aria-label="本轮手牌已出完" />}
      </div>
      {state.phase === 'play' && myTurn && (pendingPlay || selected) && <div className="play-confirm" data-submitting={pendingPlay} aria-busy={pendingPlay}>
        {reason && !pendingPlay ? <small className="play-block-reason" role="status">{reason}</small> :
          <button type="button" id="confirm-play" className="primary" disabled={pendingPlay}
            onClick={() => { if (selectedCard) actions?.submitPlay(selectedCard); }}>
            {pendingPlay ? '正在提交…' : selected && `打出 ${cardLabel(selected)}`}
          </button>}
      </div>}

    </section>
  </>;
}

/** Sibling of the table, matching the established floating tool placement. */
export function HandTools({ model }: { model: RoomModel }) {
  if (model.spectating || model.state.foresightActive) return null;
  return <div className="hand-tools" aria-label="手牌工具">
    <IconButton id="hand-expand" onClick={model.actions?.toggleHandExpanded} name={model.handExpanded ? 'fan' : 'expand'}
      label={model.handExpanded ? '切换扇形手牌' : '展开全部手牌'} aria-expanded={model.handExpanded} />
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
  const legal = state.bids;
  const [draft, setDraft] = useState(legal[0] ?? 0);
  const value = legal.includes(draft) ? draft : legal[0];
  const index = legal.indexOf(value);
  const large = summary.cardsPerRound >= 9;
  const locked = pendingBid != null || !actionableTurn(state, model.me, { connected: model.practice || model.networkReady, spectating: model.spectating });
  const choose = (bid: number) => { if (!locked && legal.includes(bid)) model.actions?.submitBid(bid); };
  const step = (direction: number) => { if (!locked && legal[index + direction] !== undefined) setDraft(legal[index + direction]); };
  return <>
    <small className="bid-prompt" role="status">{pendingBid != null ? `正在提交 ${pendingBid} 墩…` :
      <>叫几墩？（{'predicted' in summary && summary.public ? `已叫 ${summary.predicted}/${summary.cardsPerRound}` : `已交 ${summary.submittedCount}/${summary.totalPlayers}`}{summary.forbidden != null && ` · 禁选 ${summary.forbidden}`}）</>}</small>
    <div className={`bid-options ${large ? 'bid-stepper' : 'bid-direct'}`} role="group" aria-label="选择预测赢墩数" aria-busy={pendingBid != null}
      onKeyDown={event => {
        const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
        if (!direction || locked) return;
        event.preventDefault();
        if (large) {
          step(direction);
          event.currentTarget.querySelector<HTMLButtonElement>('.bid-commit')?.focus();
        } else {
          const current = Number((event.target as HTMLElement).dataset.bid);
          event.currentTarget.querySelector<HTMLButtonElement>(`[data-bid="${legal[legal.indexOf(current) + direction]}"]`)?.focus();
        }
      }}>
      {Array.from({ length: large ? 3 : summary.cardsPerRound + 1 }, (_, bid) =>
        <button type="button" key={bid} className="bid" data-bid={bid} disabled={locked || !legal.includes(bid)} aria-disabled={bid === summary.forbidden || undefined}
          data-bid-forbidden={bid === summary.forbidden || undefined} aria-label={bid === summary.forbidden ? summary.forbiddenText : `预测赢 ${bid} 墩`}
          title={bid === summary.forbidden ? summary.forbiddenText : undefined} onClick={() => choose(bid)}>{bid}</button>)}
      {large && <>
        <button type="button" aria-label="减少一墩" disabled={locked || index <= 0} onClick={() => step(-1)}>−</button>
        <output aria-label="预测墩数" aria-live="polite">{value} 墩</output>
        <button type="button" aria-label="增加一墩" disabled={locked || index >= legal.length - 1} onClick={() => step(1)}>＋</button>
        <button type="button" className="primary bid-commit" data-bid={value} disabled={locked} onClick={() => choose(value)}>确定</button>
      </>}
    </div>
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
  const bidding = state.phase === 'bid' ? bidSummary(state) : null;
  const actor = shortSeatName(state.players[state.turn]?.name, state.turn, false, false);
  const waiting = bidding && !state.canBid
    ? ('predicted' in bidding && bidding.public ? `等${actor}叫墩 · 已叫 ${bidding.predicted}/${bidding.cardsPerRound}` : `等待预估 · 已交 ${bidding.submittedCount}/${bidding.totalPlayers}`)
    : state.phase === 'trump' && !myTurn ? `等${actor}选主` : '';
  const links = useRef<SVGSVGElement>(null);
  const hasPlays = state.trick.length > 0;
  useLayoutEffect(() => { if (!hasPlays) links.current?.replaceChildren(); }, [hasPlays]);
  return <div className="game-layout"><main>
    <section className="table"><div id="scene-host" className="scene-host" aria-hidden="true" /><div className="table-props" aria-hidden="true"><i className="prop-candle candle-left" /><i className="prop-candle candle-right" /><i className="prop-book">✦</i><i className="prop-orb" /><i className="prop-deck" /><i className="prop-coins" /></div><div className="table-ring" />
      <div className="north-badge">
        <span className="roundbar" aria-label={`第 ${state.round} 轮，共 ${state.maxRounds} 轮；已完成 ${state.completedTricks} 墩，共 ${state.cardsPerRound} 墩；顺时针出牌`}>R{state.round}/{state.maxRounds}</span>
        <span aria-hidden="true">·</span><div className="trump-display" role="status" aria-live="polite" aria-atomic="true" />
      </div>
      {waiting && <div className="bid-wait-pill" role="status">{waiting}</div>}
      <div className="opponents" data-count={state.players.length} aria-label="围桌席位">{state.players.filter(p => p.id !== me).map(p => {
        const index = state.players.findIndex(other => other.id === p.id), seat = relativeSeat(index, selfIndex, state.players.length);
        const identity = `${p.name} · 实赢 ${p.won} · 预测 ${p.bid ?? (p.bidSubmitted ? '已锁定' : '未预测')}${index === state.dealer ? ' · 庄家' : ''}${!p.online ? ' · 离线' : ''}`;
        const active = !done && !(state.phase === 'bid' && state.options.predictionMode !== 'public') && state.turn === index;
        return <div key={p.id} className={`player ${lead?.seat === index ? 'lead-seat' : ''} ${!p.online ? 'offline' : ''} ${active ? 'active' : ''}`} role="group" aria-label={identity} data-target-state={visibleTargetState(state, p)} data-seat={seat} data-player={p.id} title={identity}>
          <SeatDetails model={model} player={p} index={index} dealer={index === state.dealer} lead={lead?.seat === index ? lead : null}>
            <span className="seat-plate">
              <span className="seat-name" title={p.name}>{shortSeatName(p.name, index, false, false)}{domestic && (p.nicknameBadge ?? 0) > 1 && `#${p.nicknameBadge}`}</span>
              <Prediction player={p} target={visibleTargetState(state, p)} />
            </span>
          </SeatDetails>
        </div>;
      })}</div>
      <Foresight model={model} />
      <div className={`played-cards ${state.players.length >= 5 ? 'compact-trick' : ''}`} style={{ inset: 0 }}><svg ref={links} className="played-links" aria-hidden="true" />{state.trick.map((play, index) => {
        const seat = relativeSeat(play.player, selfIndex, state.players.length), motion = model.cardTiming(play.card.id!);
        const owner = state.players[play.player], winning = currentWinner === play.player;
        const status = winning ? done ? '赢墩' : '领先' : index === 0 ? '首攻' : '';
        return <div key={play.card.id} className={`played ${winning ? 'winner' : ''} ${motion.enterMs < CARD_ENTER_MS ? 'card-enter' : ''} ${motion.collectMs !== null ? 'collect-winner' : ''}`} role="img" aria-label={`${owner.name}：${cardLabel(play.card)}${winning ? done ? '，赢墩' : '，当前领先' : ''}`} data-card-id={play.card.id} data-play-seat={seat} data-player={owner.id}><Card card={play.card} /><span className="card-contact-shadow" aria-hidden="true" /><small title={owner.name}><span className="played-name">{shortSeatName(owner.name, play.player, owner.id === me)}</span><span className="played-state" data-compact={status}>{status || '\u00a0'}</span></small></div>;
      })}</div>
    </section>
    <OwnBadge model={model} player={player} />
    {done ? <Settlement model={model} /> : (state.phase === 'bid' && state.canBid || state.phase === 'trump' && myTurn) &&
      <section className={`action-panel bid-phase-${state.phase} your-action`} tabIndex={-1} data-your-turn={yourTurn || undefined}>
        {state.phase === 'bid' ? <BidWorkbench key={`${model.roomEpoch}:${state.round}`} model={model} /> : <TrumpOptions model={model} />}
      </section>}
    {state.phase === 'play' && <span id="turn-countdown" className="sr-only" role="timer" />}
    {!spectating && <Hand model={model} player={player} myTurn={myTurn} yourTurn={yourTurn} />}
  </main><LastTrickPeek model={model} /><Scores model={model} /></div>;
}
