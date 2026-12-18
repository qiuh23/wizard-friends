import { BREAKPOINTS } from './breakpoints.js';
import { relativeSeat, seatPosition } from './hand-model.js';
import { LEADING_CARD_SCALE, COMPACT_LEADING_CARD_SCALE } from './table-motion.js';
import {
  adaptiveTablePlaySlots, computeTableZones, fitCompactTablePlaySlots, lerp, shortSeatName,
  tableLayoutFits, tableLayoutMode, tableLayoutProfile, tablePlaySlots, tableRect, visibleTableRect,
} from './table-layout.js';

const layouts = new WeakMap();
// React replaces the table mount on authoritative view changes.
let trickLayout = null;
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];

function css(node, property, value) {
  const text = String(value);
  if (!node || (node.style.getPropertyValue(property) || '') === text) return false;
  node.style.setProperty(property, text);
  return true;
}
const px = (node, property, value) => css(node, property, `${value}px`);
function data(node, property, value) {
  const text = String(value);
  if (node.dataset[property] !== text) node.dataset[property] = text;
}

function layoutInputs(table, state, me, spectating, reducedMotion, feltBounds, centerKeepOut) {
  const boxes = new Map();
  const measure = (node, includeHidden = false) => {
    if (!node) return null;
    if (!boxes.has(node)) {
      const { left, top, width, height } = node.getBoundingClientRect();
      const style = node === table ? tableStyle : getComputedStyle(node);
      boxes.set(node, !node.hidden && style.display !== 'none' && (includeHidden || style.visibility !== 'hidden') && width && height
        ? tableRect(left, top, left + width, top + height) : null);
    }
    return boxes.get(node);
  };
  const read = selector => measure($(selector));
  const tableStyle = getComputedStyle(table);
  const rect = measure(table);
  if (!rect) return null;
  const safeArea = Object.fromEntries(['top', 'right', 'bottom', 'left'].map(edge =>
    [edge, parseFloat(tableStyle['padding' + edge[0].toUpperCase() + edge.slice(1)]) || 0]));
  const viewport = window.visualViewport;
  const visualViewport = viewport && { width: viewport.width, height: viewport.height, offsetTop: viewport.offsetTop, offsetLeft: viewport.offsetLeft };
  const body = document.body;
  const handExpanded = body.classList.contains('hand-expanded');
  const foresightActive = !spectating && !!state.foresightActive;
  const profile = tableLayoutProfile(rect.width, rect.height);
  const host = table.querySelector('.scene-host');
  const canvas = host?.querySelector('canvas');
  const canvasRect = measure(canvas);
  const frame = canvasRect ?? rect;
  const mode = body.dataset.tableLayout;
  const physical = feltBounds?.(frame.width, frame.height, tableLayoutMode(rect.width, rect.height) === 'strip');
  const felt = physical && tableRect(frame.left + physical.left + 8, frame.top + physical.top + 8,
    frame.left + physical.right - 8, frame.top + physical.bottom - 8);

  const dial = typeof centerKeepOut === 'function' ? centerKeepOut(frame) : centerKeepOut;
  const badge = read('.north-badge'), toolbar = read('.game-toolbar');
  const headerBottom = Math.max(rect.top, ...[badge, toolbar, read('[data-lobby-navigation]')].filter(Boolean).map(box => box.bottom));
  const actionPanel = read('.action-panel') ?? read('.turn-status-dock'), settlement = $('.settlement-panel');
  const settlementRect = measure(settlement);
  const confirmNode = $('.play-confirm') ?? $('.play-guidance'), confirmBox = measure(confirmNode), result = read('.table-result');
  const handNode = $('.hand-section');
  const measuredHand = (handNode?.querySelector('.hand > .muted') ? null : measure(handNode)) ?? read('.concealed-hand');
  const handPeeking = !!handNode?.classList.contains('is-peeking');
  const handRect = measuredHand && handPeeking
    ? tableRect(measuredHand.left, rect.bottom - 36, measuredHand.right, rect.bottom) : measuredHand;
  const confirm = confirmBox;
  const actionBoxes = [actionPanel, confirm, result].filter(Boolean);
  const actionRect = actionBoxes.length ? tableRect(
    Math.min(...actionBoxes.map(box => box.left)), Math.min(...actionBoxes.map(box => box.top)),
    Math.max(...actionBoxes.map(box => box.right)), Math.max(...actionBoxes.map(box => box.bottom))) : null;
  const fanHeight = parseFloat(body.style.getPropertyValue('--fan-height')) || 194;
  const handCount = parseFloat(body.style.getPropertyValue('--hand-count')) || 1;
  const ownStatusRect = read('.own-badge'), ownAvatar = $('.own-badge .avatar');
  const ownAvatarRect = measure(ownAvatar);
  const banner = $('.spectator-banner'), activity = $('.spectator-activity');
  const spectatorBannerRect = banner?.textContent.trim() ? measure(banner) : null;
  const spectatorActivityRect = measure(activity);
  const lifecycleBanner = read('.lifecycle-banner');
  const foresightPanel = table.querySelector('.foresight-hands');
  const docks = [ownStatusRect, ...actionBoxes, handExpanded ? null : handRect];
  const notice = read('#notice');
  const obstacles = [badge, notice, measure(foresightPanel), lifecycleBanner, read('.hand-tools')];
  const chat = $('#room-chat'), chatRect = measure(chat);
  const overlayDocks = [ownStatusRect, handRect, confirm, read('.action-panel:not(.settlement-panel)'), read('.settlement-actions')].filter(Boolean);
  const seats = new Map(all('.opponents [data-player]').map(node => {
    const avatar = node.querySelector('.avatar'), detail = node.querySelector('.seat-details');
    const box = measure(node, true), face = measure(avatar, true), detailBox = measure(detail, true);
    // Keep local offsets independent of the previous layout's seat positions.
    return [node.dataset.player, { node, avatar, height: box?.height ?? 0,
      avatarOffset: box && face ? [face.left + (face.width - box.width) / 2 - box.left, face.top + (face.height - box.height) / 2 - box.top] : [0, 0],
      details: box && detailBox ? [detailBox.left - box.left, detailBox.top - box.top, detailBox.width, detailBox.height] : null }];
  }));
  const played = $('.played-cards');
  const links = played?.querySelector('.played-links');
  const cards = [...table.querySelectorAll('.played')].map(node => ({
    node, id: node.dataset.cardId, player: node.dataset.player, winner: node.classList.contains('winner'),
    name: node.querySelector('.played-name'), face: node.querySelector('.card'),
  }));
  const key = JSON.stringify([rect, safeArea, visualViewport, felt, dial, canvasRect, mode, table.dataset.lowHeight,
    headerBottom, actionBoxes, confirmBox, handRect, ownStatusRect, ownAvatarRect, spectatorBannerRect, spectatorActivityRect,
    docks, obstacles, chatRect, overlayDocks, settlementRect, handExpanded, handPeeking, foresightActive, fanHeight, handCount,
    state.phase, state.round, state.completedTricks, !!state.lifecycle?.paused, spectating, me, reducedMotion,
    window.innerWidth, window.innerHeight, state.players.map(player => [player.id, player.name]),
    [...seats.values()].map(({ height, avatarOffset, details }) => [height, avatarOffset, details]),
    cards.map(({ id, player, winner }) => [id, player, winner])]);
  const nodes = [canvas, played, links, ...[...seats.values()].flatMap(({ node, avatar }) => [node, avatar]),
    ownAvatar, chat, settlement, handNode, confirmNode, ...cards.flatMap(({ node, name, face }) => [node, name, face])];
  return { key, nodes, rect, safeArea, visualViewport, handExpanded, handPeeking, foresightActive, felt, centerKeepOut: dial,
    host, canvas, canvasRect, notice, headerBottom, actionRect, actionPanel, handNode, handRect,
    ownStatusRect, ownAvatar, ownAvatarRect, spectatorBannerRect, spectatorActivityRect, lifecycleBanner, foresightPanel,
    docks, obstacles, chat, chatRect, overlayDocks, settlement, settlementRect, seats, played, links, cards, mode,
    fanHeight, handCount, confirm, confirmNode, result };
}

function sameInputs(a, b) {
  return a?.key === b.key && a.nodes.length === b.nodes.length && a.nodes.every((node, i) => node === b.nodes[i]);
}

function computeSeats(input, zones, ordered, me) {
  const { rect, safeArea, handExpanded, foresightActive } = input;
  const { stageRect, landscape, tallPortrait } = zones;
  const narrow = rect.width <= BREAKPOINTS.mobileMax;
  const row = narrow || foresightActive || (rect.width <= BREAKPOINTS.tabletMax && rect.height > rect.width && handExpanded);
  const seatCount = ordered.length - Number(ordered.some(player => player.id === me));
  const hasOwnSeat = seatCount !== ordered.length;
  const compactCount = lerp(Math.max(1, seatCount), ordered.length, landscape);
  const left = row ? rect.left + Math.max(10, safeArea.left) : Math.max(stageRect.left, rect.left + 10);
  const right = row ? rect.right - Math.max(10, safeArea.right) : Math.max(left, Math.min(stageRect.right, rect.right - 10));
  const width = right - left;
  const seatCap = narrow ? (ordered.length >= 5 ? 72 : 96) : (ordered.length >= 5 ? 108 : 132);
  const seatWidth = Math.max(0, Math.min(width / Math.max(1, compactCount) - 4, seatCap));
  const top = Math.max(input.headerBottom + 26, (input.notice?.bottom ?? 0) + 21);
  const bottom = rect.bottom - (narrow ? lerp(250, 290, tallPortrait) : 300);
  const rowY = top;
  const avatars = new Map();
  if (me && input.ownAvatarRect) {
    const box = input.ownAvatarRect;
    avatars.set(me, { x: box.left + box.width / 2, y: box.top + box.height / 2, node: input.ownAvatar });
  } else if (me && hasOwnSeat) {
    // The badge is absent at settlement, but the viewer still has a collection target.
    avatars.set(me, { x: rect.left + rect.width / 2,
      y: rect.bottom - zones.keyboardInset - Math.max(24, safeArea.bottom + 14), node: null });
  }
  const seatObstacles = zones.stageObstacles.filter(box => box === input.spectatorBannerRect ||
    box === input.spectatorActivityRect || box === input.ownStatusRect || box === input.lifecycleBanner);
  const writes = ordered.flatMap(player => {
    const measured = input.seats.get(player.id);
    if (!measured) return [];
    const { node, avatar, avatarOffset, details } = measured;
    const transitionHeight = ordered.length >= 5 ? 28 : 32;
    const height = Math.max(measured.height, transitionHeight);
    const rowIndex = player.seat + (hasOwnSeat ? -.5 : .5);
    // Put upper desktop plates on the rear rail, clear of the candle clusters.
    const rear = input.centerKeepOut && !row && rect.width > BREAKPOINTS.tabletMax &&
      landscape === 0 && player.position.y <= 32;
    const rearSide = Math.sign(player.seat * 2 - ordered.length);
    const ringX = rear ? left + width / 2 + rearSide * Math.max(width * .17, seatWidth + 6)
      : left + width * player.position.x / 100;
    const ringY = top + (player.position.y - 12) / 78 * Math.max(0, bottom - top);
    const stripX = left + width * (player.seat + .5) / ordered.length;
    const insetX = left + seatWidth / 2;
    const targetX = lerp(row ? left + width * rowIndex / Math.max(1, seatCount) : ringX, stripX, landscape);
    const x = Math.max(insetX, Math.min(right - seatWidth / 2, targetX));
    const halfHeight = height / 2;
    const upperEdge = rear ? Math.max(zones.headerRect.bottom, input.notice?.bottom ?? 0)
      : row ? input.headerBottom : lerp(stageRect.top, input.headerBottom, landscape);
    const minY = upperEdge + halfHeight + 6;
    const maxY = stageRect.bottom - halfHeight;
    const blocked = seatObstacles.filter(box => box.left < x + seatWidth / 2 && box.right > x - seatWidth / 2);
    const preferredY = rear ? stageRect.top - halfHeight - 6 : lerp(row ? top : ringY, rowY, landscape);
    const candidates = [Math.max(minY, Math.min(maxY, preferredY)),
      ...blocked.flatMap(box => [box.top - 4 - halfHeight, box.bottom + 4 + halfHeight])];
    candidates.sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY));
    const availableY = candidates.find(y => y >= minY && y <= maxY &&
      blocked.every(box => y + halfHeight <= box.top - 4 || y - halfHeight >= box.bottom + 4));
    const fits = seatWidth > 0 && availableY !== undefined;
    const y = availableY ?? minY;
    if (avatar && fits) avatars.set(player.id, { x: x + avatarOffset[0], y: y + avatarOffset[1], node: avatar });
    const box = fits ? tableRect(x - seatWidth / 2, y - height / 2, x + seatWidth / 2, y + height / 2) : null;
    const detailTop = y - measured.height / 2 + (details?.[1] ?? 0);
    const detail = box && details ? tableRect(box.left + details[0], detailTop,
      box.left + details[0] + details[2], detailTop + details[3]) : null;
    return [{ node, x, y, box, detail, fits }];
  });
  return { avatars, seatWidth, writes };
}

/**
 * Read the current view, compute one layout, then commit it to the DOM.
 * @returns {boolean} Whether table layout was recalculated.
 */
export function updateTableLayout({ state, me, tableMotion, playOrigins, reducedMotion = false, drawHTMLCards,
  feltBounds, centerKeepOut, force = false, spectating = !!state?.spectator, onLayoutSnapshot, onLayoutInvalidated }) {
  const table = $('.table');
  if (!table || !state) return false;
  const input = layoutInputs(table, state, me, spectating, reducedMotion, feltBounds, centerKeepOut);
  if (!input || (!force && sameInputs(layouts.get(table), input))) return false;
  const { rect, safeArea, visualViewport, handExpanded, handPeeking, foresightActive, cards, played, host, canvas, canvasRect } = input;
  const zones = computeTableZones({ ...rect, safeArea, visualViewport, phase: state.phase, spectating, handExpanded,
    handPeeking, foresightActive, feltBounds: input.felt, headerBottom: input.headerBottom, actionRect: input.actionRect,
    handRect: input.handRect, ownStatusRect: input.ownStatusRect, spectatorBannerRect: input.spectatorBannerRect,
    spectatorActivityRect: input.spectatorActivityRect, docks: input.docks, obstacles: input.obstacles });
  const { headerRect, stageRect, actionRect, handRect, stageObstacles, mode, landscape } = zones;
  const self = Math.max(0, state.players.findIndex(player => player.id === me));
  const ordered = state.players.map((player, index) => ({
    id: player.id, seat: relativeSeat(index, self, state.players.length), position: seatPosition(index, self, state.players.length),
  })).sort((a, b) => a.seat - b.seat);
  const { avatars, seatWidth, writes } = computeSeats(input, zones, ordered, me);
  const seats = new Map(writes.map(({ node, x, y, box, detail }) => [node.dataset.player, { x, y, width: seatWidth, rect: box, detail }]));

  const obstacles = [...stageObstacles, ...writes.flatMap(({ box, detail }) => [box, detail])].filter(visibleTableRect);
  // Short landscape gives the status dock a little extra room. Scale the
  // margin with the table so a narrow phone keeps enough width for all cards.
  const column = Math.max(0, Math.min(164, rect.width * .17) - (stageRect.left - rect.left));
  const left = Math.max(rect.left + 10, stageRect.left + column * landscape);
  const area = { ...stageRect, left: Math.min(left, stageRect.right), right: Math.min(stageRect.right, rect.right - 10) };
  let layout, nextTrickLayout;
  if (played && cards.length && ordered.length) {
    const done = ['trickEnd', 'roundEnd', 'finished'].includes(state.phase);
    const scope = `${state.round}:${state.completedTricks + (done ? 0 : 1)}`;
    const dial = mode === 'ring' ? input.centerKeepOut : null;
    const geometry = [dial?.left, dial?.top, dial?.right, dial?.bottom, rect.left, rect.top, rect.width, rect.height, foresightActive, handExpanded, me,
      ...ordered.map(p => p.id)].join(':');
    const previous = trickLayout;
    const reusable = previous?.scope === scope && previous.geometry === geometry &&
      tableLayoutFits(previous.layout, area, dial ? [...obstacles, dial] : obstacles);
    const preferredWidth = 112;
    // Keep compact landscape packing through the strip-to-ring transition.
    const adaptive = rect.width <= BREAKPOINTS.mobileMax || landscape >= .4;
    layout = reusable ? previous.layout : (mode === 'ring' && (dial || !adaptive)
      ? tablePlaySlots(area, ordered, preferredWidth, false, obstacles, dial) : null) ??
      adaptiveTablePlaySlots(area, ordered, obstacles, preferredWidth) ??
      fitCompactTablePlaySlots(area, ordered, obstacles) ?? fitCompactTablePlaySlots(stageRect, ordered, obstacles);
    nextTrickLayout = { scope, geometry, layout };
  }
  const winner = avatars.get(cards.find(card => card.winner)?.player);
  const anchors = new Map();
  const playerLabels = new Map(state.players.map((player, index) => [player.id, shortSeatName(player.name, index, player.id === me)]));
  for (const card of cards) {
    const slot = layout?.slots.get(card.player);
    if (!slot) continue;
    const x = slot.x, y = slot.rect.top + 4 + layout.width * .67;
    const avatar = avatars.get(card.player);
    const hand = playOrigins?.get(card.id);
    const from = hand ? { x: hand.x * window.innerWidth, y: hand.y * window.innerHeight } : avatar;
    anchors.set(card.id, { node: card.node, player: card.player, x, y, width: layout.width, height: layout.width * 1.5,
      angle: slot.angle, offsets: [(from?.x ?? x) - x, (from?.y ?? y) - y, (winner?.x ?? x) - x, (winner?.y ?? y) - y],
      color: avatar?.node?.style.getPropertyValue('--avatar-color') || '#f3ead6', slot });
  }
  // TableLayoutSnapshot uses viewport CSS pixels for both renderers.
  // Its DOM identities and trick ownership let consumers reject stale anchors.
  const snapshot = { table, host, canvas, canvasRect, tableRect: rect, zones, seats, centerKeepOut: input.centerKeepOut, layout, cards: anchors,
    trickPlayers: new Map(cards.map(({ id, player }) => [id, player])), viewer: me };
  const chatClearance = input.chatRect && Math.max(0, Math.min(rect.bottom - zones.keyboardInset, ...input.overlayDocks
    .filter(box => box.left < input.chatRect.right && box.right > input.chatRect.left && box.bottom > input.chatRect.top)
    .map(box => box.top)) - input.chatRect.top - 8);
  const low = mode === 'strip' && rect.height <= 340;
  const modeChanged = input.mode !== mode || table.dataset.lowHeight !== String(low);
  const emphasis = lerp(LEADING_CARD_SCALE, COMPACT_LEADING_CARD_SCALE, landscape);

  // All geometry above comes from the read phase or the computed boxes.
  const body = document.body;
  data(table, 'layoutMode', mode);
  data(body, 'tableLayout', mode);
  data(table, 'lowHeight', low);
  px(body, '--chat-panel-height', input.chatRect?.height ?? 0);
  const decisionChanged = px(body, '--decision-bottom', input.handRect ? rect.bottom - input.handRect.top + 8 : Math.max(8, safeArea.bottom));
  px(body, '--action-panel-height', input.actionPanel?.height ?? 0);
  px(body, '--own-badge-height', input.ownStatusRect?.height ?? 0);
  px(body, '--zone-header-bottom', headerRect.bottom);
  px(body, '--zone-stage-top', stageRect.top);
  px(body, '--zone-stage-bottom', stageRect.bottom);
  px(body, '--zone-action-top', actionRect.top);
  px(body, '--zone-hand-top', handRect.top);
  px(body, '--ui-overlay-bottom', zones.overlayBottom);
  px(body, '--ui-overlay-max-height', zones.maxOverlayHeight);
  const safeAreaChanged = css(table, 'padding-bottom', 'env(safe-area-inset-bottom)');
  const dockChanged = writeHandDock(input, zones);
  css(table, '--leader-scale', emphasis);
  px(table, '--seat-width', seatWidth);
  for (const { node, x, y, fits } of writes) {
    px(node, '--seat-x', x - rect.left);
    px(node, '--seat-y', y - rect.top);
    px(node, 'width', seatWidth);
    css(node, 'visibility', fits ? '' : 'hidden');
  }
  if (played && layout) {
    data(played, 'layout', layout.fallback ? 'fallback' : mode);
    px(played, '--played-width', layout.width);
    px(played, '--played-slot-width', layout.slotWidth);
    px(played, '--played-slot-height', layout.slotHeight);
  }
  if (input.links) {
    const viewBox = `0 0 ${rect.width} ${rect.height}`;
    if (input.links.getAttribute('viewBox') !== viewBox) input.links.setAttribute('viewBox', viewBox);
  }
  for (const card of cards) {
    const anchor = anchors.get(card.id);
    css(card.node, 'visibility', anchor ? '' : 'hidden');
    if (!anchor) continue;
    px(card.node, '--play-x', anchor.slot.x - rect.left);
    px(card.node, '--play-y', anchor.slot.y - rect.top);
    css(card.node, '--table-angle', `${anchor.angle}deg`);
    css(card.node, '--player-color', anchor.color);
    ['--from-x', '--from-y', '--winner-dx', '--winner-dy'].forEach((name, i) => px(card.node, name, anchor.offsets[i]));
    // The legacy fallback overrides top to zero. Use the same face center in both renderers.
    if (card.face?.style) css(card.face, 'top', layout.fallback ? 'calc(4px - var(--played-width) * .08)' : '');
    const name = playerLabels.get(card.player);
    if (card.name && card.name.textContent !== name) card.name.textContent = name;
  }
  if (mode === 'strip' && chatClearance !== null) px(input.chat, '--chat-strip-clearance', chatClearance);
  if (input.settlementRect) px(input.settlement, '--settlement-dock-top', Math.max(0, input.settlementRect.top));
  if (foresightActive && input.foresightPanel) writeForesight(table, input, zones, writes);
  tableMotion.setEmphasisScale(emphasis, { immediate: reducedMotion || !!state.lifecycle?.paused });
  if (nextTrickLayout && !modeChanged && !dockChanged) trickLayout = nextTrickLayout;
  layouts.set(table, input);
  onLayoutSnapshot?.(snapshot);
  if (modeChanged || dockChanged || safeAreaChanged || decisionChanged) onLayoutInvalidated?.();
  drawHTMLCards?.();
  return true;
}

function writeHandDock(input, zones) {
  const { rect, safeArea, handNode, handRect, handExpanded, foresightActive, fanHeight, handCount, confirm, result } = input;
  const { landscape, tallPortrait, lowLandscape, maxOverlayHeight, keyboardInset } = zones;
  const portrait = rect.width <= BREAKPOINTS.mobileMax && rect.height > rect.width;
  const regular = handNode && handRect && !handExpanded && !foresightActive;
  let height = '', bottom = '', gap = '', left = '', width = '';
  if (regular && portrait) {
    height = `${result ? 116 : lerp(84, 116, tallPortrait)}px`;
    bottom = 'max(52px, calc(env(safe-area-inset-bottom) + 46px))';
    gap = `${confirm ? lerp(50, 60, tallPortrait) : 6}px`;
  } else if (regular && rect.width > BREAKPOINTS.tabletMax && rect.width > rect.height && landscape > 0) {
    height = `${lerp(fanHeight, lerp(72, 84, lowLandscape), landscape)}px`;
    bottom = `max(${lerp(12, 8, landscape)}px, env(safe-area-inset-bottom))`;
    const compactLeft = 164 + safeArea.left;
    const compactWidth = rect.width - compactLeft - 190 - safeArea.right;
    const desktopWidth = Math.min(rect.width - 560, 132 + (handCount - 1) * 54);
    const desktopLeft = rect.width / 2 + 75 - desktopWidth / 2;
    left = `${rect.left + lerp(desktopLeft, compactLeft, landscape)}px`;
    width = `${lerp(desktopWidth, Math.max(0, compactWidth), landscape)}px`;
  }
  const body = document.body;
  return [
    css(body, '--hand-height', height),
    css(body, '--hand-bottom', bottom),
    css(body, '--dock-gap', gap),
    css(handNode, 'height', landscape > 0 && !portrait ? height : ''),
    css(handNode, 'left', left),
    css(handNode, 'right', width ? 'auto' : ''),
    css(handNode, 'width', width),
    css(handNode, 'max-height', handExpanded && keyboardInset ? `${maxOverlayHeight}px` : ''),
    css(handNode, 'translate', handExpanded && keyboardInset ? `0 -${keyboardInset}px` : ''),
  ].some(Boolean);
}

function writeForesight(table, input, zones, seats) {
  const { rect, actionPanel, handRect, ownStatusRect, lifecycleBanner } = input;
  const top = Math.max(zones.headerRect.bottom, lifecycleBanner?.bottom ?? rect.top,
    ...seats.map(seat => seat.box?.bottom ?? rect.top)) + 8;
  const left = Math.max(rect.left + 10, zones.headerRect.left);
  const right = Math.min(rect.right - 10, zones.headerRect.right);
  const bottom = Math.min(rect.bottom - 8, ...[ownStatusRect, handRect, actionPanel].filter(Boolean).map(box => box.top - 8));
  const width = Math.max(0, Math.min(1000, right - left));
  px(table, '--foresight-left', left + Math.max(0, (right - left - width) / 2) - rect.left);
  px(table, '--foresight-top', top - rect.top);
  px(table, '--foresight-width', width);
  px(table, '--foresight-height', Math.max(0, bottom - top));
}

// Place optional ink after card packing. These badges must never shrink the playable area.
const deckPositions = new WeakMap();
export function positionFeltReadouts({ table, tableRect: frame, layout, seats, zones, centerKeepOut }, deck) {
  const capsule = table.querySelector('.deck-count-capsule');
  const badges = [...table.querySelectorAll('.felt-seat-telemetry')];
  const area = zones.stageRect;
  const obstacles = [...zones.stageObstacles, centerKeepOut, ...Array.from(seats.values()).flatMap(s => [s.rect, s.detail]),
    ...Array.from(layout?.slots.values() ?? [], s => s.rect)].filter(Boolean);
  if (capsule) {
    data(capsule, 'positioned', !!deck);
    if (deck) {
      const x = deck.left + deck.width / 2, y = deck.top + deck.height * .8;
      const dx = x - frame.left, dy = y - frame.top;
      let cached = deckPositions.get(capsule);
      if (!cached) deckPositions.set(capsule, cached = {});
      if (cached.x !== dx) px(capsule, '--deck-x', cached.x = dx);
      if (cached.y !== dy) px(capsule, '--deck-y', cached.y = dy);
      obstacles.push(tableRect(x - 24, y - 12, x + 24, y + 12));
    }
  }
  if (!badges.length || zones.mode !== 'ring' || frame.width <= 480) return;
  const cx = (area.left + area.right) / 2, cy = (area.top + area.bottom) / 2;
  const rx = Math.min(area.width * .38, 390);
  // Full three-card rows can fill a sector. Try the outer lip and then
  // the gaps beside the dial before dropping a score on crowded tables.
  const radii = centerKeepOut ? [.42, .47, .32, .22, .14, .10] : [.42];
  for (const badge of badges) {
    const angle = Number(badge.dataset.seat) * 2 * Math.PI / badges.length;
    let placed = false;
    search: for (const radius of radii) {
      for (const shift of [0, .14, -.14, .28, -.28, .42, -.42]) {
        const x = cx - Math.sin(angle + shift) * rx, y = cy + Math.cos(angle + shift) * area.height * radius;
        const box = tableRect(x - 40, y - 19, x + 40, y + 14);
        if (box.left < area.left || box.top < area.top || box.right > area.right || box.bottom > area.bottom ||
            obstacles.some(o => box.left < o.right + 4 && box.right > o.left - 4 &&
              box.top < o.bottom + 4 && box.bottom > o.top - 4)) continue;
        px(badge, '--felt-x', x - frame.left);
        px(badge, '--felt-y', y - frame.top);
        obstacles.push(box);
        placed = true;
        break search;
      }
    }
    data(badge, 'positioned', placed);
  }
}
