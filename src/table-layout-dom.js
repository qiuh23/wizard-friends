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

function layoutInputs(table, state, me, spectating, reducedMotion, feltBounds) {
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
  const handCollapsed = body.classList.contains('hand-collapsed');
  const foresightActive = !!state.foresightActive;
  const profile = tableLayoutProfile(rect.width, rect.height);
  const host = table.querySelector('.scene-host');
  const canvas = host?.querySelector('canvas');
  const canvasRect = measure(canvas);
  const frame = canvasRect ?? rect;
  const mode = body.dataset.tableLayout;
  const physical = feltBounds?.(frame.width, frame.height, tableLayoutMode(rect.width, rect.height) === 'strip');
  const felt = physical && tableRect(frame.left + physical.left + 8, frame.top + physical.top + 8,
    frame.left + physical.right - 8, frame.top + physical.bottom - 8);

  const round = read('.roundbar'), toolbar = read('.game-toolbar'), roomControls = read('.game-room-controls');
  const trump = table.querySelector('.trump-display'), trumpBox = measure(trump);
  let trumpRect = trumpBox;
  if (round && trumpBox) {
    const left = round.right + 6;
    const inline = (!toolbar || left + trumpBox.width + 8 <= toolbar.left) && profile.landscape >= .5;
    const stackedTop = roomControls && round.bottom + 4 < roomControls.bottom &&
      round.left < roomControls.right && round.left + trumpBox.width > roomControls.left ? roomControls.bottom + 4 : round.bottom + 4;
    const x = inline ? left : round.left;
    const y = inline ? Math.max(rect.top + 4, round.top + (round.height - trumpBox.height) / 2) : stackedTop;
    trumpRect = tableRect(x, y, x + trumpBox.width, y + trumpBox.height);
  }
  const headerBottom = Math.max(rect.top, ...[round, toolbar, roomControls, trumpRect].filter(Boolean).map(box => box.bottom));
  const actionPanel = read('.action-panel'), settlement = $('.settlement-panel');
  const settlementRect = measure(settlement);
  const confirmNode = $('.play-confirm'), confirmBox = measure(confirmNode), result = read('.table-result');
  const handNode = $('.hand-section');
  const handRect = (handNode?.querySelector('.hand > .muted') ? null : measure(handNode)) ?? read('.concealed-hand');
  let confirm = confirmBox, confirmTranslate = '';
  if (confirmBox && handRect && rect.width >= 851 && profile.landscape > 0 && profile.landscape < 1 && !handExpanded) {
    // Raise the button above the hand before moving it from the side dock
    // into the centre. Its native CSS changes containing block at 541px.
    const towardRing = (1 - profile.landscape) * 2;
    const sideX = rect.right - Math.max(8, safeArea.right) - confirmBox.width;
    const centerX = rect.left + rect.width / 2 + 75 - confirmBox.width / 2;
    const sideY = rect.bottom - safeArea.bottom - 60 - confirmBox.height;
    const x = lerp(sideX, centerX, Math.max(0, towardRing - 1));
    const y = lerp(sideY, handRect.top - 54, Math.min(1, towardRing));
    confirm = tableRect(x, y, x + confirmBox.width, y + confirmBox.height);
  }
  if (confirmBox) {
    const [previousX = 0, previousY = 0] = (confirmNode.style.getPropertyValue('translate') || '')
      .split(' ').map(value => parseFloat(value) || 0);
    if (confirm !== confirmBox) {
      const dx = Math.round((confirm.left - confirmBox.left + previousX) * 100) / 100;
      const dy = Math.round((confirm.top - confirmBox.top + previousY) * 100) / 100;
      confirmTranslate = `${dx}px ${dy}px`;
    } else if (previousX || previousY) {
      confirm = tableRect(confirmBox.left - previousX, confirmBox.top - previousY,
        confirmBox.right - previousX, confirmBox.bottom - previousY);
    }
  }
  const actionBoxes = [actionPanel, confirm, result].filter(Boolean);
  const actionRect = actionBoxes.length ? tableRect(
    Math.min(...actionBoxes.map(box => box.left)), Math.min(...actionBoxes.map(box => box.top)),
    Math.max(...actionBoxes.map(box => box.right)), Math.max(...actionBoxes.map(box => box.bottom))) : null;
  const fanHeight = parseFloat(body.style.getPropertyValue('--fan-height')) || 194;
  const handCount = parseFloat(body.style.getPropertyValue('--hand-count')) || 1;
  const ownStatusRect = read('.own-status'), ownAvatar = $('.own-status .avatar');
  const ownAvatarRect = measure(ownAvatar);
  const banner = $('.spectator-banner'), activity = $('.spectator-activity');
  const spectatorBannerRect = banner?.textContent.trim() ? measure(banner) : null;
  const spectatorActivityRect = measure(activity);
  const lifecycleBanner = read('.lifecycle-banner');
  const foresightPanel = table.querySelector('.foresight-hands');
  const docks = [ownStatusRect, ...actionBoxes, handExpanded && !handCollapsed ? null : handRect];
  const obstacles = [trumpRect, measure(foresightPanel), lifecycleBanner, read('.hand-tools'), read('.last-trick-anchor')];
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
  const key = JSON.stringify([rect, safeArea, visualViewport, felt, canvasRect, mode, table.dataset.lowHeight,
    headerBottom, actionBoxes, confirmBox, handRect, ownStatusRect, ownAvatarRect, spectatorBannerRect, spectatorActivityRect,
    docks, obstacles, chatRect, overlayDocks, settlementRect, handExpanded, handCollapsed, foresightActive, fanHeight, handCount,
    state.phase, state.round, state.completedTricks, !!state.lifecycle?.paused, spectating, me, reducedMotion,
    window.innerWidth, window.innerHeight, state.players.map(player => [player.id, player.name]),
    [...seats.values()].map(({ height, avatarOffset, details }) => [height, avatarOffset, details]),
    cards.map(({ id, player, winner }) => [id, player, winner])]);
  const nodes = [canvas, played, links, ...[...seats.values()].flatMap(({ node, avatar }) => [node, avatar]),
    ownAvatar, chat, settlement, handNode, trump, confirmNode, ...cards.flatMap(({ node, name, face }) => [node, name, face])];
  return { key, nodes, rect, safeArea, visualViewport, handExpanded, handCollapsed, foresightActive, felt,
    host, canvas, canvasRect, trump, trumpRect, roomControls, headerBottom, actionRect, actionPanel, handNode, handRect,
    ownStatusRect, ownAvatar, ownAvatarRect, spectatorBannerRect, spectatorActivityRect, lifecycleBanner, foresightPanel,
    docks, obstacles, chat, chatRect, overlayDocks, settlement, settlementRect, seats, played, links, cards, mode,
    fanHeight, handCount, confirm, confirmNode, confirmTranslate, result };
}

function sameInputs(a, b) {
  return a?.key === b.key && a.nodes.length === b.nodes.length && a.nodes.every((node, i) => node === b.nodes[i]);
}

function computeSeats(input, zones, ordered, me) {
  const { rect, safeArea, handExpanded, foresightActive } = input;
  const { stageRect, landscape, tallPortrait, lowLandscape } = zones;
  const narrow = rect.width < 600;
  const row = narrow || foresightActive || (rect.width <= 850 && rect.height > rect.width && handExpanded);
  const seatCount = ordered.length - Number(ordered.some(player => player.id === me));
  const hasOwnSeat = seatCount !== ordered.length;
  const compactCount = lerp(Math.max(1, seatCount), ordered.length, landscape);
  const left = Math.max(stageRect.left, rect.left + 10);
  const right = Math.max(left, Math.min(stageRect.right, rect.right - 10));
  const width = right - left;
  const seatWidth = Math.max(0, Math.min(width / Math.max(1, compactCount) - lerp(narrow ? lerp(6, 4, tallPortrait) : 6, 8, landscape),
    lerp(narrow ? lerp(68, 72, tallPortrait) : foresightActive ? 140 : 96, 116, landscape)));
  const top = rect.top + Math.max(narrow ? lerp(110, 132, tallPortrait) : 98, safeArea.top + (narrow ? 94 : 98));
  const bottom = rect.bottom - (narrow ? lerp(250, 290, tallPortrait) : 300);
  const rowY = rect.top + Math.max(lerp(84, 92, lowLandscape), safeArea.top + 76);
  const avatars = new Map();
  if (me && input.ownAvatarRect) {
    const box = input.ownAvatarRect;
    avatars.set(me, { x: box.left + box.width / 2, y: box.top + box.height / 2, node: input.ownAvatar });
  }
  const seatObstacles = zones.stageObstacles.filter(box => box === input.spectatorBannerRect ||
    box === input.spectatorActivityRect || box === input.ownStatusRect || box === input.lifecycleBanner);
  const writes = ordered.flatMap(player => {
    const measured = input.seats.get(player.id);
    if (!measured) return [];
    const { node, avatar, avatarOffset, details } = measured;
    // Keep space for the taller seat presentation as the CSS hooks change.
    const transitionHeight = narrow ? lerp(0, 84, Math.min(1, tallPortrait * 3))
      : lerp(0, 96, Math.min(1, (1 - landscape) * 3));
    const height = Math.max(measured.height, transitionHeight);
    const rowIndex = player.seat + (hasOwnSeat ? -.5 : .5);
    const ringX = left + width * player.position.x / 100;
    const ringY = top + (player.position.y - 12) / 78 * Math.max(0, bottom - top);
    const stripX = left + width * (player.seat + .5) / ordered.length;
    const insetX = left + seatWidth / 2;
    const targetX = lerp(row ? left + width * rowIndex / Math.max(1, seatCount) : ringX, stripX, landscape);
    const x = Math.max(insetX, Math.min(right - seatWidth / 2, targetX));
    const halfHeight = height / 2;
    const minY = stageRect.top + halfHeight + 6;
    const maxY = stageRect.bottom - halfHeight;
    const blocked = seatObstacles.filter(box => box.left < x + seatWidth / 2 && box.right > x - seatWidth / 2);
    const preferredY = foresightActive ? minY + 2 : lerp(row ? top : ringY, rowY, landscape);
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
  feltBounds, force = false, spectating = !!state?.spectator, onLayoutSnapshot, onLayoutInvalidated }) {
  const table = $('.table');
  if (!table || !state) return false;
  const input = layoutInputs(table, state, me, spectating, reducedMotion, feltBounds);
  if (!input || (!force && sameInputs(layouts.get(table), input))) return false;
  const { rect, safeArea, visualViewport, handExpanded, handCollapsed, foresightActive, cards, played, host, canvas, canvasRect } = input;
  const zones = computeTableZones({ ...rect, safeArea, visualViewport, phase: state.phase, spectating, handExpanded,
    handCollapsed, foresightActive, feltBounds: input.felt, headerBottom: input.headerBottom, actionRect: input.actionRect,
    handRect: input.handRect, ownStatusRect: input.ownStatusRect, spectatorBannerRect: input.spectatorBannerRect,
    spectatorActivityRect: input.spectatorActivityRect, docks: input.docks, obstacles: input.obstacles });
  const { headerRect, stageRect, actionRect, handRect, stageObstacles, mode, landscape } = zones;
  const self = Math.max(0, state.players.findIndex(player => player.id === me));
  const ordered = state.players.map((player, index) => ({
    id: player.id, seat: relativeSeat(index, self, state.players.length), position: seatPosition(index, self, state.players.length),
  })).sort((a, b) => a.seat - b.seat);
  const { avatars, seatWidth, writes } = computeSeats(input, zones, ordered, me);
  const seats = new Map(writes.map(({ node, x, y, box }) => [node.dataset.player, { x, y, width: seatWidth, rect: box }]));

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
    const geometry = [rect.left, rect.top, rect.width, rect.height, foresightActive, handExpanded, handCollapsed, me,
      ...ordered.map(p => p.id)].join(':');
    const previous = trickLayout;
    const reusable = previous?.scope === scope && previous.geometry === geometry && tableLayoutFits(previous.layout, area, obstacles);
    const preferredWidth = 112;
    // Keep compact landscape packing through the strip-to-ring transition.
    const adaptive = rect.width < 600 || landscape >= .5;
    layout = reusable ? previous.layout : (mode === 'ring' && !adaptive
      ? tablePlaySlots(area, ordered, preferredWidth, false, obstacles) : null) ??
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
      color: avatar?.node.style.getPropertyValue('--avatar-color') || '#f3ead6', slot });
  }
  // TableLayoutSnapshot uses viewport CSS pixels for both renderers.
  // Its DOM identities and trick ownership let consumers reject stale anchors.
  const snapshot = { table, host, canvas, canvasRect, tableRect: rect, zones, seats, layout, cards: anchors,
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
  px(body, '--action-panel-height', input.actionPanel?.height ?? 0);
  px(body, '--own-status-height', input.ownStatusRect?.height ?? 0);
  px(body, '--room-controls-bottom', input.roomControls?.bottom ?? rect.top);
  px(body, '--zone-header-bottom', headerRect.bottom);
  px(body, '--zone-stage-top', stageRect.top);
  px(body, '--zone-stage-bottom', stageRect.bottom);
  px(body, '--zone-action-top', actionRect.top);
  px(body, '--zone-hand-top', handRect.top);
  px(body, '--ui-overlay-bottom', zones.overlayBottom);
  px(body, '--ui-overlay-max-height', zones.maxOverlayHeight);
  const safeAreaChanged = css(table, 'padding-bottom', 'env(safe-area-inset-bottom)');
  const dockChanged = writeHandDock(input, zones);
  css(input.confirmNode, 'translate', input.confirmTranslate);
  css(table, '--leader-scale', emphasis);
  px(table, '--seat-width', seatWidth);
  if (input.trumpRect) {
    px(input.trump, 'left', input.trumpRect.left - rect.left);
    px(input.trump, 'top', input.trumpRect.top - rect.top);
  }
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
  if (modeChanged || dockChanged || safeAreaChanged) onLayoutInvalidated?.();
  drawHTMLCards?.();
  return true;
}

function writeHandDock(input, zones) {
  const { rect, safeArea, handNode, handRect, handExpanded, handCollapsed, foresightActive, fanHeight, handCount, confirm, result } = input;
  const { landscape, tallPortrait, lowLandscape, maxOverlayHeight, keyboardInset } = zones;
  const portrait = rect.width < 600 && rect.height > rect.width;
  const regular = handNode && handRect && !handExpanded && !handCollapsed && !foresightActive;
  let height = '', bottom = '', gap = '', left = '', width = '';
  if (regular && portrait) {
    height = `${result ? 116 : lerp(84, 116, tallPortrait)}px`;
    bottom = `calc(${lerp(48, 60, tallPortrait)}px + env(safe-area-inset-bottom))`;
    gap = `${confirm ? lerp(50, 60, tallPortrait) : 6}px`;
  } else if (regular && rect.width >= 851 && rect.width > rect.height && landscape > 0) {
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
  const sideRight = actionPanel ? lerp(right, actionPanel.left - 10, zones.landscape) : right;
  const bottom = Math.min(rect.bottom - 8, ...[ownStatusRect, handRect].filter(Boolean).map(box => box.top - 8),
    actionPanel ? lerp(actionPanel.top - 8, rect.bottom - 8, zones.landscape) : rect.bottom - 8);
  const width = Math.max(0, Math.min(1000, sideRight - left));
  px(document.body, '--foresight-dock-top', top);
  px(table, '--foresight-left', left + Math.max(0, (sideRight - left - width) / 2) - rect.left);
  px(table, '--foresight-top', top - rect.top);
  px(table, '--foresight-width', width);
  px(table, '--foresight-height', Math.max(0, bottom - top));
}
