export function actionableTurn(state, me, {connected, spectating}) {
  if (!state || !connected || spectating || !me) return false;
  const life = state.lifecycle;
  if (life?.paused || life?.reconnecting || life?.continuationVote) return false;
  if (state.phase === 'bid') return state.canBid && state.bids.length > 0 && state.players.some(player => player.id === me && player.online);
  const player = state.players[state.turn];
  if (player?.id !== me || !player.online) return false;
  return state.phase === 'trump' || (state.phase === 'play' && state.legal.length > 0);
}

export function nextTurnCue(state, me, {connected, spectating, initial, lastTurnCue, turnSound}) {
  if (initial || !actionableTurn(state, me, {connected, spectating})) return null;
  const key = `${state.round}:${state.completedTricks}:${state.phase}:${state.turn}`;
  return key === lastTurnCue ? null : {key, playSound:turnSound};
}
