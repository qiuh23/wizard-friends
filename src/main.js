import { nicknameFromId, randomNicknameId, migrateCNGame, enforceRequest, FOREIGN_INVITATION } from './site-policy.js';
import { showSafetyNotice } from './safety-notice.js';
import { createGame, addPlayer, viewFor, botAction, normalizeGame, TRICK_REVIEW_MS, SUIT_NAMES, winner } from './game.js';
import './style.css';
import './cinematic.css';
import './fullscreen.css';
import './lobby.css';
import './social.css';
import './clarity.css';
import { BackgroundMusic } from './music.js';
import { RoomSocial } from './room-social.js';
import { TrumpReveal, renderTrumpDisplay } from './trump-display.js';
import { validateName } from './player-names.js';
import './variants.css';
import { createPresence } from './presence.js';
import { createRoomTransport } from './room-transport.js';
import { readRoomSession, saveRoomSession, clearRoomSession } from './room-session.js';
import { RoomDirectory } from './room-directory.js';
import { applyPublicAction } from './spectator-events.js';
import './spectator.css';
import './table-ui.css';
import './round-summary.css';
import './card-face.css';
import './table-dock.css';
import './table-clarity.css';
import './settlement.css';
import './trump-display.css';
import { preloadCardFaces } from './card-face.js';
import { captureHand, HandMotion } from './hand-motion.js';
import { CARD_ENTER_MS, LEADING_CARD_SCALE, COMPACT_LEADING_CARD_SCALE, TableMotion } from './table-motion.js';
import { tableLayoutMode } from './table-layout.js';
import { frameScheduler } from './frame-scheduler.js';
import { createLayoutScheduler } from './layout-scheduler.js';
import { updateTableLayout } from './table-layout-dom.js';
import { tableViewKey } from './ui-regions.js';
import { playBlockedReason, isSwipe, isUpwardPlaySwipe, autoSelectedCard } from './hand-model.js';
import { readRoomRecoveries, saveRoomRecovery, removeRoomRecovery } from './room-recovery.js';
import { PRACTICE_SAVE_KEY, PRACTICE_KEEP_MS, readPractice, savePractice, restorePracticeClock,
  syncPracticeCollection, pausePracticeCollection, resumePracticeCollection, practiceCollectionLifecycle } from './practice-save.js';
import { turnStatus } from './turn-status.js';
import { uuidV4 } from './uuid.js';
import { backendId, backendStorage, isDomestic, gameLobbyURL, invitationURL, parseRoomCode, publicRoomCode, readInvitation, runtimeConfig } from './backend-entry.js';
import './game-navigation.css';
import { copyShareValue } from './share-link.js';
import { restoreDialogFocus } from './dialog.js';
import { actionableTurn, nextTurnCue } from './turn-cue.js';
import { scrollScorePanelToPlayer } from './table-summary.js';
import { readNickname, saveNickname } from './nickname-preference.js';
import { ScoreBubbles } from './score-bubbles.js';
import './score-bubbles.css';
import { ScreenDirection } from './screen-direction.js';
import './screen-direction.css';
import './room-experience.css';
import './foresight.css';
import { icon, setIconButton } from './ui-icons.js';
import './immersive-table.css';
// Homepage owns its full visual cascade after the shared table styles.
import './home-menu.css';
import './visual-first.css';
import './table-polish.css';
import './table-play.css';
import './table-stage2.css';
import { bindBidControls, disposeBidControls } from './bid-controls.js';
import { FloatingLayers, containsEvent } from './floating-layers.js';
import { renderUI, updateUIDraft } from './ui/root.tsx';
import { GraphicsQualityHint } from './graphics-quality-hint.js';
import './graphics-quality-hint.css';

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
function syncHomeSceneOverlay() {
  tableScene?.setHomeOverlayOpen(!state && !!document.querySelector('dialog[open], #quick-settings[open], .home-directory[open]'));
}
const homeSceneOverlayObserver = new MutationObserver(syncHomeSceneOverlay);
let refreshHandOnLayout = false;
const layoutSchedule = createLayoutScheduler(({force}) => {
  if (updateLayoutMetrics(force)) tableScene?.resize();
  social?.positionNotices();
  qualityHint.refresh();
  if (refreshHandOnLayout) {
    refreshHandOnLayout = false;
    handMotion.attach($('.hand'), null, selectedCard);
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
function syncScene() {
  const target = document.querySelector('.table') || document.querySelector('.hero');
  let mount = document.querySelector('#scene-host');
  if (target && !mount) {
    mount = document.createElement('div'); mount.id = 'scene-host';
    mount.className = 'scene-host'; mount.setAttribute('aria-hidden', 'true');
    target.prepend(mount);
  }
  if (!state) tableMotion.sync(null);
  if (tableScene) {
    if (state) homeSceneOverlayObserver.disconnect();
    else homeSceneOverlayObserver.observe(document.body, {subtree:true, childList:true, attributeFilter:['open']});
    syncHomeSceneOverlay();
    tableScene.motion = tableMotion; tableScene.viewer = me;
    tableScene.attach(mount, state, {deferResize:true}); layoutSchedule.request();
  }
  else if (target && !scenePending && !sceneFailed) {
    scenePending = true;
    import('./table-scene.js').then(({ TableScene }) => {
      try {
        tableScene = new TableScene({onInvalidate:() => {
          layoutSchedule.request({force:true}); htmlFrame.request();
        }, onQualitySuggestion: time => qualityHint.suggest(time)}); updateTrumpMotion(); syncScene(); updateGraphicsButton();
      } catch {
        sceneFailed = true; document.body.classList.remove('has-webgl'); updateGraphicsButton();
      }
    }).catch(() => { sceneFailed = true; updateGraphicsButton(); });
  }
}
function updateGraphicsButton() {
  const button = document.querySelector('#graphics');
  if (!button) return;
  button.textContent = sceneFailed ? '◇ 2D 模式' : tableScene?.low ? '◇ 省电' : '◇ 3D 质感';
  button.disabled = sceneFailed || !tableScene;
  button.setAttribute('aria-label', sceneFailed ? 'WebGL 不可用，已自动使用二维界面' : '切换三维画面质量与省电模式');
  button.setAttribute('aria-pressed', String(!!tableScene?.low));
  qualityHint.refresh();
}

const $ = s => document.querySelector(s);
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
let transport, game, state, isHost = false, practice = false, room = '', me = '', identities = {};
let spectating = false;
let botTimer, status = '', busy = false, rulesOpen = false, networkReady = false;
let preferredBotDifficulty = 'smart';
let lobbyPanelRoom = '', lobbyPanel = 'players', lobbyPanelScroll = {players:0,rules:0};
let roomEpoch = 0;
let scoresOpen = false, menuOpen = false;
let scoreSource = null;
let settlementBoardPeek = false;
let settingsOpen = false, turnTimer, serverClockOffset = 0;
let joinOpen = new URLSearchParams(location.search).has('room');
let joinDraft = null;
let joinNeedsNickname = false;
let quickPlay = localStore.getItem('wizard-quick-play') !== 'false';
let pendingBid = null, pendingTrump = null, lastTrickOpen = false, lastTrickRound = null;
let pendingPlay = null, pendingSettlement = null, noticeTimer;
let confirmation = null, continuationMinimized = false, lobbyNavigationPending = false;
let rulesTrigger = null, turnAudio = null, pendingTurnArrival = false, turnArrivalAt = null;
const modalIsOpen = () => !!document.querySelector('dialog[open], #share-link-dialog');
const handMotion = new HandMotion(showHoveredCard, {retainNodes:false});
const tableMotion = new TableMotion();
const trumpReveal = new TrumpReveal();
const scoreBubbles = new ScoreBubbles();
const qualityHint = new GraphicsQualityHint({
  canShow: () => !!tableScene && !tableScene.low && !sceneFailed && !document.hidden && document.hasFocus()
    && state?.phase === 'play' && !state.lifecycle?.paused && !state.lifecycle?.reconnecting && !state.lifecycle?.continuationVote
    && (practice || networkReady) && !menuOpen && !scoresOpen && !rulesOpen && !confirmation && !settingsOpen && !modalIsOpen()
    && !state.foresightActive && !tableMotion.isAnimating()
    && (spectating || state.players[state.turn]?.id !== me),
  lower: () => { if (tableScene) { tableScene.setLow(true); updateGraphicsButton(); } },
});
globalThis.addEventListener('blur', () => qualityHint.dismiss());
document.addEventListener('visibilitychange', () => { if (document.hidden) qualityHint.dismiss(); });
let renderEpoch = 0, hoveredCard = null;
let selectedCard = null, handExpanded = false, handCollapsed = false, handSort = sessionStore.getItem('wizard-hand-sort') === 'rank' ? 'rank' : 'suit', handScroll = 0, gridScroll = 0, selectionContext = '';
let selectionAuto = false;
let foresightSort = ['suit', 'rank'].includes(sessionStore.getItem('wizard-foresight-sort')) ? sessionStore.getItem('wizard-foresight-sort') : null;
let renderedTableKey = null;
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
  if (!selectedCard || pendingPlay || modalIsOpen() || event.button !== 0 || selectionPointer?.dragged) return;
  if (!(event.target instanceof Element) || event.target.closest('button,a,input,select,textarea,summary,label,dialog,[role="dialog"],[role="button"],[contenteditable="true"],#table-menu-panel,#table-score-panel,#last-trick-panel,#last-trick-toggle,#room-chat,#rename-panel,.settings-content,.settlement-details-body')) return;
  selectedCard = null;
  selectionAuto = false;
  refreshSelection();
}, true);
let seenEventSeq = null, lastTurnCue = '', turnSound = localStore.getItem('wizard-turn-sound') !== 'false';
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
  status = message; const el = $('#notice'); if (el) el.textContent = message;
  const joinStatus = $('#join-status'); if (joinStatus) joinStatus.textContent = message;
  // Recoverability is shown by the permanent room controls; this acknowledgement
  // must not sit over a seat for the rest of a round.
  if (message && /^(已恢复|已回到|已加入|房间已准备|已复制邀请链接|已复制房间码)/.test(message)) noticeTimer=setTimeout(()=>{
    if(status===message) { status='';const current=$('#notice');if(current)current.textContent=''; }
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
function cardLabel(c) {
  return c.kind === 'wizard' ? '巫师 W' : c.kind === 'jester' ? '小丑 J' : `${SUIT_NAMES[c.suit].split(' · ')[0]} ${c.rank}`;
}
function uiModel(returnRooms = []) {
  return {
    state, me, domestic, practice, spectating, isHost, networkReady, room,
    publicCode: room && !practice ? publicRoomCode(room) : '', invitation: !room || practice ? '' : invitationURL(room, spectating),
    lobbyURL: gameLobbyURL(), nickname, busy, joinOpen, joinNeedsNickname, joinDraft,
    roomInput: roomFromURL || storedRoom,
    returnRooms: returnRooms.map(({room, role}) => ({room, role})), practiceSaved: !!practiceSaved,
    lobbyPanel, preferredBotDifficulty, status, selectedCard, hoveredCard,
    handExpanded, handCollapsed, handSort, foresightSort, pendingPlay: !!pendingPlay,
    pendingBid: pendingBid?.value ?? null, pendingTrump: pendingTrump?.suit ?? null, quickPlay, lastTrickOpen,
    pendingSettlement: !!pendingSettlement, settlementBoardPeek, scoresOpen, menuOpen, scoreSource, settingsOpen, rulesOpen,
    confirmation, continuationMinimized,
    turnSound, renderEpoch: ++renderEpoch, cardTiming: id => tableMotion.timing(id),
  };
}
function render() {
  const joinedFromDialog = state && joinOpen && !!$('#room-input');
  const voteEnded = !state?.lifecycle?.continuationVote && !!document.activeElement?.closest('.continuation-panel, #continue-resume');
  // Entry dialogs must not reappear when a completed room later returns home.
  if (state) joinOpen = joinNeedsNickname = false;
  if (state?.phase !== 'finished') settlementBoardPeek = false;
  qualityHint.refresh();
  const previousForesight = $('.foresight-hands');
  const foresightScroll = previousForesight?.scrollTop || 0;
  const foresightFocus = previousForesight?.contains(document.activeElement) ? document.activeElement.id || 'foresight-hands' : null;
  const previousLobby = $('.lobby-table');
  const ruleFocus = previousLobby?.querySelector('#rules-form input:focus');
  if (previousLobby) lobbyPanelScroll[previousLobby.dataset.activePanel] = previousLobby.scrollTop;
  if (lastTrickRound !== state?.round || (state?.completedTricks ?? 0) < 1) lastTrickOpen = false;
  lastTrickRound = state?.round;
  const tableKey = tableViewKey(state, [roomEpoch,me,isHost,practice,spectating,networkReady,!!pendingSettlement]);
  if (tableKey && tableKey === renderedTableKey && $('.table')) {
    updateSocialRegions(); refreshSelection(); scoreBubbles.mount(app); htmlFrame.request(); showTurnArrival();
    return;
  }
  renderedTableKey = tableKey; hoveredCard = null;
  const container = $('.table')?.getBoundingClientRect();
  document.body.dataset.tableLayout = tableLayoutMode(container?.width || document.documentElement.clientWidth, container?.height || window.innerHeight);
  const previousHand=captureHand($('.hand'));
  const activeCards = new Set(state?.trick.map(play=>play.card.id) || []);
  for (const id of handPlayOrigins.keys()) if (!activeCards.has(id)) handPlayOrigins.delete(id);
  for (const play of state?.trick || []) {
    const previous = previousHand?.cards.get(play.card.id)?.rect;
    if (previous && state.players[play.player]?.id === me && !handPlayOrigins.has(play.card.id)) {
      handPlayOrigins.set(play.card.id,{x:(previous.left+previous.width/2)/innerWidth,y:(previous.top+previous.height/2)/innerHeight});
    }
  }
  const scorePanel = $('#table-score-panel'), ledger = $('.score-ledger .history-scroll');
  const scoreScroll = scoresOpen && scorePanel && !scorePanel.hidden && ledger
    ? {
      top: scorePanel.scrollTop, left: ledger.scrollLeft, row: ledger.scrollTop,
      focus: ['.close-scores', '.score-ledger .history-scroll', '.journal-details > summary']
        .find(selector => scorePanel.querySelector(selector) === document.activeElement),
    }
    : null;
  if (!state) {
    bindBidControls(null);
    if (!domestic && automaticName) { nickname = ''; automaticName = false; persistName(); }
    const invitedRoom = parseRoomCode(roomFromURL)?.backendId === backendId() ? parseRoomCode(roomFromURL).room : roomFromURL;
    const returnSession = readRoomSession(sessionStore,invitedRoom);
    const recoveryHandles=readRoomRecoveries(localStore,invitedRoom);
    const returnRooms=returnSession && returnSession.role !== 'practice' ? [{...returnSession,token},...recoveryHandles.filter(r=>r.room!==returnSession.room || r.token!==token)] : recoveryHandles;
    renderUI(uiModel(returnRooms));
    bindCommon();handMotion.attach(null,previousHand,null);
    $('#create').onclick = () => launch(true);
    document.querySelectorAll('[data-return-room]').forEach(button=>button.addEventListener('click',()=>{
      const recovery=returnRooms[Number(button.dataset.returnRoom)];if(!recovery)return;
      token=recovery.token;sessionStore.setItem(tokenKey,token);restoreRoom(recovery);
    }));
    $('#join-menu').onclick = () => setJoinOpen(true);
    if (joinOpen) bindJoinModal();
    $('#practice').onclick = startPractice;
    $('#resume-practice')?.addEventListener('click', () => restoreRoom(readPractice(localStore)));
    if (!joinOpen) $('#cancel-connect')?.addEventListener('click', () => leaveRoom());
    if (domestic) $('#random-nickname').onclick = () => { selectedNicknameId = randomNicknameId(); nickname = nicknameFromId(selectedNicknameId); persistName(); render(); };
    else $('#nickname').oninput = e => { nickname = e.target.value; automaticName = false; persistName(); };
    if (voteEnded) restoreDialogFocus('#create', '[data-lobby-navigation]');
    return;
  }
  const p = state.players.find(p => p.id === me);
  if (['lobby','roundEnd','finished'].includes(state.phase)) void preloadCardFaces();
  const settlementContext = `${room}:${state.round}:${state.completedTricks}:${state.phase}`;
  if (pendingSettlement && (pendingSettlement.context !== settlementContext || !networkReady && !practice)) pendingSettlement = null;
  const context = pendingContext();
  if (context !== selectionContext) {
    selectedCard = autoSelectedCard(state, me, { connected: practice || networkReady, spectating, handCollapsed });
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
  const oldHand = $('.hand'); if (oldHand && oldHand.offsetParent!==null) { if (oldHand.classList.contains('hand-grid')) gridScroll = oldHand.scrollTop; else handScroll = oldHand.scrollLeft; }
  const invitation = practice ? '' : invitationURL(room, spectating);
  if (state.phase === 'lobby' && lobbyPanelRoom !== `${backendId()}:${room}:${me}`) {
    lobbyPanelRoom = `${backendId()}:${room}:${me}`;
    lobbyPanel = isHost ? 'rules' : 'players';
    lobbyPanelScroll = {players:0,rules:0};
  }
  const previousPeek = $('#last-trick-panel');
  const peekScroll = previousPeek?.scrollTop || 0;
  const peekFocus = previousPeek?.contains(document.activeElement) ? document.activeElement.id : '';
  disposeBidControls();
  renderUI(uiModel());
  bindCommon();
  const nextPeek = lastTrickOpen && $('#last-trick-panel');
  if (nextPeek) {
    nextPeek.scrollTop = peekScroll;
    const focused = peekFocus && document.getElementById(peekFocus);
    if (focused && nextPeek.contains(focused)) focused.focus({ preventScroll:true });
  }
  if ($('.lobby-table')) $('.lobby-table').scrollTop = lobbyPanelScroll[lobbyPanel] || 0;
  if (ruleFocus) {
    [...document.querySelectorAll('#rules-form input:not(:disabled)')].find(input =>
      input.name === ruleFocus.name && input.value === ruleFocus.value)?.focus({preventScroll:true});
  }
  document.querySelectorAll('[data-lobby-panel]').forEach(button => {
    const activate = panel => { lobbyPanel = panel; render(); $(`[data-lobby-panel="${panel}"]`)?.focus({preventScroll:true}); };
    button.addEventListener('click', () => activate(button.dataset.lobbyPanel));
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      activate(event.key === 'Home' ? 'players' : event.key === 'End' ? 'rules' : button.dataset.lobbyPanel === 'players' ? 'rules' : 'players');
    });
  });
  if (scoreScroll && scoresOpen) {
    const updatedPanel = $('#table-score-panel'), updatedLedger = $('.score-ledger .history-scroll');
    if (updatedPanel) updatedPanel.scrollTop = scoreScroll.top;
    if (updatedLedger) { updatedLedger.scrollLeft = scoreScroll.left; updatedLedger.scrollTop = scoreScroll.row; }
    if (scoreScroll.focus) updatedPanel?.querySelector(scoreScroll.focus)?.focus({preventScroll:true});
  }
  handMotion.attach($('.hand'),previousHand,selectedCard);
  document.querySelectorAll('#invite, [data-quick-invite]').forEach(button => button.addEventListener('click', async event => {
    if (await copyShareValue(invitation, {trigger:event.currentTarget, fallback:'#invite'})) notify('已复制邀请链接');
  }));
  $('#room-code-chip')?.addEventListener('click', async event => {
    if (await copyShareValue(publicRoomCode(room), {name:'房间码', trigger:event.currentTarget, fallback:'#room-code-chip'})) notify('已复制房间码');
  });
  $('#leave').onclick = requestLeave;
  $('#room-pause')?.addEventListener('click', () => roomControl(state.lifecycle?.paused ? 'resume' : 'pause'));
  $('#room-dissolve')?.addEventListener('click', requestDissolve);
  $('#finished-dissolve')?.addEventListener('click', requestDissolve);
  bindContinuationModal();
  if (joinedFromDialog || voteEnded) restoreDialogFocus('#room-code-chip', '#table-menu', '[data-lobby-navigation]');
  showTurnArrival();
  $('#confirm-results')?.addEventListener('click', () => submitSettlement('confirmResults'));
  bindSettlementPeek();
  bindHand();
  refreshForesightSort();
  if ($('.foresight-hands')) {
    layoutSchedule.flush();
    $('.foresight-hands').scrollTop = foresightScroll;
    if (foresightFocus) document.getElementById(foresightFocus)?.focus({preventScroll:true});
  }
  const selectedOptions = () => Object.fromEntries([...$('#rules-form').querySelectorAll('input:checked')].map(input => [input.name, ['true', 'false'].includes(input.value) ? input.value === 'true' : input.value]));
  $('#rules-form')?.addEventListener('change', () => send({ type: 'configure', options: selectedOptions() }));
  $('#rules-form')?.addEventListener('submit', event => { event.preventDefault(); if (isHost) send({ type: 'start', options: selectedOptions() }); });
  $('#start')?.addEventListener('click', () => send({ type: 'start', options: selectedOptions() }));
  $('#bot-difficulty')?.addEventListener('change', event => { preferredBotDifficulty = event.target.value; });
  document.querySelectorAll('#addbot, [data-quick-add-bot], [data-quick-fill-bot]').forEach(button => {
    button.addEventListener('click', () => addBotToLobby({showPlayers: button.hasAttribute('data-quick-fill-bot')}));
  });
  document.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
    if (!isHost || state.phase !== 'lobby') return;
    if (!practice) return roomControl('remove', {id:b.dataset.remove});
    game.players = game.players.filter(p => p.id !== b.dataset.remove); broadcast();
  });
  bindBidControls($('.bid-options'), $('.bid-summary')?.dataset.bidScope);
  document.querySelectorAll('[data-bid]').forEach(button => {
    button.onclick = () => {
      const value = Number(button.dataset.bid);
      if (button.disabled || pendingBid || !state.canBid || !state.bids.includes(value)) return;
      const requestId = uuidV4();
      pendingBid = { value, context: pendingContext(), requestId };
      updateUIDraft({ pendingBid: value });
      if (!send({ type: 'bid', value }, requestId)) {
        pendingBid = null;
        updateUIDraft({ pendingBid: null });
      }
    };
  });
  document.querySelectorAll('button[data-trump]').forEach(button => {
    button.onclick = () => {
      const suit = button.dataset.trump;
      if (button.disabled || pendingTrump || state.phase !== 'trump' || state.players[state.turn]?.id !== me) return;
      const requestId = uuidV4();
      pendingTrump = { suit, context: pendingContext(), requestId };
      updateUIDraft({ pendingTrump: suit });
      if (!send({ type: 'trump', suit }, requestId)) {
        pendingTrump = null;
        updateUIDraft({ pendingTrump: null });
      }
    };
  });

  $('#next')?.addEventListener('click', () => submitSettlement('next'));
  $('#rematch')?.addEventListener('click', () => submitSettlement('rematch'));
}
function addBotToLobby({showPlayers = false} = {}) {
  if (!isHost || state?.phase !== 'lobby' || state.players.length >= 6 ||
      (!practice && !networkReady) || state.lifecycle?.paused || state.lifecycle?.reconnecting || state.lifecycle?.continuationVote) return;
  const difficulty = $('#bot-difficulty')?.value || preferredBotDifficulty;
  if (practice) {
    try {
      const id = uuidV4();
      addPlayer(game, id, '', true, true);
      game.players.find(p => p.id === id).botDifficulty = difficulty;
    } catch (error) { notify(error.message); return; }
  } else if (!roomControl('addbot', {difficulty})) return;
  const switchPanel = showPlayers && lobbyPanel === 'rules' && matchMedia('(max-width: 1024px)').matches;
  if (switchPanel) lobbyPanel = 'players';
  if (practice) broadcast();
  else if (switchPanel) render();
  if (switchPanel) $('#room-players-tab')?.focus({preventScroll:true});
}
function bindSettlementPeek() {
  const toggle = $('#toggle-settlement-peek');
  if (toggle) toggle.onclick = () => {
    settlementBoardPeek = !settlementBoardPeek;
    tableMotion.setFinalTrickPeek(settlementBoardPeek);
    updateUIDraft({settlementBoardPeek});
    layoutSchedule.request();
    htmlFrame.request();
    tableScene?.requestDraw();
  };
}
function bindCommon() {
  const pregame = state && ['lobby', 'rules'].includes(state.phase);
  document.body.dataset.gameTheme = 'wizard';
  document.body.dataset.phase = state?.phase || '';
  document.body.dataset.foresight = String(!!state?.foresightActive && !spectating);
  document.body.dataset.screen = !state ? 'home' : pregame ? 'lobby' : 'game';
  document.body.dataset.connection = !state ? 'home' : practice || networkReady ? 'connected' : 'reconnecting';
  document.body.dataset.spectator = String(spectating);
  document.body.dataset.quickPlay = String(quickPlay);
  if (!state) { updateOnlineCount(); directory.mount($('.home-room-list')); }
  const graphics = $('#graphics');
  graphics.onclick = () => { if (tableScene) { qualityHint.once.consumed = true; qualityHint.dismiss(); tableScene.setLow(!tableScene.low); updateGraphicsButton(); } };
  $('#trump-motion').onclick = () => {
    trumpMotionPreference = String(document.body.dataset.trumpMotion !== 'on');
    localStore.setItem('wizard-trump-motion', trumpMotionPreference); updateTrumpMotion();
  };
  updateTrumpMotion();
  $('#quick-play').onclick = () => {
    quickPlay = !quickPlay;
    document.body.dataset.quickPlay = String(quickPlay);
    localStore.setItem('wizard-quick-play', String(quickPlay));
    updateUIDraft({ quickPlay });
  };
  $('#turn-sound').onclick = () => {
    turnSound = !turnSound; localStore.setItem('wizard-turn-sound', String(turnSound));
    updateUIDraft({turnSound});
  };
  if (state && !pregame) setupGameHUD();
  // Retained controllers render only into deliberately empty extension hosts.
  music.mount($('[data-music-host]'));
  social.update(state, me, $('[data-chat-host]'), { connected: practice || (networkReady && seenEventSeq != null), room, spectating });
  if (!domestic && state) {
    if (social.chatButton) $('[data-chat-host]')?.append(social.chatButton);
    $('#chat-form').hidden = spectating;
    if (spectating) { social.renameButton?.remove(); $('#rename-panel').hidden = true; }
    else if (social.renameButton) $('[data-rename-host]')?.append(social.renameButton);
  }
  setupClearUI();
  if (state) {
    const ownPlayer = state.players.find(p => p.id === me);
    if (ownPlayer) { if (domestic) selectedNicknameId = ownPlayer.nicknameId; nickname = ownPlayer.name; automaticName = !!ownPlayer.automaticName; persistName(); }
    const table = $('.table');
    if (table) renderTrumpDisplay(table, state);
    if ((!practice && !networkReady) || state.lifecycle?.paused || state.lifecycle?.reconnecting || state.lifecycle?.continuationVote) {
      document.querySelectorAll('#start, #rules-form input, #addbot, [data-quick-add-bot], [data-quick-fill-bot], [data-remove], [data-bid], [data-trump], #confirm-play, #next, #rematch').forEach(control => { control.disabled = true; });
    }
    // Social controls survive render(), so they must also be re-enabled after recovery.
    document.querySelectorAll('#chat-input, #chat-form button, #rename-input, #rename-form button').forEach(control => { control.disabled = spectating || (!practice && !networkReady); });
  }
  updateSpectatorActivity();
  document.body.dataset.paused = String(!!state?.lifecycle?.paused);
  const handCount = state?.players.find(player => player.id === me)?.count ?? 0;
  document.body.style.setProperty('--hand-count', String(Math.max(1, handCount)));
  document.body.style.setProperty('--fan-height', `${handCount <= 5 ? 216 : handCount <= 15 ? 204 : 194}px`);
  document.body.classList.toggle('hand-expanded', handExpanded && !handCollapsed);
  document.body.classList.toggle('hand-collapsed', handCollapsed);
  social.positionNotices?.();
  layoutSchedule.request({force:true});
  tableLayoutObserver.disconnect();
  const observed = '.table,.own-status,.action-panel,.hand-section,.concealed-hand,.game-toolbar,.game-room-controls' + (state?.foresightActive ? ',.opponents .player,.foresight-heading,.trump-display' : '');
  document.querySelectorAll(observed).forEach(node=>tableLayoutObserver.observe(node));
  syncScene(); updateGraphicsButton();
  if (trumpReveal.effect && !trumpReveal.root) layoutSchedule.flush();
  let deckRect = null;
  if (trumpReveal.effect?.type === 'reveal' && !trumpReveal.root) {
    const deck = $('.prop-deck');
    deckRect = document.body.classList.contains('has-webgl') ? tableScene?.deckScreenRect()
      : deck?.offsetWidth && getComputedStyle(deck).visibility !== 'hidden' ? deck.getBoundingClientRect() : null;
  }
  trumpReveal.mount($('.table'), deckRect);
  cacheHTMLCards();
  decorateHand(); scoreBubbles.mount(app);
  $('#rules').onclick = event => setRulesOpen(true, event.currentTarget);
  if (rulesOpen) bindRulesModal();
  if (confirmation) bindRoomConfirmation();
}
function bindJoinModal() {
  const close = $('#close-join'); if (!close) return;
  const dialog = close.closest('dialog'), input = $('#room-input');
  close.onclick = () => dialog.close();
  dialog.onclose = () => { if (close.isConnected) setJoinOpen(false); };
  const normalizeInput = () => { joinDraft = input.value = input.value.replace(/\s+/g, '').toUpperCase(); };
  input.oninput = normalizeInput;
  const nicknameInput = $('#join-nickname');
  const syncNickname = value => {
    nickname = value; automaticName = false; persistName();
    const homeNickname = $('#nickname');
    if (homeNickname) homeNickname.value = nickname;
  };
  if (nicknameInput) {
    nicknameInput.oninput = event => syncNickname(event.target.value);
    nicknameInput.oninvalid = () => notify('请先填写昵称。');
  }
  $('#join-form').onsubmit = event => {
    event.preventDefault();
    if (busy) return;
    normalizeInput();
    if (nicknameInput) syncNickname(nicknameInput.value);
    if (!saveName(false)) {
      if (domestic) { setJoinOpen(false); $('#nickname')?.focus(); return; }
      joinNeedsNickname = true;
      updateUIDraft({joinNeedsNickname, nickname, joinDraft, status});
      bindJoinModal();
      $('#join-nickname')?.focus();
      return;
    }
    launch(false, null, {nameSaved: true});
  };
  const cancel = $('#cancel-connect'); if (cancel) cancel.onclick = () => leaveRoom();
  if (dialog.open && !dialog.contains(document.activeElement)) restoreDialogFocus(input, close);
}
function setJoinOpen(open, restoreFocus = true) {
  if (open && (state || busy)) return;
  if (!open) {
    joinDraft = $('#room-input')?.value ?? joinDraft;
    joinNeedsNickname = false;
  }
  if (open) {
    floatingLayers.closeOthers(null);
    rulesOpen = false;
  }
  joinOpen = open;
  updateUIDraft({joinOpen, joinNeedsNickname, joinDraft, nickname, rulesOpen, settingsOpen});
  if (open) bindJoinModal();
  else {
    const cancel = $('#cancel-connect'); if (cancel) cancel.onclick = () => leaveRoom();
    if (restoreFocus) restoreDialogFocus(busy ? cancel : '#join-menu', '[data-lobby-navigation]');
  }
}
function bindRulesModal() {
  const close = $('#close-rules'); if (!close) return;
  const dialog = close.closest('dialog');
  close.onclick = () => dialog.close();
  dialog.onclose = () => { if (close.isConnected) setRulesOpen(false); };
}
function setRulesOpen(open, trigger) {
  if (open && !state && joinOpen) setJoinOpen(false, false);
  if (open) rulesTrigger = trigger;
  rulesOpen = open; updateUIDraft({rulesOpen});
  if (open) bindRulesModal();
  else {
    restoreDialogFocus(rulesTrigger, '#rules', '#table-menu', '#quick-settings > summary', '[data-lobby-navigation]');
    rulesTrigger = null;
  }
}
function updateSocialRegions() {
  updateUIDraft({state});
  social.update(state, me, $('[data-chat-host]'), {connected:practice || (networkReady && seenEventSeq != null),room,spectating});
  if (!domestic && social.renameButton) {
    if (spectating) social.renameButton.remove();
    else $('[data-rename-host]')?.append(social.renameButton);
  }
  updateSpectatorActivity(); updateCountdown();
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
  const delays = [sample.nextDelay, revealDelay, scoreBubbles.draw()].filter(delay => delay !== null);
  return delays.length ? Math.min(...delays) : null;
});
function cacheHTMLCards() {
  htmlLinks = $('.played-links');
  htmlCards = [...document.querySelectorAll('.played[data-card-id]')].map(node => ({
    node, card:node.querySelector('.card'), shadow:node.querySelector('.card-contact-shadow'), label:node.querySelector(':scope > small'), id:node.dataset.cardId,
  }));
  htmlFrame.request();
}
function drawHTMLCards(sample = tableMotion.snapshot()) {
  if (!state?.trick.length || document.hidden) return;
  const labelOpacity = String(sample.labelOpacity);
  if (htmlLinks && htmlLinks.style.opacity !== labelOpacity) htmlLinks.style.opacity = labelOpacity;
  const webgl = document.body.classList.contains('has-webgl');
  for (const {node,card,shadow,label,id} of htmlCards) {
    if (node.style.getPropertyValue('--played-label-opacity') !== labelOpacity) node.style.setProperty('--played-label-opacity', labelOpacity);
    if (label) {
      if (label.style.opacity !== labelOpacity) label.style.opacity = labelOpacity;
      const visibility = sample.labelOpacity === 0 ? 'hidden' : '';
      if (label.style.visibility !== visibility) label.style.visibility = visibility;
    }
    if (!card) continue;
    const pose = sample.poses.get(id);
    if (!pose) continue;
    const offset = name => parseFloat(node.style.getPropertyValue(name)) || 0;
    const x = offset('--from-x') * (1 - pose.enter) + offset('--winner-dx') * pose.collect;
    const y = offset('--from-y') * (1 - pose.enter) + offset('--winner-dy') * pose.collect - pose.lift;
    const angle = parseFloat(node.style.getPropertyValue('--table-angle')) || 0;
    const transform = `translate(${x}px, ${y}px) perspective(900px) rotateX(32deg) rotateZ(${angle}deg) scale(${pose.scale})`;
    const opacity = String(pose.enter * pose.opacity);
    if(shadow) {
      shadow.style.transform=`translate(${x}px, ${y}px) scale(${pose.scale})`;
      shadow.style.opacity=opacity;
    }
    if(webgl)continue;
    if (card.style.transform !== transform) card.style.transform = transform;
    if (card.style.opacity !== opacity) card.style.opacity = opacity;
  }
}
function updateLayoutMetrics(force = false) {
  const changed=updateTableLayout({state,me,tableMotion,playOrigins:handPlayOrigins,reducedMotion:motionMedia.matches,drawHTMLCards:() => htmlFrame.request(),feltBounds:(width,height,compact)=>tableScene?.feltScreenBounds(width,height,compact),force});
  // Reuse the existing layout scheduler/observer. Details must fit above the
  // actual result dock after rotation, wrapping names or browser chrome changes.
  const protectedNodes = document.querySelectorAll('.own-status,.hand-section,.concealed-hand,.play-confirm,.action-panel:not(.settlement-panel),.settlement-actions');
  const protectedRects = [...protectedNodes].map(node => node.getBoundingClientRect()).filter(rect => rect.width && rect.height);
  const protectedTop = Math.min(window.innerHeight, ...protectedRects.map(rect => rect.top));
  const inset = `${Math.max(12, window.innerHeight - protectedTop + 10)}px`;
  if (document.body.style.getPropertyValue('--ui-overlay-bottom') !== inset) document.body.style.setProperty('--ui-overlay-bottom', inset);
  const chat = $('#room-chat');
  if (chat && !chat.hidden && document.body.dataset.tableLayout === 'strip') {
    const {left, right, top} = chat.getBoundingClientRect();
    const chatBottom = Math.min(window.innerHeight, ...protectedRects
      .filter(rect => rect.left < right && rect.right > left && rect.bottom > top)
      .map(rect => rect.top));
    const clearance = `${Math.max(0, chatBottom - top - 8)}px`;
    if (chat.style.getPropertyValue('--chat-strip-clearance') !== clearance) chat.style.setProperty('--chat-strip-clearance', clearance);
  }
  const dock=$('.settlement-panel');
  if(dock){const top=`${Math.max(0,dock.getBoundingClientRect().top)}px`;if(dock.style.getPropertyValue('--settlement-dock-top')!==top)dock.style.setProperty('--settlement-dock-top',top);}
  return changed;
}
function setupClearUI() {
  const settings = $('#quick-settings');
  if (settings) {
    $('#close-settings').onclick = () => { settings.open = false; settingsOpen = false; settings.querySelector('summary').focus(); };
    settings.ontoggle = () => {
      if (!settings.isConnected) return;
      settingsOpen = settings.open;
      if (settings.open) floatingLayers.closeOthers('settings');
    };
  }
  const settlement = $('.settlement-details');
  if (settlement) settlement.ontoggle = () => { if (settlement.isConnected && settlement.open) floatingLayers.closeOthers('settlement'); };
  updateCountdown();
}
function updateCountdown() {
  if (!state) return;
  const text = (node,value) => { if (node.textContent !== value) node.textContent = value; };
  const retentionTimer = $('#retention-countdown');
  if (retentionTimer) {
    const seconds = Math.max(0, Math.ceil((state.lifecycle.retentionDeadline - Date.now() - serverClockOffset) / 1000));
    text(retentionTimer, seconds ? `剩余 ${Math.floor(seconds / 3600)} 小时 ${Math.floor(seconds % 3600 / 60)} 分 ${seconds % 60} 秒` : '保留期限已到，等待服务器处理');
  }
  const voteTimer = $('#continuation-countdown'); if (voteTimer) text(voteTimer,`${Math.max(0,Math.ceil((state.lifecycle.continuationVote.deadline - Date.now() - serverClockOffset)/1000))} 秒`);
  const review = $('#trick-review-timer');
  if (review) {
    const ms = state.lifecycle?.paused ? state.lifecycle.reviewRemainingMs : state.lifecycle?.nextTrickAt - Date.now() - serverClockOffset;
    text(review,state.lifecycle?.paused ? '已暂停' : `${Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : '…'}s · 下一墩`);
  }
  const timer = $('#turn-countdown');
  if (!timer) return;
  const status = turnStatus(state, { now: Date.now() + serverClockOffset, connected: practice || networkReady });
  const content = `${icon(state.lifecycle?.paused ? 'pause' : state.lifecycle?.reconnecting || !practice && !networkReady ? 'reconnect' : 'clock')}<span>${escape(status.text.replace(' 秒', 's').replace('断线等待 ', '重连 ').replace('连接恢复中', '重连中'))}</span>`;
  if (timer.innerHTML !== content) timer.innerHTML = content;
  timer.title = '每次出牌 45 秒；断线累计最多冻结 20 秒，重连至少保留 10 秒（本次出牌最多补 10 秒）；超时自动合法出牌';
  timer.classList.toggle('urgent', status.urgent);
  const label = status.label ?? status.text;
  if (timer.getAttribute('aria-label') !== label) timer.setAttribute('aria-label', label);
}
function setupGameHUD() {
  const close = $('.close-scores');
  $('#table-menu').onclick = () => { floatingLayers.closeOthers('menu'); menuOpen = !menuOpen; updateFloatingHUD(); };
  $('#close-table-menu').onclick = () => closeTableMenu(true);
  $('#table-scores').onclick = () => { floatingLayers.closeOthers('scores'); scoresOpen = !scoresOpen; scoreSource = null; updateFloatingHUD(); };
  close.onclick = () => closeScores(true);
  document.querySelectorAll('[data-player-details]').forEach(avatar => avatar.onclick = () => {
    floatingLayers.closeOthers('scores');
    scoresOpen = !(scoresOpen && scoreSource === avatar.dataset.playerDetails);
    scoreSource = avatar.dataset.playerDetails; updateFloatingHUD();
    if (scoresOpen && scoreSource) {
      scrollScorePanelToPlayer($('#table-score-panel'), scoreSource);
      close.focus({preventScroll:true});
    }
  });
  const peek = $('#last-trick-toggle'), closePeek = $('#close-last-trick');
  if (peek) {
    peek.onclick = () => {
      floatingLayers.closeOthers('last-trick');
      lastTrickOpen = !lastTrickOpen;
      updateFloatingHUD();
      if (lastTrickOpen) closePeek.focus({preventScroll:true});
    };
    closePeek.onclick = () => closeLastTrick(true);
  }
  updateFloatingHUD();
}
function updateFloatingHUD() { updateUIDraft({menuOpen, scoresOpen, scoreSource, lastTrickOpen}); }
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
  if (!active) { spectatorActivity.querySelector('ol').replaceChildren(); return; }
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
  if (!room || !me) return;
  const saved = practice ? { role: 'practice', room, me, game, identities, collection:practiceCollection, paused:practicePaused, remainingMs:practicePaused ? practiceRemaining : Number.isFinite(game.turnDeadline) ? Math.max(0,game.turnDeadline-Date.now()) : null } : { role: isHost ? 'host' : spectating ? 'spectator' : 'guest', authoritative: true, room, me, state };
  if (practice) savePractice(localStore, {...saved,paused:practicePaused});
  else saveRoomRecovery(localStore,{room,me,token,role:saved.role});
  if (!saveRoomSession(sessionStore, saved)) notify('浏览器存储不可用，刷新后可能无法恢复牌局。');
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
  const previous = transport;
  transport = null;
  clearTimeout(botTimer); clearTimeout(turnTimer);
  previous?.stop();
}

function resetRoomEffects() {
  lastTurnCue = '';
  settlementBoardPeek = false;
  disposeBidControls({ reset: true });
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
  if (practice && keep && game) persistPracticeDeparture();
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
  practiceSaved = readPractice(localStore); handExpanded = false;handCollapsed=false;
  history.replaceState(null, '', location.pathname);
  notify(message); render();
}

function navigateToLobbySafely() {
  if (lobbyNavigationPending) return;
  lobbyNavigationPending = true;
  if (practice && game) persistPracticeDeparture();
  else persistRoom();
  stopRoomTransport();
  networkReady = false;
  location.assign(gameLobbyURL());
}

function roomDepartureText() {
  if (practice) return '这会暂时返回游戏大厅。当前练习会在原浏览器保留 10 分钟，稍后可从游戏首页选择「恢复练习」。要放弃当前练习，请使用「退出房间」。';
  if (spectating) return '这会暂时返回游戏大厅，观战房间继续按原规则保留。稍后可从游戏首页继续或使用原链接回来。要结束本次观战，请使用「退出房间」。';
  return '这会暂时返回游戏大厅。当前房间与座位在保留期内继续保留，稍后可从游戏首页继续或使用原链接回来。要放弃座位，请使用「退出房间」。';
}

function requestLeave(event) {
  const message = practice ? '退出后将清除当前练习的恢复记录。' : spectating ? '退出后将清除此浏览器中的观战恢复入口。' : '退出后将清除此浏览器中的房间恢复入口。';
  openRoomConfirmation('room-exit', '退出房间', message, event.currentTarget, () => {
    leaveRoom('已退出房间。', true, false);
    restoreDialogFocus('#create', '[data-lobby-navigation]');
  });
}

function requestDissolve(event) {
  openRoomConfirmation('dissolve-room', '解散房间', '解散后所有成员会收到通知，旧链接无法恢复。', event.currentTarget, () => {
    if (practice) {
      leaveRoom('练习已解散。', false, false);
      restoreDialogFocus('#create', '[data-lobby-navigation]');
    } else roomControl('dissolve');
  });
}

document.addEventListener('click', event => {
  const control = event.target.closest?.('[data-lobby-navigation]');
  if (!control) return;
  event.preventDefault();
  if (control.disabled || busy && !state) return;
  if (state) {
    openRoomConfirmation('lobby-return', '返回游戏大厅', roomDepartureText(), control, navigateToLobbySafely);
  } else location.assign(gameLobbyURL());
});

function openRoomConfirmation(id, title, message, trigger, confirmAction) {
  if (confirmation) return;
  confirmation = {id, title, message, trigger, confirmAction};
  updateUIDraft({confirmation});
  bindRoomConfirmation();
}

function bindRoomConfirmation() {
  const {id, trigger, confirmAction} = confirmation;
  const close = $(`#close-${id}`), dialog = close.closest('dialog');
  const restore = () => restoreDialogFocus(trigger, trigger.id && `#${trigger.id}`, '#table-menu', '[data-lobby-navigation]');
  close.onclick = $(`#cancel-${id}`).onclick = () => dialog.close();
  dialog.onclose = () => {
    if (!close.isConnected) return;
    confirmation = null;
    updateUIDraft({confirmation});
    restore();
  };
  $(`#confirm-${id}`).onclick = () => {
    if (confirmation?.id !== id) return;
    confirmation = null;
    updateUIDraft({confirmation});
    restore();
    confirmAction();
  };
}

function bindContinuationModal() {
  const close = $('#close-continuation'), resume = $('#continue-resume');
  if (resume) resume.onclick = () => {
    continuationMinimized = false;
    updateUIDraft({continuationMinimized});
    bindContinuationModal();
    updateCountdown();
    layoutSchedule.request({force:true});
  };
  if (!close) return;
  const dialog = close.closest('dialog');
  close.onclick = $('#continue-minimize').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (!close.isConnected) return;
    continuationMinimized = true;
    updateUIDraft({continuationMinimized});
    bindContinuationModal();
    restoreDialogFocus('#continue-resume');
    layoutSchedule.request({force:true});
  };
  if (dialog.open && !dialog.contains(document.activeElement)) restoreDialogFocus('#continue-minimize');
  const yes = $('#continue-yes'), no = $('#continue-no');
  if (yes) yes.onclick = () => roomControl('continuationVote', {accept:true});
  if (no) no.onclick = () => roomControl('continuationVote', {accept:false});
}
function roomControl(type, extra = {}) {
  if (!practice) { if (!networkReady) return notify('连接恢复中，请稍候。'); return transport?.send({type,...extra}); }
  const now = Date.now();
  if (type === 'pause' && !practicePaused) {
    practiceCollection = pausePracticeCollection(syncPracticeCollection(game, practiceCollection, false, now), now);
    practicePaused = true; practiceRemaining = Number.isFinite(game.turnDeadline) ? Math.max(0,game.turnDeadline-now) : null;
    clearTimeout(botTimer); clearTimeout(turnTimer); broadcast();
  } else if (type === 'resume' && practicePaused) {
    practiceCollection = resumePracticeCollection(practiceCollection, now);
    practicePaused = false; if (Number.isFinite(practiceRemaining) && game.phase === 'play') game.turnDeadline = now + practiceRemaining; broadcast();
  }
}
function submitSettlement(type) {
  const context = `${room}:${state.round}:${state.completedTricks}:${state.phase}`;
  if (pendingSettlement?.context === context) return;
  const requestId = uuidV4();
  pendingSettlement = {context,requestId};
  const sent = type === 'confirmResults' ? roomControl(type, {requestId}) : send({type}, requestId);
  if (!sent) pendingSettlement = null;
  render();
}
function decorateHand() {
  const hand = $('.hand');
  if (hand) {
    const cards = [...hand.querySelectorAll('.card')], total = cards.length;
    hand.classList.toggle('large-hand', total > 9 || (matchMedia('(max-width: 580px)').matches && total > 5));
    cards.forEach((card, i) => {
      const offset = i - (total - 1) / 2;
      card.style.setProperty('--fan', `${offset * Math.min(3.2, 25 / Math.max(total,1))}deg`);
      card.style.setProperty('--lift', `${(total > 1 ? offset / ((total - 1) / 2) : 0) ** 2 * 4}px`);
      card.style.setProperty('--order', i);
    });
  }
}
function refreshSelection() {
  hoveredCard = null;
  const hand = $('.hand');
  if (hand) hand.dataset.swipeReady = String(!!selectedCard && !selectionAuto);
  updateUIDraft({selectedCard, hoveredCard, pendingPlay:!!pendingPlay, pendingBid:pendingBid?.value ?? null, pendingTrump:pendingTrump?.suit ?? null, networkReady});
  handMotion.selected = selectedCard; handMotion.layout();
}
function refreshHand({sort = false} = {}) {
  const hand = $('.hand'); if (!hand) return;
  const previous = captureHand(hand);
  if (hand.classList.contains('hand-grid')) gridScroll = hand.scrollTop; else handScroll = hand.scrollLeft;
  updateUIDraft({handExpanded, handCollapsed, handSort, foresightSort, selectedCard});
  document.body.classList.toggle('hand-expanded', handExpanded && !handCollapsed);
  document.body.classList.toggle('hand-collapsed', handCollapsed);
  decorateHand(); handMotion.attach(hand, previous, selectedCard);
  hand.scrollLeft = handExpanded ? 0 : handScroll; hand.scrollTop = handExpanded ? gridScroll : 0;
  refreshSelection(); layoutSchedule.request();
}
function submitPlay(cardId) {
  const card = state?.players.find(p => p.id === me)?.hand?.find(c => c.id === cardId);
  if (pendingPlay || handCollapsed || spectating || !card || (!practice && !networkReady) || playBlockedReason(state, me, card)) return;
  const requestId = uuidV4();
  pendingPlay = { id: cardId, context: pendingContext(), requestId };
  refreshSelection();
  if (!send({ type: 'play', card: cardId }, requestId)) {
    pendingPlay = null;
    refreshSelection();
  }
}

function bindHand() {
  const hand = $('.hand');
  if (hand) {
    hand.scrollLeft = handExpanded ? 0 : handScroll; hand.scrollTop = handExpanded ? gridScroll : 0;
    hand.dataset.swipeReady = String(!!selectedCard && !selectionAuto);
    let start = null, dragged = false;
    hand.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      const card = event.target.closest('[data-card]');
      const swipeCard = quickPlay && event.pointerType === 'touch' && selectedCard && !selectionAuto &&
        !pendingPlay && !handCollapsed && (practice || networkReady) &&
        card?.dataset.card === selectedCard && !playBlockedReason(state, me, { id:selectedCard });
      start = { x:event.clientX, y:event.clientY, pointerId:event.pointerId, selected:swipeCard ? selectedCard : null };
      dragged = false;
      if (swipeCard) {
        try { card?.setPointerCapture?.(event.pointerId); } catch {}
      }
    };
    hand.onpointermove = event => {
      if (start?.pointerId === event.pointerId && isSwipe(start,{x:event.clientX,y:event.clientY})) dragged = true;
    };
    hand.onpointercancel = event => {
      if (start?.pointerId !== event.pointerId) return;
      start = null;
      dragged = true;
    };
    hand.onpointerup = event => {
      if (!start || start.pointerId !== event.pointerId) return;
      const end = { x:event.clientX, y:event.clientY };
      dragged ||= isSwipe(start, end);
      if (quickPlay && event.pointerType === 'touch' && start.selected && !selectionAuto &&
          start.selected === selectedCard && isUpwardPlaySwipe(start, end)) {
        submitPlay(selectedCard);
      }
      start = null;
    };
    hand.onclick = event => {
      const card = event.target.closest('[data-card]');
      if (!card || (event.detail !== 0 && dragged)) { dragged = false; return; }
      if (pendingPlay || handCollapsed) return;
      const id = card.dataset.card;
      if (quickPlay && id === selectedCard && !selectionAuto) submitPlay(id);
      else {
        selectedCard = id;
        selectionAuto = false;
        refreshSelection();
      }
    };
    hand.onscroll = () => { if (handExpanded) gridScroll = hand.scrollTop; else handScroll = hand.scrollLeft; };
  }
  if ($('#hand-expand')) $('#hand-expand').onclick = () => {handCollapsed=false;handExpanded=!handExpanded;refreshHand();};
  if ($('#hand-collapse')) $('#hand-collapse').onclick = () => {
    handCollapsed = !handCollapsed;
    if (handCollapsed) {
      selectedCard = null;
      selectionAuto = false;
    }
    refreshHand();
  };
  if ($('#hand-sort')) $('#hand-sort').onclick = () => {handSort=handSort==='suit' ? 'rank' : 'suit';sessionStore.setItem('wizard-hand-sort',handSort);refreshHand({sort:true});refreshForesightSort();};
  if ($('#foresight-sort')) $('#foresight-sort').onclick = () => {
    foresightSort = (foresightSort || handSort) === 'suit' ? 'rank' : 'suit';
    sessionStore.setItem('wizard-foresight-sort', foresightSort);
    refreshForesightSort();
  };
  const section = $('.hand-section');
  if (section) section.onclick = event => {
    if (event.target.closest('#confirm-play')) submitPlay(selectedCard);
  };
}
function refreshForesightSort() {
  const panel = $('.foresight-hands'), button = $('#foresight-sort');
  if (!panel || !button || !state?.foresightActive) return;
  const mode = foresightSort || handSort, label = mode === 'suit' ? '花色' : '点数';
  setIconButton(button, 'sort', label, `其他玩家手牌按${label}排序，切换为${mode === 'suit' ? '点数' : '花色'}排序`);
  panel.dataset.sort = mode;
  updateUIDraft({foresightSort, handSort});
}
function updateEventEffects(initial = seenEventSeq == null) {
  const seq = state?.eventSeq || 0;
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
  const cue = nextTurnCue(state, me, {connected:practice || networkReady, spectating, initial, lastTurnCue, turnSound});
  if (!cue) return;
  lastTurnCue = cue.key;
  pendingTurnArrival = true;
  if (cue.playSound) void playTurnSound(cue.key, roomEpoch);
}

function showTurnArrival() {
  const target = $('[data-your-turn="true"]');
  if (pendingTurnArrival) {
    turnArrivalAt = performance.now();
    pendingTurnArrival = false;
  }
  if (!target) turnArrivalAt = null;
  if (turnArrivalAt === null || target.classList.contains('turn-arrival')) return;
  const elapsed = performance.now() - turnArrivalAt;
  if (elapsed >= 1200) return;
  // Continue the same pulse if an authoritative frame replaces the action dock.
  target.style.setProperty('--turn-arrival-delay', `${-elapsed}ms`);
  target.classList.add('turn-arrival');
}

async function resumeTurnAudio() {
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio || !turnSound || navigator.userActivation?.hasBeenActive === false) return null;
  try {
    turnAudio ??= new Audio();
    if (turnAudio.state !== 'running') await turnAudio.resume();
    return turnAudio.state === 'running' ? turnAudio : null;
  } catch { return null; }
}

async function playTurnSound(key, epoch) {
  const context = await resumeTurnAudio();
  if (!context || !turnSound || epoch !== roomEpoch || key !== lastTurnCue ||
      !actionableTurn(state, me, {connected:practice || networkReady, spectating})) return;
  try {
    const oscillator = context.createOscillator(), gain = context.createGain(), now = context.currentTime;
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(.035, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + .18);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(now);
    oscillator.stop(now + .18);
  } catch {}
}

for (const event of ['click','keydown']) document.addEventListener(event, input => {
  if (input.isTrusted && turnSound && (practice || state && !spectating) && turnAudio?.state !== 'running') void resumeTurnAudio();
}, true);

function broadcast(socialOnly = false) {
  serverClockOffset = 0;
  const now = Date.now();
  practiceCollection = syncPracticeCollection(game, practiceCollection, practicePaused, now);
  state = viewFor(game, me);
  state.spectatorCount = 0;
  state.lifecycle = {paused:practicePaused,pauseReason:'房主主动暂停',remainingMs:practiceRemaining,retentionMs:PRACTICE_KEEP_MS,
    ...practiceCollectionLifecycle(game.phase, practiceCollection, practicePaused, now)};
  updateEventEffects();
  persistRoom();
  render();
  if (socialOnly || practicePaused) return;
  clearTimeout(turnTimer);
  if (game.phase === 'play' && Number.isFinite(game.turnDeadline)) {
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
  const bot = game.players.find(p => p.bot && p.online && botAction(game, p.id));
  if ((practice || networkReady) && bot) botTimer = setTimeout(() => {
    try { const action = botAction(game, bot.id); if (action) { applyPublicAction(game, bot.id, action); broadcast(); } } catch (e) { notify(e.message); }
  }, 750);
}
function send(action, requestId = null) {
  try { enforceRequest(domestic ? 'cn' : 'global', action); } catch(error) { notify(error.message); return false; }
  if (spectating) { notify('观战中，只能查看公开信息。'); return false; }
  if (!practice && !networkReady) { notify('正在恢复连接，请稍候再操作。'); return false; }
  if (practice && practicePaused && !['chat','rename'].includes(action.type)) { notify('牌局已暂停。'); return false; }
  if (practice) {
    try { applyPublicAction(game, me, action); notify(''); broadcast(['chat', 'rename'].includes(action.type)); return true; } catch (e) { notify(e.message); }
  } else if (transport?.send({ type: 'action', action, ...(requestId ? {requestId} : {}) })) return true;
  else notify('连接已中断，正在自动重连，请稍候再操作。');
  return false;
}
function startPractice() {
  if (!saveName()) return;
  stopRoomTransport(); resetRoomEffects(); clearRoomSession(sessionStore); identities = {};
  spectating = false;
  practice = true; isHost = true; me = uuidV4(); room = '离线练习';
  game = createGame(domestic ? 'cn' : 'global'); addPlayer(game, me, nickname, false, automaticName, domestic ? selectedNicknameId : undefined);
  addPlayer(game, uuidV4(), '', true, true); addPlayer(game, uuidV4(), '', true, true);
  networkReady = true; busy = false; game.options.short = true; practicePaused = false; practiceRemaining = null; practiceCollection = null; pendingSettlement = null; seenEventSeq = null;
  notify(''); broadcast();
}
function launch(host, restored = null, {nameSaved = false} = {}) {
  const watching = !host && restored?.role === 'spectator';
  if (!restored && !watching && !nameSaved && !saveName()) return;
  if (busy) return;
  const input = restored?.room || $('#room-input')?.value;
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
      if (!current()) return;
      networkReady = value === 'connected'; busy = !networkReady || !state;
      if (!networkReady) { selectedCard = null; selectionAuto = false; pendingPlay=pendingBid=pendingTrump=null; seenEventSeq = null; trumpReveal.finish(); scoreBubbles.finish(); }
      notify(networkReady ? '' : '正在恢复连接，同步牌局与计时…'); render();
    },
    onData(msg) {
      if (!current()) return;
      if (msg?.type === 'state' && msg.state?.players) {
        const initial = seenEventSeq == null;
        migrationPending=false;
        me = msg.me || me; isHost = msg.isHost === true; state = msg.state; if (domestic) migrateCNGame(state);
        networkReady = true; busy = false;
        serverClockOffset = Number.isFinite(msg.serverNow) ? msg.serverNow - Date.now() : 0;
        updateEventEffects(initial); persistRoom(); transport.ready(); render();
      }
      if (msg?.type === 'error') {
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
    if (handCollapsed) { handCollapsed = false; refreshHand(); }
    target = $('.hand .card.selected') || $('.hand .card.playable') || $('#confirm-play') || $('.hand');
  } else if (state?.phase === 'bid') {
    target = $('.bid-options .bid:not(:disabled):not([hidden])') || $('.action-panel');
  } else if (state?.phase === 'trump') {
    target = $('.trump-options button:not(:disabled)') || $('.action-panel');
  }
  target?.focus({preventScroll:true});
}

const social = new RoomSocial(send, () => {
  layoutSchedule.request();
}, layer => floatingLayers.closeOthers(layer), returnFromChatToTable);
const detailsLayer = (id, selector) => ({
  id,
  isOpen:() => !!$(selector)?.open,
  contains:event => containsEvent(event, [$(selector)]),
  close:({restoreFocus}) => {
    const details = $(selector);
    if (details) details.open = false;
    if (id === 'settings') settingsOpen = false;
    if (restoreFocus) details?.querySelector(':scope > summary')?.focus({preventScroll:true});
  },
});
const floatingLayers = new FloatingLayers([
  detailsLayer('settings', '#quick-settings'),
  detailsLayer('settlement', '.settlement-details'),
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
const music = new BackgroundMusic();
const directory = new RoomDirectory({
  onJoin(selectedRoom) {
    if (busy || state) return;
    launch(false, { role: 'guest', room: selectedRoom, me: '' });
  },
  onWatch(selectedRoom) {
    if (busy || state) return;
    launch(false, { role: 'spectator', room: selectedRoom, me: '' });
  },
  onRefresh() { presence?.wake(); },
});
const spectatorActivity = document.createElement('section');
spectatorActivity.className = 'spectator-activity'; spectatorActivity.hidden = true;
spectatorActivity.setAttribute('aria-label', '观战公开操作记录');
spectatorActivity.innerHTML = '<h2>公开操作</h2><ol aria-live="polite" aria-relevant="additions"></ol>';
document.body.append(spectatorActivity);
let presence;
setInterval(updateCountdown, 250);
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
startPresence();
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
  } else launch(saved.role === 'host', saved);
}
window.addEventListener('pagehide', () => {
  disposeBidControls();
  renderedTableKey = null;
  if (!lobbyNavigationPending) {
    if (practice && game) persistPracticeDeparture();
    else persistRoom();
    stopRoomTransport();
  }
  networkReady = false; busy = false;
  presence?.stop();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) { startPresence(); restoreRoom(readRoomSession(sessionStore)); }
});
window.addEventListener('resize', () => {
  trumpReveal.finish();
  refreshHandOnLayout = true;
  layoutSchedule.request(); htmlFrame.request();
});
// Keyboard/pinch changes may resize only the visual viewport. Settle the
// presentation instead of leaving a formerly full-height card clipped.
for (const event of ['resize','scroll']) window.visualViewport?.addEventListener(event, () => {
  trumpReveal.finish(); htmlFrame.request();
});
for (const query of ['(max-width:380px)','(max-width:850px)']) matchMedia(query).addEventListener('change', () => layoutSchedule.request());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { layoutSchedule.request(); htmlFrame.request(); tableScene?.requestDraw(); }
});
window.addEventListener('offline',()=>{
  if(!practice) {networkReady=false;pendingPlay=pendingBid=pendingTrump=null;selectedCard=null;selectionAuto=false;seenEventSeq=null;trumpReveal.finish();transport?.wake();if(state){notify('网络已断开，正在恢复连接…');render();}}
  presence?.wake();
});
window.addEventListener('online', () => { transport?.wake(); presence?.wake(); });
restoreRoom(watchFromURL && initialCode?.backendId === backendId() && savedSession?.role !== 'host'
  ? (savedSession?.role === 'spectator' ? savedSession : { role: 'spectator', room: initialCode.room, me: '' })
  : savedSession);

document.addEventListener('click', event => {
  const trigger = event.target.closest?.('[data-safety-notice]');
  if (trigger) showSafetyNotice(room, trigger);
});
