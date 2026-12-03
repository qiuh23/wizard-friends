import { leadSuit, SUIT_NAMES } from './game.js';
import { lerp } from './table-layout.js';

export function followSuitHint(state, me) {
  if (state.options?.deckMode === 'mono') return '单色牌库不跟花色，可出任意牌';
  const suit = leadSuit(state.trick ?? [], state.options?.deckMode);
  if (!suit) return '本墩可自由出牌';
  const color = `${SUIT_NAMES[suit].split(' · ')[0]}色`;
  const player = state.players[state.turn];
  if (player?.id === me && player.hand && !player.hand.some(c => c.kind === 'number' && c.suit === suit)) {
    return `你没有${color}，可出任意牌`;
  }
  return `须跟${color}；W / J 随时可出`;
}

// Presentation order is relative to the viewer; engine seat indices never change.
export function relativeSeat(index, self, count) { return (index - Math.max(0, self) + count) % count; }
export function seatPosition(index, self, count, radius = 1) {
  const seat = relativeSeat(index, self, count), angle = seat * Math.PI * 2 / count;
  // Increasing engine seats run clockwise from the viewer at the bottom.
  return { seat, x: 50 - Math.sin(angle) * 42 * radius, y: 51 + Math.cos(angle) * 39 * radius };
}
export function landscapeSeatPosition(index, self, count) {
  const seat = relativeSeat(index, self, count);
  const ring = {
    3: [[14,100],[18,27],[82,27]],
    4: [[14,100],[6,76],[50,-12],[94,76]],
    5: [[14,100],[6,76],[32,9],[68,9],[94,76]],
    6: [[14,100],[6,76],[23,9],[50,-12],[77,9],[94,76]],
  }[count];
  return { seat, x: ring[seat][0], y: ring[seat][1] };
}
export function targetStatus(player, settled = false) {
  if (!Number.isInteger(player?.bid)) return { text: '等待预估', value: '—', state: 'unknown' };
  const gap = player.bid - player.won;
  if (gap < 0) return { text: '超出', value: -gap, state: 'over' };
  if (gap > 0) return { text: '还差', value: gap, state: 'pending' };
  return { text: settled ? '本轮成功' : '暂时达标', value: 0, state: settled ? 'success' : 'matched' };
}
export function predictionState(player) {
  if (!Number.isInteger(player?.bid)) return 'pending';
  if (player.won === player.bid) return 'matched';
  return player.won > player.bid ? 'over' : 'under';
}
export function visibleTargetState(state, player) {
  return ['play', 'trickEnd', 'roundEnd', 'finished'].includes(state?.phase) ? predictionState(player) : 'pending';
}
export function playBlockedReason(state, me, card) {
  if (state.lifecycle?.paused) return '房主已暂停，恢复后可操作';
  if (state.lifecycle?.continuationVote) return '正在进行到期续赛投票';
  if (state.lifecycle?.reconnecting) return '等待玩家重连，计时已冻结';
  if (state.phase !== 'play') return state.phase === 'bid' ? '请先完成本轮预估' : '当前不是出牌阶段';
  if (state.players[state.turn]?.id !== me) return '尚未轮到你，可先查看手牌';
  if (!state.legal?.includes(card.id)) {
    const suit = leadSuit(state.trick ?? [], state.options?.deckMode);
    return suit ? `有${SUIT_NAMES[suit].split(' · ')[0]}色牌，必须跟色；W/J 可出` : '这张牌已不可出，请重新选择';
  }
  return '';
}
export function sortCards(cards, mode = 'suit') {
  const suitOrder = ['blue', 'red', 'green', 'yellow'];
  const strength = c => c.kind === 'wizard' ? 101 : c.kind === 'jester' ? -1 : c.rank;
  return [...cards].sort((a, b) => mode === 'rank' ? strength(a) - strength(b) :
    (suitOrder.indexOf(a.suit) - suitOrder.indexOf(b.suit)) || strength(a) - strength(b));
}
export function isSwipe(start, end, threshold = 10) { return Math.hypot(end.x - start.x, end.y - start.y) > threshold; }

// Vanilla adaptation of the shallow fan geometry in Card Dealer. A readable
// corner stays exposed at 15–20 cards; small hands use larger faces and air.
export function desktopFan(count, width, inspected = -1, selected = -1, landscape = 0) {
  const cardWidth = lerp(count <= 5 ? 92 : count <= 15 ? 82 : 74, count <= 5 ? 48 : 44, landscape);
  const cardHeight = cardWidth * 1.5, edge = 20;
  const room = Math.max(0,width - cardWidth - edge * 2);
  const step = count > 1 ? Math.min(count <= 5 ? 78 : 54,room/(count-1)) : 0;
  const active = inspected >= 0 ? inspected : selected;
  const opening = lerp(14, 6, landscape);
  return {cardWidth,cardHeight,step,poses:Array.from({length:count},(_,i)=>{
    const offset=i-(count-1)/2,reach=count>1?offset/Math.max(1,(count-1)/2):0;
    return {x:width/2-cardWidth/2+offset*step,y:lerp(26, 4, landscape)+reach*reach*lerp(8, 3, landscape),
      angle:reach*Math.min(lerp(12, 6, landscape),Math.max(0,count-1)*1.2)*(active>=0 ? 1.06 : 1),
      push:active<0 || i===active ? 0 : Math.sign(i-active)*opening,
      lift:i===selected ? lerp(-26, -9, landscape) : i===inspected ? lerp(-18, -7, landscape) : 0,
      z:i===inspected ? 300 : i===selected ? 250 : 100+i};
  })};
}

export function autoSelectedCard(state, me, { connected = true, spectating = false, handCollapsed = false } = {}) {
  if (spectating || !connected || handCollapsed || state?.phase !== 'play' || state.legal?.length !== 1) return null;
  const player = state.players[state.turn];
  if (player?.id !== me) return null;
  const card = player.hand?.find(c => c.id === state.legal[0]);
  return card && !playBlockedReason(state, me, card) ? card.id : null;
}

export function isUpwardPlaySwipe(start, end) {
  const dx = end.x - start.x, dy = end.y - start.y;
  return dy <= -48 && Math.abs(dy) > Math.abs(dx) * 1.4;
}

export function shouldUseDesktopFan({ count, width, desktop, landscape, finePointer, expanded, fanLandscape = landscape }) {
  if (expanded || (!desktop && !landscape)) return false;
  if (count <= 1) return true;
  const fan = desktopFan(count, width, -1, -1, fanLandscape);
  if (!finePointer) return landscape ? count <= 8 && fan.step >= 36 : count <= 10 && fan.step >= 44;
  return fan.step >= 36 && (!landscape || count <= 10);
}
