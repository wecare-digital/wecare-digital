import { homeHeroWords } from './publicHeroRotation.ts';

// Keep the selected mode first, followed by the three existing capability cues.
// Conditions are represented by the selected mode; their data and UI stay intact.
export function nanoClimateHeroWords( mode: 'air' | 'weather' ) {
  return homeHeroWords( [mode === 'air' ? 'Air' : 'Weather', 'Forecast', 'History', 'Daylight'] );
}
