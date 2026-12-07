/** Shared interval for all continuous public headline rotations. */
export const HERO_ROTATION_INTERVAL_MS = 2400;

/** Own exactly one clock. Suspended timers never replay missed ticks. */
export function createHeroRotationClock (
  start: ( tick: () => void, intervalMs: number ) => number,
  clear: ( timer: number ) => void,
  tick: () => void,
) {
  let timer: number | undefined;
  const stop = () => {
    if ( timer === undefined ) return;
    clear( timer );
    timer = undefined;
  };
  return {
    sync ( enabled: boolean ) {
      if ( !enabled ) { stop(); return; }
      if ( timer === undefined ) timer = start( tick, HERO_ROTATION_INTERVAL_MS );
    },
    stop,
  };
}

// Home is the sole palette authority for every rotating public headline.
const HOME_HERO_PALETTE = [
  { tint: '#fef3c7', dot: '#f0a818' },
  { tint: '#ede9fe', dot: '#9849e8' },
  { tint: '#e0f7c8', dot: '#3da35a' },
  { tint: '#dbeafe', dot: '#2563eb' },
] as const;

type PaintedWord = { word: string; tint: string; dot: string };

export function homeHeroWords( labels: readonly [string, string, string, string] ): PaintedWord[] {
  return labels.map( ( word, index ) => ( { word, ...HOME_HERO_PALETTE[index] } ) );
}

/** Apply the shared sequence at the actual render boundary. Legacy callers
 * may still supply local tints; their words and static state stay intact. */
export function heroWordAt( words: readonly PaintedWord[], index: number ): PaintedWord | undefined {
  const word = words[index];
  if ( !word || words.length <= 1 ) return word;
  return { ...word, ...HOME_HERO_PALETTE[index % HOME_HERO_PALETTE.length] };
}

/** The shop and blog share the same five card fills and matching accents. */
const SHELF_CARD_ACCENTS = [ '#f8d477', '#d8b8f7', '#acdf9e', '#93c5fd' ] as const;
export const PUBLIC_SHELF_CARD_PALETTE = [
  ...homeHeroWords( ['amber', 'purple', 'green', 'royal blue'] ).map( ( { tint }, index ) => ( { fill: tint, accent: SHELF_CARD_ACCENTS[index] } ) ),
  { fill: 'var(--public-home-surface)', accent: 'var(--public-brand-lime)' },
];
