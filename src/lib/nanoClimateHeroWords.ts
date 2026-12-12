import { homeHeroWords } from './publicHeroRotation.ts';

// A fixed list: the page has no Air/Weather mode, so the hero rotates through every capability cue.
// Pollen is not a hero word: coverage is by country and unverified for India, so it is not promised here.
export function nanoClimateHeroWords() {
  return homeHeroWords( [ 'Air', 'Weather', 'Forecast', 'History', 'Daylight' ] );
}
