import { useEffect, type CSSProperties, type ButtonHTMLAttributes } from 'react';
import { icon } from '../ui-icons.js';
import { cardImage, loadCardImage } from '../card-art.js';
import { predictionState } from '../hand-model.js';
import { cardMark } from '../card-face.js';
import { SUIT_NAMES } from '../game.js';
import type { CardView, RoundResult } from './types';

// The only HTML bridge is the existing, closed vocabulary of static SVG paths.
export function Icon({name}: {name: string}) {
  return <span className="icon-fragment" aria-hidden="true" dangerouslySetInnerHTML={{__html: icon(name)}} />;
}
export function IconButton({name, label, children, ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {name: string; label: string}) {
  return <button type="button" {...props} className={`table-icon-button ${props.className || ''}`} aria-label={label} title={props.title || label}>
    <Icon name={name}/>{children && <span className="control-label">{children}</span>}
  </button>;
}
export function RoomCodeChip({code, onCopy}: {code: string; onCopy?: (trigger: HTMLButtonElement) => void}) {
  if (!code) return null;
  return <button type="button" id="room-code-chip" className="room-code-chip" aria-description={code} aria-label="复制房间码" title="复制房间码" onClick={event => onCopy?.(event.currentTarget)}>{code}<Icon name="copy"/></button>;
}
export function cardLabel(card: CardView) {
  return card.kind === 'wizard' ? '巫师 W' : card.kind === 'jester' ? '小丑 J' : `${SUIT_NAMES[card.suit!].split(' · ')[0]} ${card.rank}`;
}
type CardButtonProps = Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'style' | 'onPointerEnter' | 'onFocus' | 'onBlur'>;
export function Card({card, inspectable = false, legal = false, selected = false, suitBreak = false, style, ...handlers}: CardButtonProps & {card: CardView; inspectable?: boolean; legal?: boolean; selected?: boolean; suitBreak?: boolean}) {
  const mark = cardMark(card);
  useEffect(() => { void loadCardImage(card).catch(() => {}); }, [card.kind, card.suit, card.rank]);
  const identity = inspectable ? {'data-card': card.id, 'aria-pressed': selected} : {'data-visible-card': card.id};
  return <button type="button" {...identity} {...handlers} data-suit-break={suitBreak ? 'true' : undefined} className={`card ${card.suit || card.kind} ${legal ? 'playable' : ''} ${selected ? 'selected' : ''}`}
    style={{'--card-color': mark.color, backgroundImage: `url('${cardImage(card)}')`, ...style} as CSSProperties}
    disabled={!inspectable} tabIndex={inspectable ? undefined : -1}
    aria-label={`${cardLabel(card)}${legal ? '，合法牌' : ''}${selected ? '，已选中' : ''}`} title={`${mark.name} ${mark.value}`}>
    <span className="corner"><span className="card-value">{mark.value}</span><small>{mark.symbol}</small></span>
    {card.kind === 'number' && <span className="suit-mark" aria-hidden="true">{mark.symbol}</span>}
  </button>;
}

export function Prediction({ player, target = predictionState(player) }: { player: Pick<RoundResult, 'bid' | 'won' | 'bidSubmitted'>; target?: string }) {
  const { bid, won } = player;
  const mark = target === 'matched' ? '✓' : target === 'over' ? '✕' : '';
  return <span className="prediction" data-target-state={target}
    aria-label={`实赢 ${won}，预测 ${bid ?? (player.bidSubmitted ? '已锁定' : '未提交')}`}>
    {won}/{bid ?? '—'}{mark && <i aria-hidden="true">{mark}</i>}
  </span>;
}
