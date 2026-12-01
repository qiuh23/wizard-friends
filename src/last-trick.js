import { leadSuit, winner, SUITS } from './game.js';
import { shortSeatName } from './table-layout.js';
import { seatColor, winnerReason } from './table-summary.js';

export function parseLastTrick(state, me = '') {
  if (!state || !Number.isInteger(state.completedTricks) || state.completedTricks < 1 || !state.players?.length) return null;
  const trickNumber = state.completedTricks, count = state.players.length;
  const deckMode = state.options?.deckMode ?? 'standard';
  const roundEvents = (state.events ?? []).filter(event => event.round === state.round);
  const valid = play => Number.isInteger(play?.player) && !!state.players[play.player] &&
    (['wizard', 'jester'].includes(play.card?.kind) || (play.card?.kind === 'number' &&
      SUITS.includes(play.card.suit) && Number.isInteger(play.card.rank)));
  /** @type {{player: number, card: import('./ui/types').CardView}[]} */
  let rawPlays = roundEvents.filter(e => e.type === 'play' && e.trick === trickNumber && valid(e))
    .sort((a, b) => a.seq - b.seq);
  if (rawPlays.length < count) {
    const ledger = (state.playedCards ?? []).slice((trickNumber - 1) * count, trickNumber * count).filter(valid);
    if (ledger.length) {
      // The round ledger retains the play order when earlier events roll off.
      // Replace matching seats with their preferred event without moving them.
      const bySeat = new Map(ledger.map(play => [play.player, play]));
      for (const play of rawPlays) bySeat.set(play.player, play);
      rawPlays = [...bySeat.values()];
    }
  }
  if (!rawPlays.length) return null;
  const end = roundEvents.find(e => e.type === 'trickEnd' && (e.completedTricks ?? e.trick) === trickNumber);
  const winnerIndex = Number.isInteger(end?.winner) && state.players[end.winner] ? end.winner : winner(rawPlays, state.trump, deckMode);
  return {
    round: state.round, trickNumber, trump: state.trump ?? null, leadSuit: leadSuit(rawPlays, deckMode),
    deckMode, winnerIndex, winnerName: state.players[winnerIndex].name, reason: winnerReason(rawPlays, state.trump, deckMode),
    plays: rawPlays.map(({ player, card }, i) => {
      const seat = state.players[player];
      return { order: i + 1, player, playerId: seat.id, playerName: seat.name,
        shortName: shortSeatName(seat.name, player, seat.id === me), color: seatColor(player), card,
        isLead: i === 0, isWinner: player === winnerIndex };
    }),
  };
}
