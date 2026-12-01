// Derive waiting state from the public projection, including spectators.
// bidSubmitted is deliberately independent of hidden bid values.
export function bidStatus(state, playerId, {connected=true}={}) {
  if(state?.phase!=='bid')return '';
  const player=state.players.find(p=>p.id===playerId);
  if(!player)return '';
  if(player.bidSubmitted || Number.isInteger(player.bid))return 'submitted';
  const active=(state.options?.predictionMode ?? 'public')!=='public' || state.players[state.turn]?.id===playerId;
  if(!active)return '';
  return connected && !state.lifecycle?.paused && !state.lifecycle?.reconnecting && !state.lifecycle?.continuationVote ? 'waiting' : 'held';
}
export function bidPrompt(state, playerId) {
  if(state.canBid)return '请预测';
  const pending=state.players.filter(p=>bidStatus(state,p.id)==='waiting' || bidStatus(state,p.id)==='held');
  if((state.options?.predictionMode ?? 'public')!=='public')return pending.length ? '等待尚未提交的玩家预测' : '预测已提交';
  return pending[0] ? `等待 ${pending[0].name} 预测` : '等待预测';
}

export function forbiddenBid(state) {
  if (state?.phase !== 'bid' || !state.options?.strict || !state.canBid ||
      (state.options?.predictionMode ?? 'public') !== 'public') return null;
  if (state.players.filter(player => !Number.isInteger(player.bid)).length !== 1) return null;
  const size = state.cardsPerRound ?? state.round;
  const sum = state.players.reduce((total, player) => total + (Number.isInteger(player.bid) ? player.bid : 0), 0);
  const banned = size - sum;
  return banned >= 0 && banned <= size && !state.bids.includes(banned) ? banned : null;
}

export function bidSummary(state) {
  const size = state.cardsPerRound ?? state.round;
  const mode = state.options?.predictionMode ?? 'public';
  const totalPlayers = state.players.length;
  const submittedCount = state.players.filter(p => p.bidSubmitted || (mode === 'public' && Number.isInteger(p.bid))).length;
  const base = { mode, submittedCount, totalPlayers, cardsPerRound: size };
  if (mode !== 'public') return {
    ...base, public: false, label: `已提交 ${submittedCount} / ${totalPlayers} 人`,
    deltaText: '', tone: 'secret', ratio: totalPlayers ? submittedCount / totalPlayers : 0,
    forbidden: null, forbiddenText: '',
  };
  const predicted = state.players.reduce((s, p) => s + (Number.isInteger(p.bid) ? p.bid : 0), 0);
  const diff = predicted - size;
  const forbidden = forbiddenBid(state);
  return {
    ...base, public: true, predicted, diff, label: `已预测 ${predicted} / 本轮 ${size} 墩`,
    tone: diff < 0 ? 'under' : diff === 0 ? 'exact' : 'over',
    deltaText: diff < 0 ? `还差 ${-diff}` : diff === 0 ? '正好持平' : `已超叫 +${diff}`,
    ratio: size > 0 ? Math.min(1, predicted / size) : 0, forbidden,
    forbiddenText: forbidden !== null ? `不可选 ${forbidden}：加减预估总和不能等于 ${size}` : '',
  };
}

export function suitHandCounts(state, playerId) {
  if (state?.foresightActive) return null;
  const hand = state?.players?.find(p => p.id === playerId)?.hand;
  if (!Array.isArray(hand)) return null;
  const counts = { blue: 0, red: 0, green: 0, yellow: 0 };
  for (const card of hand) if (card.kind === 'number' && Object.hasOwn(counts, card.suit)) counts[card.suit]++;
  return counts;
}
