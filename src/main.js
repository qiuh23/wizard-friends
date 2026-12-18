import './styles/tokens.css';
import './styles/base.css';
import './styles/entry-lobby.css';
import './styles/table-stage.css';
import './styles/hand-actions.css';
import './styles/overlays.css';

import { nicknameFromId, randomNicknameId, migrateCNGame, enforceRequest, FOREIGN_INVITATION } from './site-policy.js';
import { showSafetyNotice } from './safety-notice.js';
import { createGame, addPlayer, viewFor, botAction, canBid, normalizeGame, TRICK_REVIEW_MS, leadSuit, winner } from './game.js';
import { createMusic } from './music.js';
import { RoomSocial } from './room-social.js';
import { TrumpReveal, renderTrumpDisplay, trumpPresentation } from './trump-display.js';
import { validateName } from './player-names.js';
import { createPresence } from './presence.js';
import { createRoomTransport } from './room-transport.js';
import { readRoomSession, saveRoomSession, clearRoomSession } from './room-session.js';
import { RoomDirectory } from './room-directory.js';
import { applyPublicAction } from './spectator-events.js';
import { normalizeOptions, RULE_CHOICES } from './rules-options.js';
import { readGraphicsTier, readLowGraphics, saveGraphicsTier, nextGraphicsTier } from './graphics-quality.js';
import { captureHand, HandMotion } from './hand-motion.js';
import { CARD_ENTER_MS, LEADING_CARD_SCALE, COMPACT_LEADING_CARD_SCALE, TableMotion } from './table-motion.js';
import { MEDIA_QUERIES, tableLayoutMode } from './breakpoints.js';
import { frameScheduler } from './frame-scheduler.js';
import { createLayoutScheduler } from './layout-scheduler.js';
import { deriveFeedback } from './ui/feedback-events.ts';
import { positionFeltReadouts, updateTableLayout } from './table-layout-dom.js';
import { tableViewKey } from './ui-regions.js';
import { playBlockedReason, isSwipe, autoSelectedCard, sortCards } from './hand-model.js';
import { readRoomRecoveries, saveRoomRecovery, removeRoomRecovery } from './room-recovery.js';
import { PRACTICE_SAVE_KEY, PRACTICE_KEEP_MS, readPractice, savePractice, restorePracticeClock,
  syncPracticeCollection, pausePracticeCollection, resumePracticeCollection, practiceCollectionLifecycle } from './practice-save.js';
import { tickClock } from './ui/store.ts';
import { deriveTableViewModel } from './ui/view-model.ts';
import { uuidV4 } from './uuid.js';
import { backendId, backendStorage, isDomestic, gameLobbyURL, invitationURL, normalizeJoinCode, parseRoomCode, publicRoomCode, readInvitation, runtimeConfig } from './backend-entry.js';
import { copyShareValue } from './share-link.js';
import { restoreDialogFocus } from './dialog.js';
import { actionableTurn, nextTurnCue } from './turn-cue.js';
import { readNickname, saveNickname } from './nickname-preference.js';
import { ScoreBubbles } from './score-bubbles.js';
import { ScreenDirection } from './screen-direction.js';
import { icon } from './ui-icons.js';
import { FloatingLayers, containsEvent } from './floating-layers.js';
import { renderUI, updateUIDraft } from './ui/root.tsx';
import { GraphicsQualityHint } from './graphics-quality-hint.js';

new ScreenDirection();

const sessionStore = backendStorage(globalThis.sessionStorage);
const localStore = backendStorage(globalThis.localStorage);

let onlinePresence = { count: null, status: 'connecting' };
function updateOnlineCount() {
  const rooms = document.querySelector('#home-room-count');
  if (rooms) rooms.textContent = Array.isArray(onlinePresence.rooms) ? String(onlinePresence.rooms.length) : '—';
  const badge = document.querySelector('#online-count');
  if (!badge) return;
  badge.dataset.status = onlinePresence.status;
  badge.innerHTML = `${icon('people')}<span>${onlinePresence.count === null
    ? (onlinePresence.status === 'connecting' ? '连接中…' : '连接不可用')
    : `约 ${onlinePresence.count} 人在线`}</span>`;
}

let tableScene, scenePending = false, sceneFailed = false;
let graphicsTier = readGraphicsTier();
let tableLayoutSnapshot = null;
function syncSceneOverlays() {
  social.setSuppressed(!!(scoresOpen || menuOpen || lastTrickOpen || rulesOpen || confirmation || modalIsOpen()));
  tableScene?.setHomeOverlayOpen(!state && !!(joinOpen || rulesOpen || settingsOpen || confirmation ||
    document.querySelector('dialog[open], #quick-settings[open], .home-directory[open]')));
  tableScene?.setGameOverlayOpen?.(!!state && !!(scoresOpen || rulesOpen || confirmation || modalIsOpen()));
}
const sceneOverlaySelector = 'dialog, #share-link-dialog, #quick-settings, .home-directory';
const sceneOverlayObserver = new MutationObserver(records => {
  const includesOverlay = node => node.matches?.(sceneOverlaySelector) || node.querySelector?.(sceneOverlaySelector);
  if (records.some(record => record.type === 'attributes' ? record.target.matches(sceneOverlaySelector) :
    [...record.addedNodes, ...record.removedNodes].some(includesOverlay))) syncSceneOverlays();
});
let refreshHandOnLayout = false;
const layoutSchedule = createLayoutScheduler(({force}) => {
  if (updateLayoutMetrics(force)) tableScene?.resize();
  if (tableLayoutSnapshot?.table.isConnected) {
    const deck = document.body.classList.contains('has-webgl') ? tableScene?.deckScreenRect() : null;
    positionFeltReadouts(tableLayoutSnapshot, deck);
  }
  social?.positionNotices?.();
  qualityHint.refresh();
  if (refreshHandOnLayout) {
    refreshHandOnLayout = false;
    handMotion.layout();
  }
  htmlLinks = $('.played-links');
  htmlFrame.request();
});
const tableLayoutObserver = new ResizeObserver(() => layoutSchedule.request());
const motionMedia = matchMedia('(prefers-reduced-motion: reduce)');
let trumpMotionPreference = localStore.getItem('wizard-trump-motion');
function updateTrumpMotion() {
  const enabled = trumpMotionPreference === null ? !motionMedia.matches : trumpMotionPreference === 'true';
  document.body.dataset.trumpMotion = enabled ? 'on' : 'off';
  if (tableScene) tableScene.trumpMotion = enabled;
  if (!enabled || motionMedia.matches) trumpReveal.finish();
  const button = document.querySelector('#trump-motion');
  if (button) {
    button.textContent = `主牌动画：${enabled ? '开' : '关'}`;
    button.setAttribute('aria-pressed', String(enabled));
    button.title = motionMedia.matches
      ? '已跟随系统减少动态效果，直接显示当前主牌' : '切换每轮主牌揭示动画，自动记住选择';
  }
}
motionMedia.addEventListener('change', () => {
  updateTrumpMotion();
  tableMotion.setReducedMotion(motionMedia.matches);
  tableMotion.setEmphasisScale(document.body.dataset.tableLayout === 'strip' ? COMPACT_LEADING_CARD_SCALE : LEADING_CARD_SCALE, {immediate:true});
  layoutSchedule.request({force:true}); htmlFrame.request(); tableScene?.requestDraw();
});
// Leave a paint between mounting the interactive poster and loading WebGL.
function afterHomePaint(start) {
  let idle, timer;
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (globalThis.requestIdleCallback) idle = requestIdleCallback(start, { timeout: 120 });
      else timer = setTimeout(start, 16);
    });
  });
  return () => {
    cancelAnimationFrame(frame);
    if (idle != null) cancelIdleCallback(idle);
    if (timer != null) clearTimeout(timer);
  };
}
let cancelHomeLoad;
async function loadScene() {
  cancelHomeLoad = null;
  scenePending = true;
  try {
    const { TableScene } = await import('./table-scene.js');
    // Always mount into the current screen, even if navigation raced the import.
    if (graphicsTier === 'pure-2d') return;
    tableScene = new TableScene({onInvalidate:() => {
      layoutSchedule.request({force:true}); htmlFrame.request();
    }, onQualitySuggestion: time => qualityHint.suggest(time)});
    updateTrumpMotion();
    syncScene();
  } catch {
    sceneFailed = true;
    syncScene();
    updateUIDraft({sceneFailed});
  } finally {
    scenePending = false;
  }
}
function syncScene(immediate = false) {
  if (!state) tableMotion.sync(null);
  const disabled = graphicsTier === 'pure-2d' || sceneFailed;
  if (disabled || state || immediate) {
    cancelHomeLoad?.();
    cancelHomeLoad = null;
  }
  if (disabled) {
    if (tableScene?.host) tableScene.attach(null, null);
    document.body.classList.remove('has-webgl');
    return;
  }
  const mount = document.querySelector('#scene-host');
  if (!mount) return;
  if (tableScene) {
    syncSceneOverlays();
    tableScene.motion = state ? tableMotion : null;
    tableScene.viewer = me;
    const low = graphicsTier === 'smooth-3d';
    if (tableScene.low !== low) tableScene.setLow(low);
    tableScene.attach(mount, state, {deferResize:true, serverClockOffset});
    layoutSchedule.request();
  } else if (!scenePending) {
    if (state || immediate) void loadScene();
    else cancelHomeLoad ??= afterHomePaint(loadScene);
  }
}

const $ = s => document.querySelector(s);
const app = $('#app');
let transport, game, state, isHost = false, practice = false, room = '', me = '', identities = {};
let spectating = false;
let botTimer, status = '', busy = false, rulesOpen = false, networkReady = false;
let preferredBotDifficulty = 'smart', practiceSeconds = 0;
let lobbyPanelRoom = '', lobbyPanel = 'players', ruleDraft = null;
const pendingRuleSync = [];
let roomEpoch = 0;
let scoresOpen = false, menuOpen = false;
let scoreSource = null, scoreTab = 'ranking';
let settlementBoardPeek = false;
let settingsOpen = false, turnTimer, serverClockOffset = 0;
let persistTimer, pageSuspended = false;
let joinOpen = new URLSearchParams(location.search).has('room');
let joinDraft = null;
let joinNeedsNickname;
let quickPlay = localStore.getItem('wizard-quick-play') === 'true';
let pendingBid = null, pendingTrump = null, lastTrickOpen = false, lastTrickRound = null;
let pendingPlay = null, pendingSettlement = null, noticeTimer;
let confirmation = null, continuationMinimized = false, lobbyNavigationPending = false;
let rulesTrigger = null, pendingTurnArrival = false, turnArrivalAt = null;
const modalIsOpen = () => !!document.querySelector('dialog[open], #share-link-dialog');
const handMotion = new HandMotion(showHoveredCard, {retainNodes:false, bindEvents:false});
const tableMotion = new TableMotion();
const trumpReveal = new TrumpReveal();
const scoreBubbles = new ScoreBubbles();
let feedback = { feed: [] };
const qualityHint = new GraphicsQualityHint({
  canShow: () => graphicsTier === 'standard-3d' && !!tableScene && !sceneFailed && !document.hidden && document.hasFocus()
    && state?.phase === 'play' && !state.lifecycle?.paused && !state.lifecycle?.reconnecting && !state.lifecycle?.continuationVote
    && (practice || networkReady) && !menuOpen && !scoresOpen && !rulesOpen && !confirmation && !settingsOpen && !modalIsOpen()
    && !state.foresightActive && !tableMotion.isAnimating()
    && (spectating || state.players[state.turn]?.id !== me),
  lower: () => applyGraphicsTier('smooth-3d'),
});
globalThis.addEventListener('blur', () => qualityHint.dismiss());
document.addEventListener('visibilitychange', () => { if (document.hidden) qualityHint.dismiss(); });
let hoveredCard = null;
let selectedCard = null, handExpanded = false, handPeekOpen = false, handSort = sessionStore.getItem('wizard-hand-sort') === 'rank' ? 'rank' : 'suit', handScroll = 0, gridScroll = 0, selectionContext = '';
let selectionAuto = false;
let foresightSort = ['suit', 'rank'].includes(sessionStore.getItem('wizard-foresight-sort')) ? sessionStore.getItem('wizard-foresight-sort') : null;
let renderedTableKey = null;
let renderedHandKey = null, renderedLegalKey = null;
let selectionPointer = null;
document.addEventListener('pointerdown', event => {
  selectionPointer = { id:event.pointerId, x:event.clientX, y:event.clientY, dragged:false };
}, {capture:true, passive:true});
document.addEventListener('pointermove', event => {
  if (selectionPointer?.id === event.pointerId && isSwipe(selectionPointer, {x:event.clientX,y:event.clientY})) selectionPointer.dragged = true;
}, {capture:true, passive:true});
document.addEventListener('pointercancel', () => { if (selectionPointer) selectionPointer.dragged = true; }, {capture:true, passive:true});
// Capture before a control's handler can redraw the hand and detach its target.
document.addEventListener('click', event => {
  if ((!selectedCard && !handPeekOpen) || pendingPlay || modalIsOpen() || event.button !== 0 || selectionPointer?.dragged) return;
  if (menuOpen || scoresOpen || lastTrickOpen || settingsOpen || (!domestic && !social.root.hidden && (!social.chat.hidden || !social.rename.hidden))) return;
  if (!(event.target instanceof Element) || event.target.closest('button,a,input,select,textarea,summary,label,dialog,[role="dialog"],[role="button"],[contenteditable="true"],#table-menu-panel,#table-score-panel,#last-trick-panel,#last-trick-toggle,#room-chat,#rename-panel,.settings-content,.settlement-details-body')) return;
  if (!event.target.closest('.table')) return;
  selectedCard = null;
  handPeekOpen = false;
  selectionAuto = false;
  refreshSelection();
}, true);
let seenEventSeq = null, lastTurnCue = '', predictionRound = null, settlementPlayed = false;
let practicePaused = false, practiceRemaining = null, practiceCollection = null;
let practiceSaved = readPractice(localStore);

const tokenKey = 'wizard-player-token';
let token = sessionStore.getItem(tokenKey);
if (!token) { token = uuidV4(); sessionStore.setItem(tokenKey, token); }
const domestic = isDomestic();
document.body.dataset.siteEdition = domestic ? 'cn' : 'global';
let selectedNicknameId = domestic ? localStore.getItem('wizard-cn-nickname-id') : null;
if (domestic && !nicknameFromId(selectedNicknameId)) selectedNicknameId = randomNicknameId();
let nickname = domestic ? nicknameFromId(selectedNicknameId) : readNickname(localStore, sessionStore);
let automaticName = false;
joinNeedsNickname = joinOpen && !domestic && !nickname.trim();
persistName();
const initialCode = readInvitation(location.search);
const roomFromURL = initialCode ? publicRoomCode(initialCode.room, initialCode.backendId) : '';
const watchFromURL = initialCode?.watch === true;
const invitedRoom = initialCode?.backendId === backendId() ? initialCode.room : roomFromURL;
// A foreign invitation must not move a recovering in-progress room to another
// pool. Keep its original authority and credentials; switching stays on home.
const currentSession = readRoomSession(sessionStore);
const savedSession = initialCode && initialCode.backendId !== backendId() && currentSession
  ? currentSession : readRoomSession(sessionStore, invitedRoom);
const storedRoom = savedSession?.room || '';
function notify(message) {
  clearTimeout(noticeTimer);
  status = message;
  updateUIDraft({status});
  // Recoverability is shown by the permanent room controls; this acknowledgement
  // must not sit over a seat for the rest of a round.
  if (message) noticeTimer=setTimeout(()=>{
    if (status === message) { status = ''; updateUIDraft({status}); }
  },3000);
}
function showHoveredCard(id) {
  if (hoveredCard === id) return;
  hoveredCard = id; updateUIDraft({hoveredCard});
}
function pendingContext() {
  return [roomEpoch, me, state.round, state.completedTricks, state.phase, state.turn, networkReady,
    !!state.lifecycle?.paused, !!state.lifecycle?.reconnecting, !!state.lifecycle?.continuationVote].join(':');
}

function persistName() {
  if (domestic) {
    localStore.setItem('wizard-cn-nickname-id', selectedNicknameId);
    for (const storage of [localStore, sessionStore]) {storage.removeItem('wizard-name'); storage.removeItem('wizard-name-automatic');}
  } else saveNickname(localStore, sessionStore, nickname, automaticName);
}
let returnRooms = [];
const actions = {
  changeNickname,
  randomNickname() {
    selectedNicknameId = randomNicknameId(); nickname = nicknameFromId(selectedNicknameId);
    persistName(); updateUIDraft({nickname});
  },
  createRoom: () => launch(true),
  openJoin: () => setJoinOpen(true),
  closeJoin: () => setJoinOpen(false),
  changeRoomCode,
  submitJoin,
  invalidNickname: () => notify('请先填写昵称。'),
  cancelConnect: () => leaveRoom(),
  startPractice: () => startPractice(practiceSeconds),
  changePracticeSeconds(value) {
    if (!RULE_CHOICES.turnSeconds.includes(value)) return;
    practiceSeconds = value;
    updateUIDraft({practiceSeconds});
  },
  resumePractice: () => restoreRoom(readPractice(localStore)),
  returnToRoom(index) {
    const recovery = returnRooms[index];
    if (!recovery) return;
    token = recovery.token; sessionStore.setItem(tokenKey, token); restoreRoom(recovery);
  },
  returnToLobby,
  showSafetyNotice: trigger => showSafetyNotice(room, trigger),
  selectLobbyPanel(panel) {
    lobbyPanel = panel;
    updateUIDraft({lobbyPanel}, {sync:true});
    $(`[data-lobby-panel="${panel}"]`)?.focus({preventScroll:true});
  },
  configureRules,
  startGame,
  changeBotDifficulty(value) {
    preferredBotDifficulty = value; updateUIDraft({preferredBotDifficulty});
  },
  addBot: fill => addBotToLobby(fill),
  removePlayer,
  async invite(trigger) {
    if (await copyShareValue(invitationURL(room, spectating), {trigger, fallback:'#invite'})) notify('已复制邀请链接');
  },
  async copyRoomCode(trigger) {
    if (await copyShareValue(publicRoomCode(room), {name:'房间码', trigger, fallback:'#room-code-chip'})) notify('已复制房间码');
  },
  leave: requestLeave,
  dissolve: requestDissolve,
  resolveDisconnected: () => roomControl('resolveDisconnected', {requestId:uuidV4()}),
  togglePause: () => roomControl(state.lifecycle?.paused ? 'resume' : 'pause'),
  closeConfirmation: () => closeRoomConfirmation(),
  confirmRoomAction: () => closeRoomConfirmation(true),
  openRules: trigger => setRulesOpen(true, trigger),
  closeRules: () => setRulesOpen(false),
  minimizeContinuation: () => setContinuationMinimized(true),
  resumeContinuation: () => setContinuationMinimized(false),
  voteContinuation: accept => roomControl('continuationVote', {accept}),
  toggleGraphics,
  toggleHomeStageMode,
  toggleTrumpMotion,
  toggleQuickPlay,
  toggleTurnSound(event) {
    if (!event.isTrusted) return;
    music.setSfxEnabled(!turnSound, event);
    turnSound = music.isSfxEnabled();
    if (turnSound) void music.playSfx('bid-confirm');
    updateUIDraft({turnSound});
  },
  changeSettings,
  toggleTableMenu,
  closeTableMenu: () => closeTableMenu(true),
  focusScorePlayer(id) {
    scoreSource = scoreSource === id ? null : id;
    updateUIDraft({scoreSource});
  },
  selectScoreTab(tab) {
    scoreTab = tab;
    updateUIDraft({scoreTab});
  },
  toggleScores,
  closeScores: () => closeScores(true),
  showPlayerDetails,
  toggleLastTrick,
  closeLastTrick: () => closeLastTrick(true),
  submitBid,
  submitTrump,
  selectHandCard,
  submitPlay,
  inspectHandCard(id) { if (handMotion.canHover) handMotion.inspect(id); },
  scrollHand,
  toggleHandExpanded() { handPeekOpen = false; handExpanded = !handExpanded; refreshHand(); },
  handTransitionEnd: () => layoutSchedule.request(),
  setHandPeekOpen(open) { handPeekOpen = open; refreshSelection(); },
  toggleHandSort,
  toggleForesightSort,
  toggleSettlementPeek,
  submitSettlement,
};
function uiModel() {
  return {
    state, me, domestic, practice, spectating, isHost, networkReady, room,
    publicCode: room && !practice ? publicRoomCode(room) : '', invitation: !room || practice ? '' : invitationURL(room, spectating),
    lobbyURL: gameLobbyURL(), nickname, busy, joinOpen, joinNeedsNickname, joinDraft,
    roomInput: roomFromURL || storedRoom,
    returnRooms: returnRooms.map(({room, role}) => ({room, role})), practiceSaved: !!practiceSaved,
    lobbyPanel, preferredBotDifficulty, practiceSeconds, status, selectedCard, hoveredCard, selectionAuto,
    handExpanded, handPeekOpen, handSort, foresightSort, pendingPlay: !!pendingPlay,
    pendingBid: pendingBid?.value ?? null, pendingTrump: pendingTrump?.suit ?? null, quickPlay, lastTrickOpen,
    pendingSettlement: !!pendingSettlement, settlementBoardPeek, scoresOpen, menuOpen, scoreSource, scoreTab, settingsOpen, rulesOpen,
    confirmation, continuationMinimized, disconnected: navigator.onLine === false, serverClockOffset,
    feedback: practice || networkReady ? feedback : undefined,
    graphicsTier, sceneFailed, turnSound, actions, roomEpoch, ruleDraft, cardTiming: id => tableMotion.timing(id),
  };
}
function render() {
  syncPresence();
  const joinedFromDialog = state && joinOpen && !!$('#room-input');
  const voteEnded = !state?.lifecycle?.continuationVote && !!document.activeElement?.closest('.continuation-panel, #continue-resume');
  // Entry dialogs must not reappear when a completed room later returns home.
  if (state) joinOpen = joinNeedsNickname = false;
  if (state?.phase !== 'finished') settlementBoardPeek = false;
  qualityHint.refresh();
  if (state?.phase === 'finished' || lastTrickRound !== state?.round || (state?.completedTricks ?? 0) < 1) lastTrickOpen = false;
  lastTrickRound = state?.round;
  const tableKey = tableViewKey(state, [roomEpoch,me,isHost,practice,spectating,networkReady,!!pendingSettlement]);
  if (tableKey && tableKey === renderedTableKey && $('.table')) {
    renderUI(uiModel());
    syncSceneOverlays();
    syncSocial(); updateCountdown(); scoreBubbles.mount(app); htmlFrame.request(); showTurnArrival();
    return;
  }
  renderedTableKey = tableKey; hoveredCard = null;
  const container = $('.table')?.getBoundingClientRect();
  document.body.dataset.tableLayout = tableLayoutMode(container?.width || document.documentElement.clientWidth, container?.height || window.innerHeight);
  const oldHand = $('.hand');
  const p = state?.players.find(p => p.id === me);
  const handKey = localHandKey(p);
  const activeTrick = state?.trick || [];
  const activeCards = new Set(activeTrick.map(play=>play.card.id));
  for (const id of handPlayOrigins.keys()) if (!activeCards.has(id)) handPlayOrigins.delete(id);
  const pendingOrigins = activeTrick.filter(play => state.players[play.player]?.id === me &&
    !handPlayOrigins.has(play.card.id) && handMotion.nodes?.some(node => node.dataset.card === play.card.id));
  const handChanged = handKey !== renderedHandKey;
  const previousHand = handChanged || pendingOrigins.length ? captureHand(oldHand) : null;
  for (const { card } of pendingOrigins) {
    const previous = previousHand?.cards.get(card.id)?.rect;
    if (previous) {
      handPlayOrigins.set(card.id,{x:(previous.left+previous.width/2)/innerWidth,y:(previous.top+previous.height/2)/innerHeight});
    }
  }
  if (!state) {
    if (!domestic && automaticName) { nickname = ''; automaticName = false; persistName(); }
    if (joinOpen && !domestic && !nickname.trim()) joinNeedsNickname = true;
    const invitedRoom = parseRoomCode(roomFromURL)?.backendId === backendId() ? parseRoomCode(roomFromURL).room : roomFromURL;
    const returnSession = readRoomSession(sessionStore,invitedRoom);
    const recoveryHandles = readRoomRecoveries(localStore,invitedRoom);
    returnRooms = returnSession && returnSession.role !== 'practice'
      ? [{...returnSession,token}, ...recoveryHandles.filter(r => r.room !== returnSession.room || r.token !== token)]
      : recoveryHandles;
    renderUI(uiModel());
    syncPresentation();
    if (oldHand || handMotion.hand) handMotion.attach(null, previousHand, null);
    renderedHandKey = renderedLegalKey = null;
    if (voteEnded) restoreDialogFocus('#create', '[data-lobby-navigation]');
    return;
  }
  returnRooms = [];
  const settlementContext = `${room}:${state.round}:${state.completedTricks}:${state.phase}`;
  if (pendingSettlement && (pendingSettlement.context !== settlementContext || !networkReady && !practice || state.lifecycle?.resultsConfirmed?.includes(me))) pendingSettlement = null;
  const context = pendingContext();
  if (context !== selectionContext) {
    handPeekOpen = false;
    selectedCard = autoSelectedCard(state, me, { connected: practice || networkReady, spectating });
    selectionAuto = selectedCard !== null;
    pendingPlay = null;
    selectionContext = context;
  }
  if (pendingBid && (pendingBid.context !== context || !state.canBid)) pendingBid = null;
  if (pendingTrump && pendingTrump.context !== context) pendingTrump = null;
  if (pendingPlay && (!p?.hand?.some(c=>c.id===pendingPlay.id) || pendingPlay.context!==pendingContext())) pendingPlay=null;
  if (!p?.hand?.some(c => c.id === selectedCard)) {
    selectedCard = null;
    selectionAuto = false;
  }
  if (state.phase === 'lobby' && lobbyPanelRoom !== `${backendId()}:${room}:${me}`) {
    lobbyPanelRoom = `${backendId()}:${room}:${me}`;
    lobbyPanel = 'players';
  }
  renderUI(uiModel());
  syncPresentation();
  const hand = $('.hand');
  if (hand && hand !== oldHand) restoreHandScroll(hand);
  const legalKey = JSON.stringify(state.legal);
  if (handChanged || hand !== oldHand || pendingOrigins.length) handMotion.attach(hand, previousHand, selectedCard);
  else if (handMotion.selected !== selectedCard || renderedLegalKey !== legalKey) {
    handMotion.selected = selectedCard;
    if (handMotion.fan) handMotion.layout();
  }
  renderedHandKey = handKey;
  renderedLegalKey = legalKey;
  if (joinedFromDialog || voteEnded) restoreDialogFocus('#room-code-chip', '#table-menu', '[data-lobby-navigation]');
  showTurnArrival();
  if (state.foresightActive) layoutSchedule.flush();
}

function localHandKey(player) {
  return JSON.stringify([roomEpoch, me, handExpanded, handSort, !!state?.foresightActive,
    sortCards(player?.hand || [], handSort).map(card => card.id)]);
}
function sameRuleOptions(a, b) {
  return Object.keys(RULE_CHOICES).every(key => a[key] === b[key]);
}
function clearRuleDraft() {
  pendingRuleSync.length = 0;
  ruleDraft = null;
}
function syncRuleDraft() {
  if (state?.phase !== 'lobby' || !isHost) {
    clearRuleDraft();
    return;
  }
  // The authority publishes each configure result in order. Match the oldest
  // pending edit so earlier snapshots cannot acknowledge a later toggle back.
  if (pendingRuleSync.length && sameRuleOptions(pendingRuleSync[0], state.options)) {
    pendingRuleSync.shift();
    if (!pendingRuleSync.length) { ruleDraft = null; notify('玩法已同步'); }
  }
}
function configureRules(key, value) {
  if (!isHost || spectating || state?.phase !== 'lobby') return;
  const previous = ruleDraft;
  const options = normalizeOptions({...(previous ?? state.options), [key]:value});
  if (sameRuleOptions(options, previous ?? state.options)) return;
  pendingRuleSync.push(options);
  ruleDraft = options;
  updateUIDraft({ruleDraft});
  if (!send({type:'configure', options})) {
    pendingRuleSync.pop();
    ruleDraft = previous;
    updateUIDraft({ruleDraft});
  }
}
function startGame() {
  if (isHost && !spectating && state?.phase === 'lobby') send({type:'start', options:ruleDraft ?? state.options});
}
function removePlayer(id, trigger) {
  const target = state?.players.find(p => p.id === id);
  if (!isHost || spectating || state?.phase !== 'lobby' || !target || id === me) return;
  const remove = () => {
    if (!isHost || spectating || state?.phase !== 'lobby' || !state.players.some(p => p.id === id)) return;
    if (practice) {
      game.players = game.players.filter(p => p.id !== id);
      broadcast();
    } else if (!roomControl('remove', {id})) return;
    if (target.bot) notify(`已移除陪练 ${target.name}`);
  };
  if (target.bot) remove();
  else openRoomConfirmation('remove-player', '移除玩家', `将「${target.name}」移出当前房间。`, trigger, remove);
}
function submitBid(value) {
  if (pendingBid || state?.phase !== 'bid' || !state.bids.includes(value) || !deriveTableViewModel(uiModel()).interactionState.canAct) return;
  const requestId = uuidV4();
  pendingBid = { value, context: pendingContext(), requestId };
  updateUIDraft({pendingBid:value});
  if (!send({type:'bid', value}, requestId)) {
    pendingBid = null; updateUIDraft({pendingBid:null});
  }
}
function submitTrump(suit) {
  if (pendingTrump || state?.phase !== 'trump' || !deriveTableViewModel(uiModel()).interactionState.canAct) return;
  const requestId = uuidV4();
  pendingTrump = { suit, context: pendingContext(), requestId };
  updateUIDraft({pendingTrump:suit});
  if (!send({type:'trump', suit}, requestId)) {
    pendingTrump = null; updateUIDraft({pendingTrump:null});
  }
}
function addBotToLobby(fill) {
  if (!isHost || spectating || state?.phase !== 'lobby' || state.players.length >= 6 ||
      (!practice && !networkReady) || state.lifecycle?.paused || state.lifecycle?.reconnecting || state.lifecycle?.continuationVote) return;
  const difficulty = preferredBotDifficulty;
  if (practice) {
    try {
      const count = fill ? Math.max(0, 3 - game.players.length) : 1;
      for (let i = 0; i < count; i++) {
        addPlayer(game, uuidV4(), '', true, true);
        game.players.at(-1).botDifficulty = difficulty;
      }
    } catch (error) { notify(error.message); return; }
  } else if (!roomControl('addbot', {difficulty, fill})) return;
  const switchPanel = fill && lobbyPanel === 'rules' && matchMedia(MEDIA_QUERIES.tablet).matches;
  if (switchPanel) lobbyPanel = 'players';
  if (practice) broadcast();
  else if (switchPanel) render();
  if (switchPanel) $('#room-players-tab')?.focus({preventScroll:true});
}
function toggleSettlementPeek() {
  settlementBoardPeek = !settlementBoardPeek;
  tableMotion.setFinalTrickPeek(settlementBoardPeek);
  updateUIDraft({settlementBoardPeek});
  layoutSchedule.request();
  htmlFrame.request();
  tableScene?.requestDraw();
}
function toggleGraphics() {
  if (sceneFailed) return;
  applyGraphicsTier(nextGraphicsTier(graphicsTier));
}
function toggleHomeStageMode() {
  if (sceneFailed || state) return;
  const saved = readLowGraphics() ? 'smooth-3d' : 'standard-3d';
  applyGraphicsTier(graphicsTier === 'pure-2d' ? saved : 'pure-2d');
}
function applyGraphicsTier(tier) {
  qualityHint.once.consumed = true;
  qualityHint.dismiss();
  graphicsTier = tier;
  saveGraphicsTier(tier);
  updateUIDraft({graphicsTier});
  syncScene(true);
  if (state) {
    layoutSchedule.request({force:true});
    htmlFrame.request();
  }
}
function toggleTrumpMotion() {
  trumpMotionPreference = String(document.body.dataset.trumpMotion !== 'on');
  localStore.setItem('wizard-trump-motion', trumpMotionPreference);
  updateTrumpMotion();
}
function toggleQuickPlay() {
  quickPlay = !quickPlay;
  document.body.dataset.quickPlay = String(quickPlay);
  localStore.setItem('wizard-quick-play', String(quickPlay));
  updateUIDraft({quickPlay});
}
const observedLayoutNodes = new Set();
let presentedTable;
function syncPresentation() {
  const pregame = state && ['lobby', 'rules'].includes(state.phase);
  const screen = !state ? 'home' : pregame ? 'lobby' : 'game';
  const phase = state?.phase || '';
  const table = $('.table');
  const structureChanged = document.body.dataset.screen !== screen ||
    document.body.dataset.phase !== phase || presentedTable !== table;
  presentedTable = table;
  document.body.dataset.gameTheme = 'wizard';
  document.body.dataset.phase = phase;
  document.body.dataset.foresight = String(!!state?.foresightActive && !spectating);
  document.body.dataset.screen = screen;
  document.body.dataset.connection = !state ? 'home' : practice || networkReady ? 'connected' : 'reconnecting';
  document.body.dataset.spectator = String(spectating);
  document.body.dataset.quickPlay = String(quickPlay);
  if (!state) { updateOnlineCount(); directory.mount($('.home-room-list')); }
  updateTrumpMotion();
  // Retained controllers own the contents of the empty hosts.
  music.mount($('[data-music-host]'));
  syncSceneOverlays();
  syncSocial();
  updateCountdown();
  if (state) {
    const ownPlayer = state.players.find(p => p.id === me);
    if (ownPlayer && (nickname !== ownPlayer.name || automaticName !== !!ownPlayer.automaticName ||
      domestic && selectedNicknameId !== ownPlayer.nicknameId)) {
      if (domestic) selectedNicknameId = ownPlayer.nicknameId;
      nickname = ownPlayer.name; automaticName = !!ownPlayer.automaticName; persistName();
    }
    if (table) syncTrumpDisplay(table);
  }
  document.body.dataset.paused = String(!!state?.lifecycle?.paused);
  const handCount = state?.players.find(player => player.id === me)?.count ?? 0;
  document.body.style.setProperty('--hand-count', String(Math.max(1, handCount)));
  document.body.style.setProperty('--fan-height', `${handCount <= 5 ? 216 : handCount <= 15 ? 204 : 194}px`);
  document.body.classList.toggle('hand-expanded', handExpanded && !!$('.hand-section'));
  document.body.dataset.handEmpty = String(!handCount);
  social.positionNotices?.();
  if (structureChanged) layoutSchedule.request({force:true});
  else layoutSchedule.request();
  const observed = '.table,.own-badge,.action-panel,.hand-section,.concealed-hand,.game-toolbar,.north-badge,.turn-status-dock,.lifecycle-banner,#notice,.play-confirm,.play-guidance,.table-result,.opponents .player,.spectator-banner,.spectator-activity' + (state?.foresightActive ? ',.foresight-heading' : '');
  const layoutNodes = new Set(document.querySelectorAll(observed));
  for (const node of observedLayoutNodes) {
    if (!layoutNodes.has(node)) { tableLayoutObserver.unobserve(node); observedLayoutNodes.delete(node); }
  }
  for (const node of layoutNodes) {
    if (!observedLayoutNodes.has(node)) { tableLayoutObserver.observe(node); observedLayoutNodes.add(node); }
  }
  syncScene();
  if (trumpReveal.effect && !trumpReveal.root) layoutSchedule.flush();
  let deckRect = null;
  if (trumpReveal.effect?.type === 'reveal' && !trumpReveal.root) {
    const deck = $('.prop-deck');
    deckRect = document.body.classList.contains('has-webgl') ? tableScene?.deckScreenRect()
      : deck?.offsetWidth && getComputedStyle(deck).visibility !== 'hidden' ? deck.getBoundingClientRect() : null;
  }
  trumpReveal.mount($('.table'), deckRect);
  cacheHTMLCards();
  scoreBubbles.mount(app);
}
const trumpDisplayKeys = new WeakMap();
function syncTrumpDisplay(table) {
  const display = trumpPresentation(state);
  const key = JSON.stringify([display.status, display.suit, display.card?.kind, display.card?.suit, display.card?.rank,
    leadSuit(state.trick, state.options?.deckMode)]);
  if (trumpDisplayKeys.get(table) === key) return;
  renderTrumpDisplay(table, state);
  trumpDisplayKeys.set(table, key);
}
function changeNickname(value) {
  nickname = value; automaticName = false; persistName();
  updateUIDraft({nickname});
}
function changeRoomCode(value) {
  joinDraft = normalizeJoinCode(value);
  updateUIDraft({joinDraft});
}
function submitJoin(code, name) {
  if (busy) return;
  changeRoomCode(code);
  if (name !== undefined) changeNickname(name);
  if (!saveName(false)) {
    if (domestic) { setJoinOpen(false); $('#nickname')?.focus(); return; }
    joinNeedsNickname = true;
    updateUIDraft({joinNeedsNickname, nickname}, {sync:true});
    $('#join-nickname')?.focus();
    return;
  }
  launch(false, null, {nameSaved:true});
}
function setJoinOpen(open, restoreFocus = true) {
  if (open && (state || busy)) return;
  if (open) {
    floatingLayers.closeOthers(null);
    rulesOpen = false;
  }
  joinOpen = open;
  joinNeedsNickname = open && !domestic && !nickname.trim();
  updateUIDraft({joinOpen, joinNeedsNickname, rulesOpen, settingsOpen}, {sync:open || restoreFocus});
  syncSceneOverlays();
  if (!open && restoreFocus) restoreDialogFocus(busy ? '#cancel-connect' : '#join-menu', '[data-lobby-navigation]');
}
function setRulesOpen(open, trigger) {
  if (open && !state && joinOpen) setJoinOpen(false, false);
  if (open) rulesTrigger = trigger;
  rulesOpen = open; updateUIDraft({rulesOpen}, {sync:!open});
  syncSceneOverlays();
  if (!open) {
    restoreDialogFocus(rulesTrigger, '#rules', '#table-menu', '#quick-settings > summary', '[data-lobby-navigation]');
    rulesTrigger = null;
  }
}
function syncSocial() {
  const chatHost = $('[data-chat-host]'), renameHost = $('[data-rename-host]');
  social.update(state, me, chatHost, {
    connected:practice || (networkReady && seenEventSeq != null), room, spectating, chatHost,
    canAct: state && deriveTableViewModel(uiModel()).interactionState.canAct,
  });
  if (!domestic && state) {
    if (chatHost && social.chatButton && social.chatButton.parentElement !== chatHost) chatHost.append(social.chatButton);
    if (spectating) { social.renameButton?.remove(); $('#rename-panel').hidden = true; }
    else if (renameHost && social.renameButton && social.renameButton.parentElement !== renameHost) renameHost.append(social.renameButton);
  }
  updateSpectatorActivity();
}
// The node list changes only when a game view changes, never on an idle frame.
let htmlCards = [], htmlLinks = null;
const handPlayOrigins = new Map();
const htmlFrame = frameScheduler.add(frameTime => {
  if (document.hidden) return null;
  if (trumpReveal.effect || trumpReveal.pulseAt !== null) trumpReveal.draw();
  const sample = tableMotion.snapshot(frameTime);
  drawHTMLCards(sample);
  const revealDelay = trumpReveal.nextUpdateDelay();
  const delay = Math.min(sample.nextDelay ?? Infinity, revealDelay ?? Infinity, scoreBubbles.draw() ?? Infinity);
  return Number.isFinite(delay) ? delay : null;
});
function cacheHTMLCards() {
  htmlLinks = $('.played-links');
  htmlCards = [...document.querySelectorAll('.played[data-card-id]')].map(node => ({
    node, card:node.querySelector('.card'), shadow:node.querySelector('.card-contact-shadow'), label:node.querySelector(':scope > small'), id:node.dataset.cardId,
    anchor: tableLayoutSnapshot?.cards.get(node.dataset.cardId),
  }));
  htmlFrame.request();
}
function drawHTMLCards(sample = tableMotion.snapshot()) {
  if (!state?.trick.length || document.hidden) return;
  const labelOpacity = String(sample.labelOpacity);
  if (htmlLinks && htmlLinks.style.opacity !== labelOpacity) htmlLinks.style.opacity = labelOpacity;
  const webgl = document.body.classList.contains('has-webgl');
  for (const {node,card,shadow,label,id,anchor} of htmlCards) {
    if (node.style.getPropertyValue('--played-label-opacity') !== labelOpacity) node.style.setProperty('--played-label-opacity', labelOpacity);
    if (label) {
      if (label.style.opacity !== labelOpacity) label.style.opacity = labelOpacity;
      const visibility = sample.labelOpacity === 0 ? 'hidden' : '';
      if (label.style.visibility !== visibility) label.style.visibility = visibility;
    }
    if (!card || webgl && !shadow) continue;
    const pose = sample.poses.get(id);
    if (!pose) continue;
    const current = anchor?.node === node ? anchor : null;
    const offset = name => parseFloat(node.style.getPropertyValue(name)) || 0;
    const [fromX, fromY, winnerDx, winnerDy] = current?.offsets ??
      ['--from-x', '--from-y', '--winner-dx', '--winner-dy'].map(offset);
    const x = fromX * (1 - pose.enter) + winnerDx * pose.collect;
    const y = fromY * (1 - pose.enter) + winnerDy * pose.collect - pose.lift;
    const opacity = String(pose.enter * pose.opacity);
    if(shadow) {
      const transform = `translate(${x}px, ${y}px) scale(${pose.scale})`;
      if (shadow.style.transform !== transform) shadow.style.transform = transform;
      if (shadow.style.opacity !== opacity) shadow.style.opacity = opacity;
    }
    if (webgl) continue;
    const angle = current?.angle ?? offset('--table-angle');
    const transform = `translate(${x}px, ${y}px) perspective(900px) rotateX(32deg) rotateZ(${angle}deg) scale(${pose.scale})`;
    if (card.style.transform !== transform) card.style.transform = transform;
    if (card.style.opacity !== opacity) card.style.opacity = opacity;
  }
}
function updateLayoutMetrics(force = false) {
  if (!state || ['lobby', 'rules'].includes(state.phase)) {
    tableLayoutSnapshot = null;
    tableScene?.setLayoutSnapshot(null);
    return false;
  }
  return updateTableLayout({
    state, me, spectating, tableMotion, playOrigins: handPlayOrigins, reducedMotion: motionMedia.matches, force,
    feltBounds: (width, height, compact) => tableScene?.host ? tableScene.feltScreenBounds(width, height, compact) : null,
    centerKeepOut: canvas => tableScene?.astrolabeScreenRect(canvas),
    onLayoutSnapshot(snapshot) {
      tableLayoutSnapshot = snapshot;
      for (const card of htmlCards) card.anchor = snapshot.cards.get(card.id);
      if (tableScene?.host) tableScene.setLayoutSnapshot(snapshot);
    },
    onLayoutInvalidated: () => layoutSchedule.request(),
  });
}
function changeSettings(open) {
  if (settingsOpen === open) return;
  settingsOpen = open;
  if (open) floatingLayers.closeOthers('settings');
  updateUIDraft({settingsOpen});
  syncSceneOverlays();
}
let countdownTimer;
let lastClockState, lastClockTime;
function crossedSecond(deadline, now) {
  return Number.isFinite(deadline) && deadline > lastClockTime &&
    Math.ceil((deadline - now) / 1000) !== Math.ceil((deadline - lastClockTime) / 1000);
}
function updateCountdown() {
  const now = Date.now() + serverClockOffset;
  const life = state?.lifecycle;
  const future = deadline => Number.isFinite(deadline) && deadline > now;
  const active = !pageSuspended && state && (
    future(life?.continuationVote?.deadline) ||
    (life?.hostOffline && !life.closeAfterRound && !life.continuationVote && future(life.retentionDeadline)) ||
    (!life?.paused && !life?.continuationVote && (practice || networkReady) && (
      life?.reconnecting ? future(life.reconnectUntil) :
      future(state.turnDeadline) || future(life?.nextTrickAt) ||
      (state.phase === 'roundEnd' && (future(life?.collectionAt) || future(life?.resultsDeadline)))
    ))
  );
  // Compare seconds relative to each deadline, including fractional server offsets.
  if (!state || pageSuspended) lastClockState = null;
  else if (lastClockState !== state || now < lastClockTime || crossedSecond(state.turnDeadline, now) ||
      crossedSecond(life?.nextTrickAt, now) || crossedSecond(life?.collectionAt, now) ||
      crossedSecond(life?.resultsDeadline, now) || crossedSecond(life?.retentionDeadline, now) ||
      crossedSecond(life?.reconnectUntil, now) || crossedSecond(life?.continuationVote?.deadline, now)) {
    lastClockState = state;
    lastClockTime = now;
    tickClock(now);
  }
  if (active && countdownTimer == null) countdownTimer = setInterval(updateCountdown, 250);
  if (!active && countdownTimer != null) { clearInterval(countdownTimer); countdownTimer = null; }
}
function toggleTableMenu() {
  floatingLayers.closeOthers('menu');
  menuOpen = !menuOpen;
  updateFloatingHUD();
}
function toggleScores() {
  floatingLayers.closeOthers('scores');
  scoresOpen = !scoresOpen; scoreSource = null;
  updateFloatingHUD();
}
function showPlayerDetails(id) {
  floatingLayers.closeOthers('scores');
  scoresOpen = !(scoresOpen && scoreSource === id);
  scoreSource = id;
  updateFloatingHUD(scoresOpen);
  if (scoresOpen) {
    $('.close-scores')?.focus({preventScroll:true});
  }
}
function toggleLastTrick() {
  floatingLayers.closeOthers('last-trick');
  lastTrickOpen = !lastTrickOpen;
  updateFloatingHUD(lastTrickOpen);
  if (lastTrickOpen) $('#close-last-trick')?.focus({preventScroll:true});
}
function updateFloatingHUD(sync = false) {
  updateUIDraft({menuOpen, scoresOpen, scoreSource, lastTrickOpen}, {sync});
  if (typeof syncSceneOverlays === 'function') syncSceneOverlays();
}
function closeLastTrick(restoreFocus) {
  lastTrickOpen = false;
  updateFloatingHUD();
  if (restoreFocus) $('#last-trick-toggle')?.focus({preventScroll:true});
}
function closeTableMenu(restoreFocus = false) {
  menuOpen = false; updateFloatingHUD();
  if (restoreFocus) $('#table-menu')?.focus({preventScroll:true});
}
function closeScores(restoreFocus = false) {
  scoresOpen = false; updateFloatingHUD();
  if (restoreFocus) {
    const source = scoreSource && [...document.querySelectorAll('[data-player-details]')].find(avatar => avatar.dataset.playerDetails === scoreSource);
    (source || $('#table-scores'))?.focus({preventScroll:true});
  }
}
function saveName(focusHome = true) {
  if (domestic) { nickname = nicknameFromId(selectedNicknameId); persistName(); return !!nickname; }
  try {
    if (!nickname.trim()) throw new Error('请先填写昵称。');
    nickname = validateName(nickname); automaticName = false; persistName(); return true;
  } catch (error) { notify(error.message); if (focusHome) $('#nickname')?.focus(); return false; }
}

function updateSpectatorActivity() {
  const active = spectating && state && !['lobby', 'rules'].includes(state.phase);
  spectatorActivity.hidden = !active;
  if (!active) { spectatorActivity.open = false; spectatorActivity.querySelector('ol').replaceChildren(); return; }
  const list = spectatorActivity.querySelector('ol');
  if (spectatorActivity.dataset.room !== room) { list.replaceChildren(); spectatorActivity.dataset.room = room; }
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 45;
  const events = state.publicEvents?.length ? state.publicEvents : state.log.map((text, index) => ({ seq: `log-${state.round}-${index}`, text }));
  const retained = new Set(events.map(event => String(event.seq)));
  for (const row of [...list.children]) if (!retained.has(row.dataset.seq)) row.remove();
  const existing = new Map([...list.children].map(row => [row.dataset.seq, row]));
  for (const event of events) {
    let row = existing.get(String(event.seq));
    if (!row) { row = document.createElement('li'); row.dataset.seq = String(event.seq); list.append(row); }
    if (row.textContent !== event.text) row.textContent = event.text;
  }
  if (atBottom) list.scrollTop = list.scrollHeight;
}
function persistRoom() {
  if (!state || !room || !me) return;
  const saved = practice ? { role: 'practice', room, me, game, identities, collection:practiceCollection, paused:practicePaused, remainingMs:practicePaused ? practiceRemaining : Number.isFinite(game.turnDeadline) ? Math.max(0,game.turnDeadline-Date.now()) : null } : { role: isHost ? 'host' : spectating ? 'spectator' : 'guest', authoritative: true, room, me, state };
  if (practice) savePractice(localStore, {...saved,paused:practicePaused});
  else saveRoomRecovery(localStore,{room,me,token,role:saved.role});
  if (!saveRoomSession(sessionStore, saved)) notify('浏览器存储不可用，刷新后可能无法恢复牌局。');
}
function schedulePersistRoom() {
  if (persistTimer !== undefined) return;
  persistTimer = setTimeout(flushPersistRoom, 400);
}
function flushPersistRoom({ leaving = false } = {}) {
  if (persistTimer !== undefined) clearTimeout(persistTimer);
  persistTimer = undefined;
  if (leaving && practice && game) persistPracticeDeparture();
  else persistRoom();
}
function persistPracticeDeparture(now = Date.now()) {
  const saved = {role:'practice', room, me, game, identities, collection:practiceCollection,
    paused:practicePaused, remainingMs:practicePaused ? practiceRemaining : Number.isFinite(game.turnDeadline) ? Math.max(0, game.turnDeadline - now) : null,
    leftAt:now};
  savePractice(localStore, saved, now, true);
  saveRoomSession(sessionStore, saved);
}

function stopRoomTransport() {
  roomEpoch++;
  if (persistTimer !== undefined) clearTimeout(persistTimer);
  persistTimer = undefined;
  const previous = transport;
  transport = null;
  clearTimeout(botTimer); clearTimeout(turnTimer);
  previous?.stop();
}

function resetRoomEffects() {
  lastTurnCue = '';
  predictionRound = null;
  settlementPlayed = false;
  if (typeof music !== 'undefined') {
    music.resetSfx();
    music.setPhase('lobby', false);
  }
  settlementBoardPeek = false;
  clearRuleDraft();
  pendingBid = pendingTrump = null;
  lastTrickOpen = false;
  lastTrickRound = null;
  selectionContext = '';
  selectionAuto = false;
  pendingTurnArrival = false;
  turnArrivalAt = null;
  continuationMinimized = false;
  trumpReveal.finish();
  scoreBubbles.finish();
}

function leaveRoom(message = '', announce = false, keep = true) {
  if (announce && !practice) transport?.send({type:'leave'});
  if (keep) flushPersistRoom({leaving:true});
  stopRoomTransport();
  resetRoomEffects();
  if (!keep) {
    clearRoomSession(sessionStore);
    if (practice) localStore.removeItem(PRACTICE_SAVE_KEY);
    else removeRoomRecovery(localStore, room, token);
  }
  game = state = undefined; room = me = ''; identities = {};
  isHost = practice = spectating = networkReady = busy = false;
  scoresOpen = menuOpen = rulesOpen = settingsOpen = false; scoreSource = null;
  joinNeedsNickname = false;
  confirmation = rulesTrigger = null;
  selectedCard = null; pendingPlay=null;pendingSettlement=null;seenEventSeq = null;
  practiceSaved = readPractice(localStore); handExpanded = false; handPeekOpen = false;
  history.replaceState(null, '', location.pathname);
  notify(message); render();
}

function navigateToLobbySafely() {
  if (lobbyNavigationPending) return;
  lobbyNavigationPending = true;
  flushPersistRoom({leaving:true});
  stopRoomTransport();
  networkReady = false;
  location.assign(gameLobbyURL());
}

const retentionCopy = '普通房房主离线后保留 30 分钟，暂停房自房主首次离线起固定保留 4 小时。短暂重连不重置，继续对局后清除暂停期限。';
function roomDepartureText() {
  if (practice) return '离线练习在原浏览器保留 10 分钟，暂停不延长。可从首页恢复练习。选择「退出房间」会清除练习存档。';
  if (spectating) return `返回大厅会保留观战入口，可从首页继续或使用原链接回来。${retentionCopy}`;
  return `返回大厅会保留座位和恢复入口，可从游戏首页继续或使用原链接回来。「退出房间」只清除本机恢复入口，座位仍保留。仅房主可在候场时移除其他玩家。${retentionCopy}`;
}

function requestLeave(trigger) {
  const message = practice ? '退出后立即清除练习存档。返回大厅可在原浏览器保留 10 分钟，暂停不延长。'
    : spectating ? `退出后清除本机观战恢复入口。${retentionCopy}`
    : `退出后清除本机恢复入口，座位仍保留。只有房主可在候场大厅移除其他玩家以释放座位。${retentionCopy}`;
  openRoomConfirmation('room-exit', '退出房间', message, trigger, () => {
    leaveRoom('已退出房间。', true, false);
    restoreDialogFocus('#create', '[data-lobby-navigation]');
  });
}

function requestDissolve(trigger) {
  openRoomConfirmation('dissolve-room', '解散房间', '解散后所有成员会收到通知，旧链接无法恢复。', trigger, () => {
    if (practice) {
      leaveRoom('练习已解散。', false, false);
      restoreDialogFocus('#create', '[data-lobby-navigation]');
    } else roomControl('dissolve');
  });
}

function returnToLobby(trigger) {
  if (busy && !state) return;
  if (state) {
    openRoomConfirmation('lobby-return', '返回游戏大厅', roomDepartureText(), trigger, navigateToLobbySafely);
  } else location.assign(gameLobbyURL());
}

function openRoomConfirmation(id, title, message, trigger, confirmAction) {
  if (confirmation) return;
  confirmation = {id, title, message, trigger, confirmAction};
  updateUIDraft({confirmation});
  syncSceneOverlays();
}

function closeRoomConfirmation(confirmed = false) {
  if (!confirmation) return;
  const {trigger, confirmAction} = confirmation;
  confirmation = null;
  updateUIDraft({confirmation}, {sync:true});
  syncSceneOverlays();
  restoreDialogFocus(trigger, trigger.id && `#${trigger.id}`, '#table-menu', '[data-lobby-navigation]');
  if (confirmed) confirmAction();
}

function setContinuationMinimized(minimized) {
  continuationMinimized = minimized;
  updateUIDraft({continuationMinimized}, {sync:true});
  if (minimized) restoreDialogFocus('#continue-resume');
  updateCountdown();
  layoutSchedule.request({force:true});
}
function roomControl(type, extra = {}) {
  if (!practice) { if (!networkReady) return notify('连接恢复中，请稍候。'); return transport?.send({type,...extra}); }
  const now = Date.now();
  if (type === 'pause' && !practicePaused) {
    practiceCollection = pausePracticeCollection(syncPracticeCollection(game, practiceCollection, false, now), now);
    practicePaused = true; practiceRemaining = Number.isFinite(game.turnDeadline) ? Math.max(0,game.turnDeadline-now) : null;
    game.turnDeadline = null;
    clearTimeout(botTimer); clearTimeout(turnTimer); broadcast(); flushPersistRoom();
  } else if (type === 'resume' && practicePaused) {
    practiceCollection = resumePracticeCollection(practiceCollection, now);
    practicePaused = false;
    if (Number.isFinite(practiceRemaining)) game.turnDeadline = now + practiceRemaining;
    practiceRemaining = null;
    broadcast();
  }
}
function submitSettlement(type) {
  const vm = deriveTableViewModel(uiModel());
  if (!networkReady && !practice || spectating || pendingSettlement) return;
  if (type === 'confirmResults') {
    if (!vm.confirmAllowed || state.lifecycle?.resultsConfirmed?.includes(me)) return;
  } else if (type !== 'rematch' || !vm.canRematch) return;
  const context = `${room}:${state.round}:${state.completedTricks}:${state.phase}`;
  const requestId = uuidV4();
  pendingSettlement = {context,requestId};
  const sent = type === 'confirmResults' ? roomControl(type, {requestId}) : send({type}, requestId);
  if (!sent) pendingSettlement = null;
  render();
}
function refreshSelection() {
  hoveredCard = null;
  updateUIDraft({handPeekOpen, selectedCard, hoveredCard, selectionAuto, pendingPlay:!!pendingPlay}, {sync:true});
  handMotion.selected = selectedCard;
  handMotion.layout();
  layoutSchedule.request();
}
function scrollHand(hand) {
  if (handExpanded) gridScroll = hand.scrollTop;
  else handScroll = hand.scrollLeft;
  handMotion.updateScroll?.();
}
function restoreHandScroll(hand) {
  hand.scrollLeft = handExpanded ? 0 : handScroll;
  hand.scrollTop = handExpanded ? gridScroll : 0;
  handMotion.updateScroll?.();
}
function refreshHand() {
  const hand = $('.hand');
  if (!hand) return;
  const previous = captureHand(hand);
  if (!previous.hidden) {
    if (previous.expanded) gridScroll = hand.scrollTop;
    else handScroll = hand.scrollLeft;
  }
  hoveredCard = null;
  updateUIDraft({handExpanded, handPeekOpen, handSort, selectedCard, hoveredCard, selectionAuto}, {sync:true});
  document.body.classList.toggle('hand-expanded', handExpanded);
  handMotion.attach(hand, previous, selectedCard);
  renderedHandKey = localHandKey(state?.players.find(player => player.id === me));
  restoreHandScroll(hand);
  layoutSchedule.request();
}
function selectHandCard(id) {
  if (pendingPlay) return;
  if (quickPlay && id === selectedCard && !selectionAuto) submitPlay(id);
  else {
    selectedCard = id;
    selectionAuto = false;
    refreshSelection();
  }
}
function toggleHandSort() {
  handSort = handSort === 'suit' ? 'rank' : 'suit';
  sessionStore.setItem('wizard-hand-sort', handSort);
  updateUIDraft({handSort});
  refreshHand();
}
function toggleForesightSort() {
  foresightSort = (foresightSort || handSort) === 'suit' ? 'rank' : 'suit';
  sessionStore.setItem('wizard-foresight-sort', foresightSort);
  updateUIDraft({foresightSort});
}

function submitPlay(cardId) {
  const card = state?.players.find(p => p.id === me)?.hand?.find(c => c.id === cardId);
  if (pendingPlay || !card || !deriveTableViewModel(uiModel()).interactionState.canAct || playBlockedReason(state, me, card)) return;
  const requestId = uuidV4();
  pendingPlay = { id: cardId, context: pendingContext(), requestId };
  refreshSelection();
  if (!send({ type: 'play', card: cardId }, requestId)) {
    pendingPlay = null;
    refreshSelection();
  }
}

function updateEventEffects(initial = seenEventSeq == null, prev) {
  music.setPhase(state?.phase, Boolean(state?.lifecycle?.paused));
  updateTableAudio(state, prev, initial);
  syncRuleDraft();
  const seq = state?.eventSeq || 0;
  feedback = deriveFeedback(prev, state, feedback, { initial: initial || seenEventSeq == null,
    serverNow: Date.now() + serverClockOffset });
  scoreBubbles.sync(state, {initial:initial || seenEventSeq == null, scope:roomEpoch, serverNow:Date.now() + serverClockOffset});
  trumpReveal.sync(state, { initial: initial || seenEventSeq == null, scope: roomEpoch,
    serverNow: Date.now() + serverClockOffset, motion: document.body.dataset.trumpMotion !== 'off' && !motionMedia.matches });
  const leader = state?.trick.length ? state.trick.find(entry => entry.player === winner(state.trick, state.trump, state.options.deckMode))?.card.id : null;
  tableMotion.sync(state, { initial: initial || seenEventSeq == null, serverNow: Date.now() + serverClockOffset, leader,
    emphasisScale: document.body.dataset.tableLayout === 'strip' ? COMPACT_LEADING_CARD_SCALE : LEADING_CARD_SCALE,
    reducedMotion: motionMedia.matches, finalTrickPeek: settlementBoardPeek });
  seenEventSeq = seq;
  if (!state?.lifecycle?.continuationVote) continuationMinimized = false;
  if (['lobby','rules','finished'].includes(state?.phase)) lastTurnCue = '';
  // Seed the key silently so a chat or presence update cannot replay a restored turn.
  const cue = nextTurnCue(state, me, {connected:practice || networkReady, spectating, initial:false, lastTurnCue, turnSound:turnSound && !initial});
  if (!cue) return;
  lastTurnCue = cue.key;
  if (initial) return;
  pendingTurnArrival = true;
  if (cue.playSound) void music.playSfx('turn-cue', () => lastTurnCue === cue.key &&
    actionableTurn(state, me, {connected:practice || networkReady, spectating}));
}

let turnArrivalTarget = null;
function showTurnArrival() {
  const target = $('[data-your-turn="true"]');
  if (turnArrivalTarget && (pendingTurnArrival || target !== turnArrivalTarget)) {
    turnArrivalTarget.classList.remove('turn-arrival');
    turnArrivalTarget.style.removeProperty('--turn-arrival-delay');
    if (target === turnArrivalTarget) void target.offsetWidth;
    turnArrivalTarget = null;
  }
  if (pendingTurnArrival) {
    turnArrivalAt = performance.now();
    pendingTurnArrival = false;
  }
  if (!target) turnArrivalAt = null;
  if (turnArrivalAt === null || target.classList.contains('turn-arrival')) return;
  const elapsed = performance.now() - turnArrivalAt;
  if (elapsed >= 1200) return;
  // Continue the same pulse if the phase moves the turn indicator to another dock.
  target.style.setProperty('--turn-arrival-delay', `${-elapsed}ms`);
  target.classList.add('turn-arrival');
  turnArrivalTarget = target;
}

function updateTableAudio(next, prev, initial) {
  if (next.phase === 'lobby' || next.round < prev?.round) {
    predictionRound = null;
    settlementPlayed = false;
  }
  if (initial || !prev || next.lifecycle?.paused || next.lifecycle?.reconnecting || next.lifecycle?.continuationVote) return;
  if (next.round === prev.round) {
    // A hidden prediction is already submitted before its value is revealed.
    const submitted = player => player.bidSubmitted || Number.isInteger(player.bid);
    if ((prev.phase === 'trump' && next.phase === 'bid') ||
        (prev.phase === 'bid' && next.players.some((p, i) => submitted(p) && !submitted(prev.players[i])))) {
      void music.playSfx('bid-confirm');
    }

    // The last play remains in trick even on direct transitions to settlement.
    // The round ledger also covers a snapshot after the table has cleared.
    const plays = next.completedTricks > prev.completedTricks && !next.trick.length && next.playedCards && prev.playedCards
      ? next.playedCards.slice(prev.playedCards.length)
      : next.trick.filter(play => !prev.trick.some(old => old.card.id === play.card.id));
    for (const {card} of plays) {
      void music.playSfx(card.kind === 'wizard' ? 'card-wizard' : card.kind === 'jester' ? 'card-jester' : 'card-play');
    }
    if (next.completedTricks > prev.completedTricks && next.players[next.lastWinner]?.id === me) {
      void music.playSfx('trick-win');
    }
  }
  if (next.phase === prev.phase) return;
  if (['roundEnd', 'finished'].includes(next.phase) && predictionRound !== next.round) {
    predictionRound = next.round;
    const result = next.history.at(-1)?.result.find(p => p.id === me);
    if (result && Number.isInteger(result.bid)) void music.playSfx(result.won === result.bid ? 'predict-exact' : 'predict-bust');
  }
  if (next.phase === 'finished' && !settlementPlayed) {
    settlementPlayed = true;
    void music.playSettlementStinger();
  }
}

function broadcast(socialOnly = false) {
  serverClockOffset = 0;
  const now = Date.now();
  practiceCollection = syncPracticeCollection(game, practiceCollection, practicePaused, now);
  const prev = state;
  state = viewFor(game, me);
  state.spectatorCount = 0;
  state.lifecycle = {paused:practicePaused,pauseReason:'房主主动暂停',remainingMs:practicePaused ? practiceRemaining : Number.isFinite(game.turnDeadline) ? Math.max(0,game.turnDeadline-now) : null,retentionMs:PRACTICE_KEEP_MS,
    ...practiceCollectionLifecycle(game.phase, practiceCollection, practicePaused, now)};
  updateEventEffects(seenEventSeq == null, prev);
  render();
  schedulePersistRoom();
  if (socialOnly || practicePaused) return;
  clearTimeout(turnTimer);
  if (Number.isFinite(game.turnDeadline)) {
    turnTimer = setTimeout(() => {
      try { applyPublicAction(game, me, { type: 'timeout' }); broadcast(); } catch (e) { notify(e.message); }
    }, Math.max(0, game.turnDeadline - Date.now()) + 30);
  } else if (['trickEnd', 'roundEnd'].includes(game.phase) && game.players.every(p => p.online)) {
    const scope = `${game.round}:${game.completedTricks}:${game.phase}`;
    turnTimer = setTimeout(() => {
      if (!practice || practicePaused || scope !== `${game.round}:${game.completedTricks}:${game.phase}`) return;
      try { applyPublicAction(game, me, { type: 'next' }); broadcast(); } catch (e) { notify(e.message); }
    }, Math.max(0, (practiceCollection?.at ?? Date.now() + TRICK_REVIEW_MS) - Date.now()));
  }
  clearTimeout(botTimer);
  const bot = game.phase === 'bid'
    ? game.players.find(player => player.bot && canBid(game, player.id))
    : ['trump', 'play'].includes(game.phase) ? game.players[game.turn] : null;
  if (bot?.bot && bot.online) botTimer = setTimeout(() => {
    try { const action = botAction(game, bot.id); if (action) { applyPublicAction(game, bot.id, action); broadcast(); } } catch (e) { notify(e.message); }
  }, 750);
}
function send(action, requestId = null) {
  try { enforceRequest(domestic ? 'cn' : 'global', action); } catch(error) { notify(error.message); return false; }
  if (spectating) { notify('观战中，只能查看公开信息。'); return false; }
  if (!practice && !networkReady) return false;
  if (practice && practicePaused && !['chat','rename'].includes(action.type)) { notify('牌局已暂停。'); return false; }
  if (practice) {
    try {
      applyPublicAction(game, me, action);
      clearTimeout(noticeTimer); status = '';
      broadcast(['chat', 'rename'].includes(action.type));
      return true;
    } catch (e) {
      if (!social.handleSendFailure(requestId, e.message)) notify(e.message);
    }
  } else if (transport?.send({ type: 'action', action, ...(requestId ? {requestId} : {}) })) return true;
  else notify('连接已中断，正在自动重连，请稍候再操作。');
  return false;
}
function startPractice(seconds = 0) {
  if (!saveName()) return;
  stopRoomTransport(); resetRoomEffects(); clearRoomSession(sessionStore); identities = {};
  spectating = false;
  practice = true; isHost = true; me = uuidV4(); room = '离线练习';
  game = createGame(domestic ? 'cn' : 'global'); addPlayer(game, me, nickname, false, automaticName, domestic ? selectedNicknameId : undefined);
  addPlayer(game, uuidV4(), '', true, true); addPlayer(game, uuidV4(), '', true, true);
  game.options.turnSeconds = seconds;
  networkReady = true; busy = false; game.options.short = true; practicePaused = false; practiceRemaining = null; practiceCollection = null; pendingSettlement = null; seenEventSeq = null;
  notify(''); broadcast();
}
function launch(host, restored = null, {nameSaved = false} = {}) {
  const watching = !host && restored?.role === 'spectator';
  if (!restored && !watching && !nameSaved && !saveName()) return;
  if (busy) return;
  const input = restored?.room || (joinDraft ?? (roomFromURL || storedRoom));
  const code = parseRoomCode(input);
  if (!host && !code) return notify('请输入有效的 8 位房间码，也可带 C- 或 A- 前缀。');
  if (!host && code.backendId !== backendId()) return notify(FOREIGN_INVITATION);
  const entered = host ? restored?.room : code.room;
  stopRoomTransport(); resetRoomEffects(); const epoch = roomEpoch, current = () => roomEpoch === epoch;
  busy = true; networkReady = false; isHost = host; practice = false; spectating = watching;
  game = undefined; state = undefined; me = restored?.me || '';
  room = entered || Array.from(crypto.getRandomValues(new Uint8Array(8)), n => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n & 31]).join('');
  seenEventSeq = null; selectedCard = null;pendingPlay=null;pendingSettlement=null;
  notify(restored ? '正在恢复原来的牌局…' : host ? '正在创建房间…' : '正在连接房间…'); render();
  let migrationPending=!!restored?.game;
  transport = createRoomTransport({host,room,token,name:domestic ? '' : nickname,nicknameId:domestic ? selectedNicknameId : undefined,automaticName,spectator:watching,snapshot:restored?.game,identities:restored?.identities,
    onFatal(message) { if (current()) leaveRoom(message,false,migrationPending); },
    onStatus(value) {
      // The relay handshake can precede the authoritative snapshot on reconnect.
      if (!current() || value === 'connected') return;
      networkReady = false; busy = true;
      clearRuleDraft(); selectedCard = null; selectionAuto = false;
      pendingPlay = pendingBid = pendingTrump = null; seenEventSeq = null;
      trumpReveal.finish(); scoreBubbles.finish();
      if (!state) notify('正在连接房间…');
      render();
    },
    onData(msg) {
      if (!current()) return;
      if (msg?.type === 'state' && msg.state?.players) {
        const initial = seenEventSeq == null, prev = state;
        if (!prev) notify('');
        migrationPending=false;
        me = msg.me || me; isHost = msg.isHost === true; state = msg.state; if (domestic) migrateCNGame(state);
        networkReady = true; busy = false;
        serverClockOffset = Number.isFinite(msg.serverNow) ? msg.serverNow - Date.now() : 0;
        updateEventEffects(initial, prev); transport.ready(); render(); schedulePersistRoom();
      }
      if (msg?.type === 'error') {
        if (social.handleSendFailure(msg.requestId, msg.message)) return;
        if (!msg.requestId) clearRuleDraft();
        if (pendingPlay?.requestId === msg.requestId) pendingPlay = null;
        if (pendingBid?.requestId === msg.requestId) pendingBid = null;
        if (pendingTrump?.requestId === msg.requestId) pendingTrump = null;
        if (pendingSettlement && (!msg.requestId || pendingSettlement.requestId === msg.requestId)) pendingSettlement = null;
        notify(msg.message); render();
      }
      if (msg?.type === 'removed') leaveRoom('你已被移出房间。',false,false);
      if (msg?.type === 'room-closed') leaveRoom(msg.message || '房间已关闭，旧链接无法恢复。',false,false);
    },
  });
}

function returnFromChatToTable() {
  let target;
  if (state?.phase === 'play') {
    target = $('.hand .card.selected') || $('.hand .card.playable') || $('#confirm-play') || $('.hand');
  } else if (state?.phase === 'bid') {
    target = $('.bid-options .bid:not(:disabled):not([hidden])') || $('.action-panel');
  } else if (state?.phase === 'trump') {
    target = $('.trump-options button:not(:disabled)') || $('.action-panel');
  }
  target?.focus({preventScroll:true});
}

// Eliminate the interactive social panel from CN artifacts at build time.
const social = __SITE_EDITION__ === 'cn' ? {
  update() {}, setSuppressed() {}, positionNotices() {},
  closeChat() {}, closeRename() {}, handleSendFailure() { return false; },
} : new RoomSocial(send, () => {
  layoutSchedule.request();
}, layer => floatingLayers.closeOthers(layer), returnFromChatToTable, notify);
const detailsLayer = (id, selector) => ({
  id,
  isOpen:() => !!$(selector)?.open,
  contains:event => containsEvent(event, [$(selector)]),
  close:({restoreFocus}) => {
    const details = $(selector);
    if (details) details.open = false;
    if (id === 'settings' && settingsOpen) changeSettings(false);
    if (restoreFocus) details?.querySelector(':scope > summary')?.focus({preventScroll:true});
  },
});
const floatingLayers = new FloatingLayers([
  detailsLayer('settings', '#quick-settings'),
  detailsLayer('spectator-activity', '.spectator-activity'),
  {
    id:'last-trick', isOpen:() => lastTrickOpen,
    contains:event => containsEvent(event, [$('#last-trick-panel'), $('#last-trick-toggle')]),
    close:({restoreFocus}) => closeLastTrick(restoreFocus),
  },
  {
    id:'menu', isOpen:() => menuOpen,
    contains:event => containsEvent(event, [$('#table-menu-panel'), $('#table-menu')]),
    close:({restoreFocus}) => closeTableMenu(restoreFocus),
  },
  {
    id:'scores', isOpen:() => scoresOpen,
    contains:event => containsEvent(event, [$('#table-score-panel'), $('#table-scores'), ...document.querySelectorAll('[data-player-details]')]),
    close:({restoreFocus}) => closeScores(restoreFocus),
  },
  {
    id:'chat', isOpen:() => !domestic && !social.root.hidden && !social.chat.hidden,
    contains:event => containsEvent(event, [social.chat, social.chatButton, social.noticeRegion]),
    close:({restoreFocus}) => { social.closeChat(); if (restoreFocus) social.chatButton?.focus({preventScroll:true}); },
  },
  {
    id:'rename', isOpen:() => !domestic && !social.root.hidden && !social.rename.hidden,
    contains:event => containsEvent(event, [social.rename, social.renameButton]),
    close:({restoreFocus}) => social.closeRename(restoreFocus),
  },
], {
  blocked:() => rulesOpen || (!state && joinOpen) || !!confirmation || modalIsOpen(),
  ignoreClick:() => !!selectionPointer?.dragged,
});
floatingLayers.listen(document);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented && !modalIsOpen() && !rulesOpen && !confirmation && !pendingPlay && selectedCard) {
    selectedCard = null;
    selectionAuto = false;
    refreshSelection();
  }
});
const music = createMusic();
let turnSound = music.isSfxEnabled();
const directory = new RoomDirectory({
  onJoin(selectedRoom) {
    if (busy || state) return;
    changeRoomCode(selectedRoom);
    if (!saveName(false)) {
      if (domestic) return;
      setJoinOpen(true);
      joinNeedsNickname = true;
      updateUIDraft({joinDraft, joinNeedsNickname}, {sync:true});
      $('#join-nickname')?.focus();
      return;
    }
    launch(false, null, {nameSaved:true});
  },
  onWatch(selectedRoom) {
    if (busy || state) return;
    launch(false, { role: 'spectator', room: selectedRoom, me: '' });
  },
  onRefresh() { presence?.wake(); },
});
const spectatorActivity = document.createElement('details');
spectatorActivity.className = 'spectator-activity'; spectatorActivity.hidden = true;
spectatorActivity.setAttribute('aria-label', '观战公开操作记录');
spectatorActivity.innerHTML = '<summary>公开操作</summary><ol aria-live="polite" aria-relevant="additions"></ol>';
spectatorActivity.addEventListener('toggle', () => {
  if (spectatorActivity.open) floatingLayers.closeOthers('spectator-activity');
  layoutSchedule.request();
});
document.body.append(spectatorActivity);
let presence;
sceneOverlayObserver.observe(document.body, {subtree:true, childList:true, attributeFilter:['open']});
render();
function startPresence() {
  let visitor;
  try {
    visitor = localStore.getItem('wizard-presence-id');
    if (!visitor) {
      visitor = uuidV4();
      localStore.setItem('wizard-presence-id', visitor);
    }
  } catch { visitor = uuidV4(); }
  presence = createPresence({
    visitor,
    onChange: value => { onlinePresence = value; updateOnlineCount(); directory.update({ rooms: value.rooms || [], status: value.status }); },
  });
}
function syncPresence() {
  if (state || pageSuspended) {
    presence?.stop();
    presence = null;
  } else if (!presence) startPresence();
}
function restoreRoom(saved) {
  if (!saved) return;
  lobbyNavigationPending = false;
  busy = false;
  if (saved.role === 'practice') {
    stopRoomTransport();
    resetRoomEffects();
    seenEventSeq = null;
    ({ game, identities, room, me } = saved);
    practiceCollection = saved.collection ?? null;
    practicePaused = saved.paused === true;
    if (domestic) migrateCNGame(game);
    normalizeGame(game);
    practiceRemaining = restorePracticeClock(saved);
    isHost = practice = networkReady = true; spectating = false;
    notify('已恢复原来的练习牌局。'); broadcast();
    // A resumed game has an active save even if the page is left again before the throttle fires.
    if (saved.leftAt != null) flushPersistRoom();
  } else launch(saved.role === 'host', saved);
}
window.addEventListener('pagehide', () => {
  pageSuspended = true;
  updateCountdown();
  renderedTableKey = null;
  if (!lobbyNavigationPending) {
    flushPersistRoom({leaving:true});
    stopRoomTransport();
  }
  networkReady = false; busy = false;
  syncPresence();
});
window.addEventListener('pageshow', event => {
  pageSuspended = false;
  updateCountdown();
  if (event.persisted) restoreRoom(readRoomSession(sessionStore));
  syncPresence();
});
window.addEventListener('resize', () => {
  trumpReveal.finish();
  refreshHandOnLayout = true;
  layoutSchedule.request(); htmlFrame.request();
});
// Keyboard/pinch changes may resize only the visual viewport. Settle the
// presentation instead of leaving a formerly full-height card clipped.
for (const event of ['resize','scroll']) window.visualViewport?.addEventListener(event, () => {
  trumpReveal.finish(); layoutSchedule.request(); htmlFrame.request();
});
for (const query of Object.values(MEDIA_QUERIES)) matchMedia(query).addEventListener('change', () => layoutSchedule.request());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (!pageSuspended && !lobbyNavigationPending) flushPersistRoom();
  } else { layoutSchedule.request(); htmlFrame.request(); tableScene?.requestDraw(); }
});
window.addEventListener('offline',()=>{
  if (!practice) {
    networkReady = false; clearRuleDraft(); pendingPlay = pendingBid = pendingTrump = null;
    selectedCard = null; selectionAuto = false; seenEventSeq = null;
    trumpReveal.finish(); transport?.wake();
    if (state) render();
  }
  presence?.wake();
});
window.addEventListener('online', () => { if (state && !practice) render(); transport?.wake(); presence?.wake(); });
restoreRoom(watchFromURL && initialCode?.backendId === backendId() && savedSession?.role !== 'host'
  ? (savedSession?.role === 'spectator' ? savedSession : { role: 'spectator', room: initialCode.room, me: '' })
  : savedSession);
