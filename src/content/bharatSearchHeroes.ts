import { homeHeroWords } from '../lib/publicHeroRotation.ts';
export const BHARAT_SEARCH_HEROES = {
  "indices": { frame: "Explore Bharat’s", words: homeHeroWords(["Markets","Equities","Sectors","Listings"]), sub: "Discover financial markets, listed companies and public disclosures." },
  "economy": { frame: "Understand Bharat’s", words: homeHeroWords(["Growth","Prices","Trade","Finances"]), sub: "Explore economic indicators, monetary policy and public finances." },
  "jan-suvidha": { frame: "Discover public", words: homeHeroWords(["Services","Documents","Facilities","Resources"]), sub: "Explore government information and citizen services across Bharat." },
  "registry": { frame: "Explore public", words: homeHeroWords(["Records","Registers","Entities","Licences"]), sub: "Discover authorized business, institutional and professional information." },
  "yojana": { frame: "Discover public", words: homeHeroWords(["Schemes","Benefits","Grants","Support"]), sub: "Explore government programmes, benefits and eligibility requirements." },
  "intellect": { frame: "Discover Bharat’s", words: homeHeroWords(["Patents","Designs","Trademarks","Copyrights"]), sub: "Explore intellectual property, innovation and published records." },
  "geography": { frame: "Explore Bharat’s", words: homeHeroWords(["Regions","Districts","Communities","Governance"]), sub: "Discover places, population, representatives and public administration." },
  "statistics": { frame: "Understand Bharat through", words: homeHeroWords(["Data","Trends","Surveys","Indicators"]), sub: "Explore national and regional statistics through authoritative datasets." },
};
export type BharatHeroPage = keyof typeof BHARAT_SEARCH_HEROES;
