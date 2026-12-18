import { deck, monoDeck } from '../game.js';
import { Icon } from './primitives';
import { shortCard, suitName } from '../table-summary.js';
import type { CardView, GameView, Suit } from './types';

const suits: Suit[] = ['red', 'blue', 'green', 'yellow'];
const standard = deck() as CardView[];
const packs = new Map(suits.map(suit => [suit, monoDeck(suit) as CardView[]]));

function publicPacks(state: GameView) {
  if (state.options?.deckMode !== 'mono') return [standard];
  return state.players.map((player, i) => packs.get(player.monoSuit ?? suits[i])!);
}

export function remainingDeckCount(state: GameView) {
  const total = publicPacks(state).reduce((size, pack) => size + pack.length, 0);
  return Math.max(0, total - state.players.length * state.cardsPerRound - Number(!!state.reveal));
}

export function cardMatrix(state: GameView) {
  const catalog = publicPacks(state).flat();
  const owners = new Map<string, string>();
  const seen = new Set<string>();
  if (state.reveal?.id) seen.add(state.reveal.id);
  for (const { player, card } of [...(state.playedCards ?? []), ...(state.trick ?? [])]) {
    if (!card.id) continue;
    seen.add(card.id);
    owners.set(card.id, state.players[player]?.id);
  }
  const groups = [...suits, 'wizard', 'jester'] as const;
  const rows = groups.map(group => ({
    group, cards: catalog.filter(c => (c.suit ?? c.kind) === group).map(card => ({
      card, played: seen.has(card.id!), owner: owners.get(card.id!),
    })),
  })).filter(row => row.cards.length);
  return { rows, seen: seen.size, total: catalog.length, empty: !owners.size };
}

export function CardMatrix({ state, focus, detailed = false }: {
  state: GameView; focus: string | null; detailed?: boolean;
}) {
  const { rows, seen, total, empty } = cardMatrix(state);
  const names = new Map(state.players.map(p => [p.id, p.name]));
  return <section className="card-matrix" aria-label="已出牌矩阵">
    <header><strong>本轮已现牌 {seen} / {total}</strong>{state.reveal && <span>含翻牌</span>}</header>
    {empty && <p className="matrix-empty">本轮尚未出牌</p>}
    {rows.map(({ group, cards }) => {
      const special = group === 'wizard' || group === 'jester';
      return <div className="matrix-row" data-suit={group} key={group}>
        <span className="matrix-suit">{special ? group === 'wizard' ? '巫' : '丑' :
          <><Icon name={group}/>{suitName(group)}</>}</span>
        {cards.map(({ card, played, owner }) => {
          const label = shortCard(card) + (owner ? ` · ${names.get(owner)} 已出` : played ? ' · 翻牌' : ' · 未现');
          return <span key={card.id} data-matrix-id={card.id} title={label} aria-label={label} role="img"
            className={`matrix-card-tile${played ? ' is-played' : ''}${owner && owner === focus ? ' is-focused' : ''}`}>
            {card.rank ?? (group === 'wizard' ? 'W' : 'J')}
          </span>;
        })}
        {detailed && <span className="matrix-tally">{cards.filter(c => c.played).length}/{cards.length}</span>}
      </div>;
    })}
    {detailed && <footer>折角表示已现牌{focus && ' · 金框标出所选玩家的出牌'}</footer>}
  </section>;
}
