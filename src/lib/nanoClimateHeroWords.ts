import { homeHeroWords } from './publicHeroRotation.ts';

// A fixed list: the page has no Air/Weather mode, so the hero rotates through every capability cue.
// Pollen is added here only when its data is wired.
export function nanoClimateHeroWords() {
  return homeHeroWords( [ 'Air', 'Weather', 'Forecast', 'History', 'Daylight' ] );
}
