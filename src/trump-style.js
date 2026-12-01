export const TRUMP_COLORS = { blue: '#7ab6e6', red: '#e07368', green: '#7ec498', yellow: '#ecc66c', none: '#f5efe2' };
export const SPECIAL_CARD_COLORS = { wizard: TRUMP_COLORS.yellow, jester: '#c8aef0' };
export function trumpStyle(state) {
  const suit = Object.hasOwn(TRUMP_COLORS, state.trump) ? state.trump : 'none';
  return { suit, color: TRUMP_COLORS[suit], pending: state.phase === 'trump' };
}
