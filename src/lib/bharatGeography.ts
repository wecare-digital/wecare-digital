import geography from '../content/bharatStates.json' with { type: 'json' };
export const BHARAT_STATES = geography.states;
export type BharatState = typeof BHARAT_STATES[number];
export const BHARAT_NATIONAL_POPULATION = geography.nationalPopulation;
export const BHARAT_POPULATION_YEAR = geography.referenceYear;
export const BHARAT_LOCATION_PAGES = ['economy','jan-suvidha','registry','yojana','intellect','geography','statistics'] as const;
export function readBharatState(search:string):string {
  const values=new URLSearchParams(search).getAll('state');
  return values.length===1 && BHARAT_STATES.some(s=>s.id===values[0]) ? values[0] : '';
}
export function findBharatState(query:string):BharatState|undefined {
  const key=query.trim().toLocaleLowerCase();
  return key ? BHARAT_STATES.find(state=>[state.name,...state.aliases].some(name=>name.toLocaleLowerCase()===key)) : undefined;
}
export function supportsBharatState(page:string):boolean { return BHARAT_LOCATION_PAGES.some(id=>id===page); }
