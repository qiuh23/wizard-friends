/** UI contracts contain only the current identity's permitted projection.
 * Authority state, credentials, the deck and random stream never cross here. */
export type Suit = 'blue' | 'red' | 'green' | 'yellow';
export interface CardView { id?: string; kind: 'number' | 'wizard' | 'jester'; suit?: Suit; rank?: number }
export interface PlayerView {
  id: string; name: string; online: boolean; bot: boolean; botDifficulty?: string;
  monoSuit?: Suit; nicknameId?: string; nicknameBadge?: number; automaticName?: boolean;
  score: number; matchWins?: number; won: number; bid: number | null;
  bidSubmitted: boolean; count: number; hand?: CardView[];
}
export interface RuleOptions {
  deckMode: 'standard' | 'mono'; predictionMode: 'public' | 'hidden' | 'secret';
  strict: boolean; foresight: boolean; short: boolean; turnSeconds: number;
}
export interface RoundResult { id: string; bid: number | null; won: number; delta: number; total: number; bidSubmitted?: boolean }
export interface GameView {
  phase: 'lobby' | 'rules' | 'trump' | 'bid' | 'play' | 'trickEnd' | 'roundEnd' | 'finished';
  players: PlayerView[]; options: RuleOptions; round: number; maxRounds: number;
  cardsPerRound: number; completedTricks: number; dealer: number; turn: number; lastWinner: number;
  trump: Suit | null; reveal: CardView | null; legal: string[]; canBid: boolean; bids: number[];
  foresightActive: boolean; spectatorCount?: number; turnDeadline?: number | null;
  trick: {player: number; card: CardView}[];
  playedCards?: {player: number; card: CardView}[];
  eventSeq?: number;
  events?: {seq: number; time: number; player?: number; winner?: number; card?: CardView; type: string; round: number; trick?: number; completedTricks?: number}[];
  history: {round: number; cardsPerRound?: number; result: RoundResult[]}[];
  log: string[]; publicEvents?: {seq: number; text: string}[];
  lifecycle?: {
    paused?: boolean; pauseReason?: string; hostOffline?: boolean; closeAfterRound?: boolean;
    remainingMs?: number | null; reconnectPlayerId?: string | null; reconnectUntil?: number | null; reconnectRemainingMs?: number | null;
    disconnectIntervention?: {phase: string; playerIds: string[]} | null;
    reconnecting?: boolean; retentionDeadline?: number; resultsDeadline?: number | null; resultsConfirmed?: string[];
    collectionAt?: number | null; collectionRemainingMs?: number | null; reviewRemainingMs?: number | null; nextTrickAt?: number | null;
    continuationVote?: { accepted: string[]; voters: string[]; deadline: number };
  };
}
export type ScoreTab = 'ranking' | 'matrix' | 'history' | 'log';
export type HandSort = 'suit' | 'rank';
export type LobbyPanel = 'players' | 'rules';
export interface UIActions {
  changeNickname(value: string): void;
  randomNickname(): void;
  createRoom(): void;
  openJoin(): void;
  closeJoin(): void;
  changeRoomCode(value: string): void;
  submitJoin(code: string, nickname?: string): void;
  invalidNickname(): void;
  cancelConnect(): void;
  startPractice(): void;
  changePracticeSeconds(value: number): void;
  resolveDisconnected(): void;
  resumePractice(): void;
  returnToRoom(index: number): void;
  returnToLobby(trigger: HTMLElement): void;
  showSafetyNotice(trigger: HTMLElement): void;
  selectLobbyPanel(panel: LobbyPanel): void;
  configureRules<K extends keyof RuleOptions>(key: K, value: RuleOptions[K]): void;
  startGame(): void;
  changeBotDifficulty(value: string): void;
  addBot(fill: boolean): void;
  removePlayer(id: string, trigger: HTMLElement): void;
  invite(trigger: HTMLElement): void;
  copyRoomCode(trigger: HTMLElement): void;
  leave(trigger: HTMLElement): void;
  dissolve(trigger: HTMLElement): void;
  togglePause(): void;
  closeConfirmation(): void;
  confirmRoomAction(): void;
  openRules(trigger: HTMLElement): void;
  closeRules(): void;
  minimizeContinuation(): void;
  resumeContinuation(): void;
  voteContinuation(accept: boolean): void;
  toggleGraphics(): void;
  toggleHomeStageMode(): void;
  toggleTrumpMotion(): void;
  toggleQuickPlay(): void;
  toggleTurnSound(event: { isTrusted: boolean }): void;
  changeSettings(open: boolean): void;
  toggleTableMenu(): void;
  closeTableMenu(): void;
  focusScorePlayer(id: string): void;
  selectScoreTab(tab: ScoreTab): void;
  toggleScores(): void;
  closeScores(): void;
  showPlayerDetails(id: string): void;
  toggleLastTrick(): void;
  closeLastTrick(): void;
  submitBid(value: number): void;
  submitTrump(suit: Suit): void;
  selectHandCard(id: string): void;
  submitPlay(id: string): void;
  inspectHandCard(id: string | null): void;
  handTransitionEnd(): void;
  scrollHand(hand: HTMLDivElement): void;
  toggleHandExpanded(): void;
  setHandPeekOpen(open: boolean): void;
  toggleHandSort(): void;
  toggleForesightSort(): void;
  toggleSettlementPeek(): void;
  submitSettlement(type: 'confirmResults' | 'rematch' | 'next'): void;
}
export interface UIModel {
  state: GameView | null; me: string; domestic: boolean; practice: boolean; spectating: boolean;
  isHost: boolean; networkReady: boolean; room: string; publicCode: string; invitation: string; lobbyURL: string;
  nickname: string; busy: boolean; joinOpen: boolean; joinNeedsNickname: boolean; joinDraft: string | null; roomInput: string;
  returnRooms: {room: string; role: string}[]; practiceSaved: boolean;
  lobbyPanel: LobbyPanel; preferredBotDifficulty: string; practiceSeconds: number; status: string;
  selectedCard: string | null; hoveredCard: string | null; handExpanded: boolean; handPeekOpen: boolean;
  graphicsTier?: 'standard-3d' | 'smooth-3d' | 'pure-2d';
  sceneFailed?: boolean;
  pendingBid: number | null; pendingTrump: Suit | null; quickPlay: boolean; lastTrickOpen: boolean;
  handSort: HandSort; foresightSort: HandSort | null; pendingPlay: boolean; pendingSettlement: boolean; settlementBoardPeek: boolean;
  feedback?: import('./feedback-events').Feedback;
  scoreTab: ScoreTab; disconnected?: boolean; serverClockOffset?: number;
  scoresOpen: boolean; menuOpen: boolean; scoreSource: string | null; settingsOpen: boolean; rulesOpen: boolean;
  confirmation?: {id: string; title: string; message: string} | null; continuationMinimized: boolean;
  /** Legacy UI field for the independent table SFX switch. */
  turnSound: boolean;
  actions?: UIActions;
  roomEpoch?: number;
  ruleDraft?: RuleOptions | null;
  selectionAuto?: boolean;
  cardTiming: (id?: string) => {enterMs: number; collectMs: number | null};
}
export type RoomModel = UIModel & {state: GameView};
