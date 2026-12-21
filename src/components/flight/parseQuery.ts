/**
 * Rule-based parser for the one-sentence flight search box.
 *
 * Pure: no React, no network, no AI. It turns free text such as
 * "Delhi to Mumbai 3 Feb then Goa 7 Feb, 2 adults, business" into the fields
 * of the flight search form. `from` and `to` are the raw place words as typed;
 * the page resolves them to airports through its own typeahead.
 *
 * Deliberately avoids regex lookbehind and named groups so it parses on older
 * Safari versions.
 */

export interface ParsedFlightQuery {
  trip: 'oneway' | 'return' | 'multi';
  legs: { from: string; to: string; date: string /* YYYY-MM-DD or '' */ }[];
  returnDate: string;
  adults?: number;
  children?: number;
  infants?: number;
  cabin?: 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';
  nonstop?: boolean;
  /** Departure windows named in the sentence ("morning", "red-eye"). Applied as filters, not search fields. */
  times?: Array<'morning' | 'afternoon' | 'evening' | 'night'>;
  /** Marketing-airline codes named in the sentence ("IndiGo", "Air India"). Applied as a filter. */
  airlines?: string[];
  /** Price cap from "under 5000" / "below 8k"; applied as a filter in the search currency. */
  maxPrice?: number;
  currency?: string;
  /** Human labels of what is still needed, e.g. 'From', 'To', 'Depart date'. */
  missing: string[];
}

const MAX_LEGS = 6;
/** Airlines people name in a sentence, with the marketing code the fare filter uses. */
const AIRLINE_WORDS: [RegExp, string][] = [
  [/\bair[\s-]?india[\s-]+express\b/gi, 'IX'], [/\bair[\s-]?india\b/gi, 'AI'], [/\bindigo\b/gi, '6E'], [/\bvistara\b/gi, 'UK'],
  [/\bspice[\s-]?jet\b/gi, 'SG'], [/\bakasa(?:[\s-]+air)?\b/gi, 'QP'], [/\bemirates\b/gi, 'EK'], [/\bqatar(?:[\s-]+airways)?\b/gi, 'QR'],
  [/\betihad\b/gi, 'EY'], [/\bsingapore[\s-]+airlines\b/gi, 'SQ'], [/\blufthansa\b/gi, 'LH'], [/\bbritish[\s-]+airways\b/gi, 'BA'],
  [/\bturkish[\s-]+airlines\b/gi, 'TK'], [/\bthai[\s-]+airways\b/gi, 'TG'],
];
const MAX_PAX = 9;

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

interface YMD {
  y: number;
  m: number; // 1-12
  d: number;
  /** True when the user gave no year, so the year may be bumped for ordering. */
  yearless: boolean;
}

interface DateHit {
  start: number;
  end: number;
  ymd: YMD | null; // null: looked like a date but is invalid; consumed and ignored
}

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

const fmt = (t: YMD): string => `${String(t.y).padStart(4, '0')}-${pad2(t.m)}-${pad2(t.d)}`;

const isValidYMD = (y: number, m: number, d: number): boolean => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(2000, 0, 1);
  dt.setFullYear(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

const cmpYMD = (a: YMD, b: YMD): number => a.y - b.y || a.m - b.m || a.d - b.d;

const addDays = (base: YMD, n: number): YMD => {
  const dt = new Date(base.y, base.m - 1, base.d + n); // local midnight, no UTC conversion
  return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate(), yearless: false };
};

const dayOfWeek = (t: YMD): number => new Date(t.y, t.m - 1, t.d).getDay();

/** First valid occurrence of month/day on or after `floor`. */
const nextOccurrence = (m: number, d: number, floor: YMD): YMD | null => {
  for (let y = floor.y; y <= floor.y + 8; y += 1) {
    if (isValidYMD(y, m, d)) {
      const cand: YMD = { y, m, d, yearless: true };
      if (cmpYMD(cand, floor) >= 0) return cand;
    }
  }
  return null;
};

const MONTHS_RE =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthNo = (s: string): number => MONTH_KEYS.indexOf(s.slice(0, 3).toLowerCase()) + 1;

const NUM_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const NUM_WORDS_RE = 'one|two|three|four|five|six|seven|eight|nine|ten';
const toNum = (s: string): number => {
  const l = s.toLowerCase();
  return /^\d+$/.test(l) ? parseInt(l, 10) : NUM_WORDS[l] ?? 0;
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const weekdayNo = (s: string): number => {
  const k = s.slice(0, 3).toLowerCase();
  return WEEKDAYS.findIndex((w) => w.startsWith(k));
};

interface DatePattern {
  re: RegExp;
  fn: (m: RegExpExecArray, today: YMD) => YMD | null;
}

const yearless = (m: number, d: number, today: YMD): YMD | null => nextOccurrence(m, d, today);

const buildDatePatterns = (): DatePattern[] => [
  // 2027-01-28
  {
    re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g,
    fn: (m) => {
      const y = +m[1];
      const mo = +m[2];
      const d = +m[3];
      return isValidYMD(y, mo, d) ? { y, m: mo, d, yearless: false } : null;
    },
  },
  // 28/01, 28.01, 28/01/2027, 28/01/27 (day first), and 28-01-2027
  {
    re: /\b(\d{1,2})(?:[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?|-(\d{1,2})-(\d{4}|\d{2}))\b/g,
    fn: (m, today) => {
      let d = +m[1];
      let mo = +(m[2] ?? m[4]);
      const yStr = m[3] ?? m[5];
      if (mo > 12 && d <= 12) [d, mo] = [mo, d];
      if (yStr) {
        const y = yStr.length === 2 ? 2000 + +yStr : +yStr;
        return isValidYMD(y, mo, d) ? { y, m: mo, d, yearless: false } : null;
      }
      return yearless(mo, d, today);
    },
  },
  // 28 Jan, 28th January, 28th of January 2027
  {
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${MONTHS_RE})\\b\\.?(?:,?\\s*(\\d{4})\\b)?`, 'gi'),
    fn: (m, today) => {
      const d = +m[1];
      const mo = monthNo(m[2]);
      if (m[3]) {
        const y = +m[3];
        return isValidYMD(y, mo, d) ? { y, m: mo, d, yearless: false } : null;
      }
      return yearless(mo, d, today);
    },
  },
  // Jan 28, January 28th, Jan 28 2027
  {
    re: new RegExp(`\\b(${MONTHS_RE})\\b\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*[/:]\\d)(?:,?\\s*(\\d{4})\\b)?`, 'gi'),
    fn: (m, today) => {
      const mo = monthNo(m[1]);
      const d = +m[2];
      if (m[3]) {
        const y = +m[3];
        return isValidYMD(y, mo, d) ? { y, m: mo, d, yearless: false } : null;
      }
      return yearless(mo, d, today);
    },
  },
  // day after tomorrow
  {
    re: /\b(?:day\s+after\s+(?:tomorrow|tmrw|tmr)|overmorrow|parso(?:n)?)\b/gi,
    fn: (_m, today) => addDays(today, 2),
  },
  // tomorrow / kal
  {
    re: /\b(?:tomorrow|tomorow|tommorow|tommorrow|tmrw|tmr|kal)\b/gi,
    fn: (_m, today) => addDays(today, 1),
  },
  // today
  {
    re: /\b(?:today|2day|tonight|aaj)\b/gi,
    fn: (_m, today) => addDays(today, 0),
  },
  // next Friday, this Sunday, Friday
  {
    re: /\b(?:(next|this|coming|upcoming)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
    fn: (m, today) => weekdayDate(m[1], m[2], today),
  },
  // next fri, this sun, on sat (abbreviations need a prefix so place codes are safe)
  {
    re: /\b(next|this|coming|upcoming|on)\s+(mon|tues?|wed|thur?s?|fri|sat|sun)\b\.?/gi,
    fn: (m, today) => weekdayDate(m[1], m[2], today),
  },
  // next week -> next Monday
  {
    re: /\bnext\s+week\b(?!\s*-?\s*end)/gi,
    fn: (_m, today) => {
      const n = (1 - dayOfWeek(today) + 7) % 7 || 7;
      return addDays(today, n);
    },
  },
  // weekend / this weekend / next weekend -> Saturday
  {
    re: /\b(?:(next|this|coming|upcoming)\s+)?week-?end\b/gi,
    fn: (m, today) => {
      const mod = (m[1] ?? '').toLowerCase();
      if (mod === 'next') {
        const nextMonday = (1 - dayOfWeek(today) + 7) % 7 || 7;
        return addDays(today, nextMonday + 5);
      }
      return addDays(today, (6 - dayOfWeek(today) + 7) % 7);
    },
  },
  // in 5 days, in 2 weeks, in a week
  {
    re: new RegExp(`\\bin\\s+(\\d{1,3}|an?|${NUM_WORDS_RE})\\s+(day|days|week|weeks)\\b`, 'gi'),
    fn: (m, today) => {
      const n = toNum(m[1]);
      return n > 0 ? addDays(today, /^w/i.test(m[2]) ? n * 7 : n) : null;
    },
  },
  // 5 days later, 2 weeks from now
  {
    re: new RegExp(`\\b(\\d{1,3}|${NUM_WORDS_RE})\\s+(day|days|week|weeks)\\s+(?:later|from\\s+now)\\b`, 'gi'),
    fn: (m, today) => {
      const n = toNum(m[1]);
      return n > 0 ? addDays(today, /^w/i.test(m[2]) ? n * 7 : n) : null;
    },
  },
];

function weekdayDate(modifier: string | undefined, name: string, today: YMD): YMD {
  const target = weekdayNo(name);
  const n = (target - dayOfWeek(today) + 7) % 7;
  const mod = (modifier ?? '').toLowerCase();
  const strictlyAfter = mod === 'next' || mod === 'coming' || mod === 'upcoming';
  return addDays(today, strictlyAfter ? n || 7 : n);
}

function findDates(text: string, today: YMD): DateHit[] {
  const hits: DateHit[] = [];
  for (const p of buildDatePatterns()) {
    p.re.lastIndex = 0;
    let m: RegExpExecArray | null = p.re.exec(text);
    while (m) {
      if (m[0].length === 0) {
        p.re.lastIndex += 1;
      } else {
        hits.push({ start: m.index, end: m.index + m[0].length, ymd: p.fn(m, today) });
      }
      m = p.re.exec(text);
    }
  }
  // Earliest first; on a tie the longest wins; drop overlaps.
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: DateHit[] = [];
  let lastEnd = -1;
  for (const h of hits) {
    if (h.start >= lastEnd) {
      out.push(h);
      lastEnd = h.end;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

const TO_WORDS = new Set(['to', 'till', 'until', 'towards', 'toward', 'into']);
const FROM_WORDS = new Set(['from', 'frm']);
const SEP_WORDS = new Set(['then', 'thn']);
const CURRENCY_CODES = [
  'INR', 'USD', 'AED', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY', 'THB', 'MYR', 'SAR', 'QAR', 'CHF', 'NZD', 'HKD',
  'CNY', 'LKR', 'NPR', 'BDT', 'KWD', 'OMR', 'BHD', 'ZAR',
];

const FILLER = new Set(
  (
    'flight flights flite fly flying flies fare fares ticket tickets cheap cheapest cheaper best good lowest low ' +
    'please pls plz kindly hi hello hey thanks thank you want wanna need needs like looking look search find show ' +
    'get give me my mine us we i im i\'m i\'d ill am is are be going go goes travel travelling traveling trip ' +
    'journey book booking booked reserve on for next the a an at by in with and also or around about approx ' +
    'approximately date dated day days depart departing departure departs leave leaving leaves start starting ' +
    'onward onwards ahead upcoming coming come comes can could would will shall should lets let\'s let it that ' +
    'this there here some any airport airports city morning evening night afternoon noon early late class cabin ' +
    'under below within max maximum upto up budget price priced cost costing rs rupees rupee dollars dollar ' +
    'dirham dirhams euros pounds ka ke ki ek mujhe mujhko chahiye hai hain karna karni karo kar jana jaana jaane ' +
    'wala wali ho wife husband spouse partner friend friends family couple solo alone myself girlfriend boyfriend ' +
    'gf bf colleague colleagues brother sister mom dad mother father fiance fiancee week weeks plane airline ' +
    'airlines only just'
  ).split(' '),
);

const RELATIVES =
  'wife|husband|spouse|partner|girlfriend|boyfriend|gf|bf|friend|colleague|brother|sister|mother|father|mom|dad|fiance|fiancee|bestie';

const ADULT_KIND =
  'adults?|adlts?|grown[\\s-]?ups?|people|persons?|pax|passengers?|travell?ers?|seats?|members?|guests?|ppl';
const CHILD_KIND = 'child(?:ren)?|childs|kids?|toddlers?|sons?|daughters?|boys?|girls?|minors?|kiddos?';
const INFANT_KIND = 'infants?|babies|baby|babys|newborns?';

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

type Item =
  | { k: 'W'; v: string }
  | { k: 'P'; v: string }
  | { k: 'T' }
  | { k: 'F' }
  | { k: 'S' }
  | { k: 'D'; i: number }
  | { k: 'SE' }
  | { k: 'POST' };

interface LegDraft {
  from?: string;
  to?: string;
  date?: YMD;
}

const MARK_OPEN = '\uE000';
const MARK_CLOSE = '\uE001';

const RETURN_KEYWORD =
  /\b(?:return(?:s|ing|ed)?|back|rtn|retn)(?:\s+(?:date|on|by|the|is|at|from|flight|trip|ticket|journey|around|dated|in|after))*\s*[:-]?\s*$/i;

const clampPax = (n: number): number => Math.max(0, Math.min(MAX_PAX, n));

export function parseFlightQuery(text: string, today: Date = new Date()): ParsedFlightQuery {
  const now = Number.isNaN(today.getTime()) ? new Date() : today;
  const todayYMD: YMD = { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate(), yearless: false };

  let s = ( typeof text === 'string' ? text : '' )
    .replace( /\bkolkat\b/gi, 'Kolkata' )
    .replace( /\b(?:elhi|dehii|dehli|dilli)\b/gi, 'Delhi' )
    .replace( /\b(?:tomoorw|tomorrw)\b/gi, 'tomorrow' );
  let roundFlag = false;

  const strip = (re: RegExp): boolean => {
    let found = false;
    s = s.replace(re, () => {
      found = true;
      return ' ';
    });
    return found;
  };

  /* 1. Symbols: arrows and plane glyphs become "to"; dashes become hyphens. */
  if (/(?:<->|<=>|↔|⇄|⇆)/.test(s)) roundFlag = true;
  s = s
    .replace(/<->|<=>|↔|⇄|⇆/g, ' to ')
    .replace(/[–—]/g, '-')
    .replace(/\s*(?:->|=>|→|⇒|➝|➔|➜|»|>)\s*/g, ' to ')
    .replace(/[✈🛫🛬]\uFE0F?/gu, ' to ');

  /* 2. Cabin. */
  const prem = strip(/\bpremium(?:[\s-]+(?:economy|eco|class))?\b/gi);
  const biz = strip(/\b(?:business|biz)(?:[\s-]+class)?\b(?![\s-]+(?:trip|travel))/gi);
  const first = strip(/\bfirst(?:[\s-]+(?:class|cabin))?\b/gi);
  const eco = strip(/\b(?:economy|eco|coach)(?:[\s-]+class)?\b/gi);
  let cabin: ParsedFlightQuery['cabin'];
  if (prem) cabin = 'PREMIUM_ECONOMY';
  else if (biz) cabin = 'BUSINESS';
  else if (first) cabin = 'FIRST';
  else if (eco) cabin = 'ECONOMY';

  /* 3. Nonstop. */
  const nonstop = strip(
    /\b(?:non[\s-]?stops?|direct|no[\s-]+(?:stops?|layovers?|connections?)|without\s+(?:stops?|layovers?)|zero\s+stops?)\b/gi,
  );

  /* 4. One way. */
  const oneWayFlag = strip(
    /\b(?:one[\s-]?way|1[\s-]?way|oneway|single[\s-]+(?:way|trip|journey)|only\s+(?:going|onward|departure)|no\s+return|without\s+return)\b/gi,
  );

  /* 4b. Departure window, airline and price cap. These narrow results; they never become places. */
  const times: NonNullable<ParsedFlightQuery['times']> = [];
  const timeWords: [RegExp, NonNullable<ParsedFlightQuery['times']>[number]][] = [
    [/\b(?:early[\s-]+)?morning\b/gi, 'morning'], [/\bafternoon\b/gi, 'afternoon'],
    [/\bevening\b/gi, 'evening'], [/\b(?:night|red[\s-]?eye|late[\s-]+night)\b/gi, 'night'],
  ];
  timeWords.forEach(([re, bucket]) => { if (strip(re)) times.push(bucket); });
  const airlines: string[] = [];
  AIRLINE_WORDS.forEach(([re, code]) => { if (strip(re) && !airlines.includes(code)) airlines.push(code); });
  let maxPrice: number | undefined;
  s = s.replace(/\b(?:under|below|within|upto|up\s+to|max(?:imum)?|less\s+than|budget(?:\s+of)?)\s*[₹$€£]?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lacs?)?(?![\d/-])/gi, (_m, n: string, unit?: string) => {
    const base = Number(n.replace(/,/g, ''));
    const value = /^k$/i.test(unit ?? '') ? base * 1000 : unit ? base * 100000 : base;
    if (Number.isFinite(value) && value >= 100) maxPrice = Math.round(value);
    return ' ';
  });
  /* 5. Passengers. */
  let impAdults: number | undefined;
  let impChildren: number | undefined;

  s = s.replace(new RegExp(`\\bfamily\\s+of\\s+(\\d{1,2}|${NUM_WORDS_RE})\\b`, 'gi'), (_m, n: string) => {
    const total = toNum(n);
    if (total > 0) {
      impAdults = Math.min(2, total);
      impChildren = Math.max(0, total - 2);
    }
    return ' ';
  });
  const markTwo = (): string => {
    impAdults = 2;
    return ' ';
  };
  s = s
    .replace(new RegExp(`\\b(?:me|i|myself)\\s*(?:and|&|\\+|n|with)\\s*(?:my\\s+|a\\s+)?(?:${RELATIVES})\\b`, 'gi'), markTwo)
    .replace(new RegExp(`\\b(?:my\\s+)?(?:${RELATIVES})\\s*(?:and|&|\\+|n)\\s*(?:me|i)\\b`, 'gi'), markTwo)
    .replace(new RegExp(`\\bwith\\s+(?:my\\s+)?(?:${RELATIVES})\\b`, 'gi'), markTwo)
    .replace(/\b(?:a\s+)?couple\b/gi, markTwo);
  s = s.replace(/\b(?:solo|alone|by\s+myself|just\s+me|only\s+me|single\s+travell?er)\b/gi, () => {
    impAdults = 1;
    return ' ';
  });

  const countKind = (kind: string, allowBare: boolean): number | undefined => {
    let sum = 0;
    let found = false;
    const forward = new RegExp(
      `\\b(?:(\\d{1,2}|${NUM_WORDS_RE}|an?)\\s*[x×]?\\s*)?(?:${kind})\\b`,
      'gi',
    );
    s = s.replace(forward, (_m, c: string | undefined) => {
      if (c) {
        sum += toNum(c);
        found = true;
      } else if (allowBare) {
        sum += 1;
        found = true;
      }
      return ' ';
    });
    const reverse = new RegExp(`\\b(?:${kind})\\s*[:=x]\\s*(\\d{1,2})\\b`, 'gi');
    s = s.replace(reverse, (_m, c: string) => {
      sum += toNum(c);
      found = true;
      return ' ';
    });
    return found && sum > 0 ? clampPax(sum) : undefined;
  };
  const infants = countKind(INFANT_KIND, true);
  const childrenN = countKind(CHILD_KIND, true);
  const adultsN = countKind(ADULT_KIND, false);

  /* 6. Currency. */
  let currency: string | undefined;
  const symbols: [string, string][] = [
    ['₹', 'INR'],
    ['$', 'USD'],
    ['€', 'EUR'],
    ['£', 'GBP'],
    ['¥', 'JPY'],
  ];
  const symPositions: { idx: number; code: string }[] = [];
  symbols.forEach(([sym, code]) => {
    const i = s.indexOf(sym);
    if (i >= 0) symPositions.push({ idx: i, code });
  });
  const wordCurrencies: [RegExp, string][] = [
    [/\b(?:rs|rupees?)\b\.?/gi, 'INR'],
    [/\bdollars?\b/gi, 'USD'],
    [/\bdirhams?\b/gi, 'AED'],
    [/\beuros?\b/gi, 'EUR'],
    [/\bpounds?\b/gi, 'GBP'],
  ];
  wordCurrencies.forEach(([re, code]) => {
    const m = new RegExp(re.source, re.flags.replace('g', '')).exec(s);
    if (m) symPositions.push({ idx: m.index, code });
  });
  // Three-letter codes: skip ones that sit in a route ("CAD to DEL", "DEL-CAD").
  const codeRe = new RegExp(`\\b(${CURRENCY_CODES.join('|')})\\b`, 'gi');
  let cm: RegExpExecArray | null = codeRe.exec(s);
  const codeSpans: { start: number; end: number; code: string }[] = [];
  while (cm) {
    const before = s.slice(0, cm.index);
    const after = s.slice(cm.index + cm[0].length);
    const inRoute =
      /(?:\b(?:to|from|se|tak|ko)|[-/])\s*$/i.test(before) || /^\s*(?:\b(?:to|from|se|tak|ko)\b|[-/])/i.test(after);
    if (!inRoute) codeSpans.push({ start: cm.index, end: cm.index + cm[0].length, code: cm[0].toUpperCase() });
    cm = codeRe.exec(s);
  }
  codeSpans.forEach((c) => symPositions.push({ idx: c.start, code: c.code }));
  if (symPositions.length > 0) {
    symPositions.sort((a, b) => a.idx - b.idx);
    currency = symPositions[0].code;
  }
  for (let i = codeSpans.length - 1; i >= 0; i -= 1) {
    const c = codeSpans[i];
    s = `${s.slice(0, c.start)} ${s.slice(c.end)}`;
  }
  s = s.replace(/[₹$€£¥]/g, ' ');
  wordCurrencies.forEach(([re]) => {
    s = s.replace(re, ' ');
  });

  /* 7. Dates (a return keyword in front of a date makes it the return date). */
  const dates: YMD[] = [];
  let returnTok: YMD | null = null;
  {
    const hits = findDates(s, todayYMD);
    let out = '';
    let last = 0;
    for (const h of hits) {
      let pre = s.slice(last, h.start);
      const kw = h.ymd ? RETURN_KEYWORD.exec(pre) : null;
      if (h.ymd && kw) {
        pre = pre.slice(0, kw.index);
        if (!returnTok) returnTok = h.ymd;
        out += `${pre} `;
      } else if (h.ymd) {
        const idx = dates.push(h.ymd) - 1;
        out += `${pre} ${MARK_OPEN}${idx}${MARK_CLOSE} `;
      } else {
        out += `${pre} `;
      }
      last = h.end;
    }
    s = out + s.slice(last);
  }

  /* 8. Round-trip phrases and a bare "back". */
  if (
    strip(
      /\b(?:round[\s-]*trip|roundtrip|two[\s-]*way|return(?:s|ing|ed)?(?:[\s-]+(?:trip|flight|ticket|journey|fare))?|both[\s-]+ways|to[\s-]+and[\s-]+fro|back(?:\s+and\s+forth)?)\b/gi,
    )
  ) {
    roundFlag = true;
  }

  /* 9. Route words. */
  s = s
    .replace(/(\p{L})\s*[-/]\s*(?=\p{L})/gu, '$1 to ')
    .replace(/[-/|]/g, ' ')
    .replace(/\b(?:and\s+then|after\s+that|followed\s+by|afterwards?|thereafter|phir)\b/gi, ' then ');

  const raw: Item[] = [];
  let skippingVia = false;
  const tokenRe = /\uE000(\d+)\uE001|[,;]|[^\s,;\uE000\uE001]+/g;
  let tm: RegExpExecArray | null = tokenRe.exec(s);
  while (tm) {
    const tok = tm[0];
    if (tm[1] !== undefined) {
      raw.push({ k: 'D', i: +tm[1] });
      skippingVia = false;
    } else if (tok === ',' || tok === ';') {
      raw.push({ k: 'S' });
      skippingVia = false;
    } else {
      const cleaned = tok.replace(/[^\p{L}\p{M}'.\d]/gu, '').replace(/^[.']+|[.']+$/g, '');
      const low = cleaned.toLowerCase();
      if (cleaned && !/\d/.test(cleaned)) {
        if (TO_WORDS.has(low)) {
          raw.push({ k: 'T' });
          skippingVia = false;
        } else if (FROM_WORDS.has(low)) {
          raw.push({ k: 'F' });
          skippingVia = false;
        } else if (SEP_WORDS.has(low)) {
          raw.push({ k: 'S' });
          skippingVia = false;
        } else if (low === 'se') {
          raw.push({ k: 'SE' });
          skippingVia = false;
        } else if (low === 'ko' || low === 'tak') {
          raw.push({ k: 'POST' });
          skippingVia = false;
        } else if (low === 'via') {
          skippingVia = true;
        } else if (!FILLER.has(low) && cleaned.length >= 2 && !skippingVia) {
          raw.push({ k: 'W', v: cleaned });
        }
      }
    }
    tm = tokenRe.exec(s);
  }

  // Group adjacent place words ("new york", "port blair"). With no connector and
  // exactly two place words, they are the two ends of the route ("Delhi Mumbai").
  const hasConnector = raw.some((x) => x.k === 'T' || x.k === 'F' || x.k === 'SE' || x.k === 'POST');
  const wordCount = raw.filter((x) => x.k === 'W').length;
  const splitWords = !hasConnector && wordCount === 2;
  const grouped: Item[] = [];
  raw.forEach((x) => {
    if (x.k !== 'W') {
      grouped.push(x);
      return;
    }
    const prev = grouped[grouped.length - 1];
    if (!splitWords && prev && prev.k === 'P') prev.v = `${prev.v} ${x.v}`;
    else grouped.push({ k: 'P', v: x.v });
  });

  // Hinglish postfixes: "Delhi se" = from Delhi, "Mumbai tak"/"Mumbai ko" = to Mumbai.
  const items: Item[] = [];
  grouped.forEach((x) => {
    if (x.k === 'SE' || x.k === 'POST') {
      const last = items[items.length - 1];
      if (!last || last.k !== 'P') return; // nothing to attach to (e.g. "kal ko")
      const beforeIdx = items.length - 2;
      const before = beforeIdx >= 0 ? items[beforeIdx] : undefined;
      if (x.k === 'SE') {
        if (!before || before.k !== 'F') items.splice(items.length - 1, 0, { k: 'F' });
        items.push({ k: 'T' });
      } else if (!before || before.k !== 'T') {
        items.splice(items.length - 1, 0, { k: 'T' });
      }
      return;
    }
    items.push(x);
  });

  /* 10. Assemble legs. */
  const legs: LegDraft[] = [];
  const pendingDates: YMD[] = [];
  const extraDates: YMD[] = [];
  const orderedDates: YMD[] = [];
  let cur: LegDraft | null = null;
  let pend: 'T' | 'F' | null = null;

  const push = (): void => {
    if (cur && (cur.from || cur.to)) legs.push(cur);
    cur = null;
  };
  const nextIsTo = (idx: number): boolean => {
    for (let j = idx + 1; j < items.length; j += 1) {
      const it = items[j];
      if (it.k === 'D') continue;
      return it.k === 'T';
    }
    return false;
  };

  items.forEach((it, idx) => {
    if (it.k === 'F') {
      pend = 'F';
    } else if (it.k === 'T') {
      pend = 'T';
    } else if (it.k === 'S') {
      if (pend !== 'T') pend = null;
    } else if (it.k === 'D') {
      const d = dates[it.i];
      orderedDates.push(d);
      if (cur) {
        const c: LegDraft = cur;
        if (!c.date) c.date = d;
        else extraDates.push(d);
      } else {
        pendingDates.push(d);
      }
    } else if (it.k === 'P') {
      const c: LegDraft | null = cur;
      if (pend === 'F') {
        push();
        cur = { from: it.v };
      } else if (pend === 'T') {
        if (!c) cur = { to: it.v };
        else if (c.from && !c.to) c.to = it.v;
        else if (c.to) {
          const prevTo = c.to;
          push();
          cur = { from: prevTo, to: it.v };
        } else c.to = it.v;
      } else if (!c) {
        cur = { from: it.v };
      } else if (nextIsTo(idx)) {
        push();
        cur = { from: it.v };
      } else if (c.from && !c.to) {
        c.to = it.v;
      } else if (c.to) {
        const prevTo = c.to;
        push();
        cur = { from: prevTo, to: it.v };
      } else {
        c.from = it.v;
      }
      pend = null;
    }
  });
  push();

  // A lone place with no connector at all is most likely the destination.
  if (!hasConnector && legs.length === 1 && legs[0].from && !legs[0].to) {
    legs[0].to = legs[0].from;
    legs[0].from = undefined;
  }

  if (legs.length === 0) legs.push({});
  legs.splice(MAX_LEGS);

  // Dates that came before the route or are not attached to a leg fill undated legs in order.
  let spare = pendingDates.concat(extraDates);
  if (legs.length >= 2 && orderedDates.length === legs.length) {
    // One date per leg, however they were written ("A to B, B to C 3 Feb 7 Feb"): text order wins.
    legs.forEach((l, i) => {
      l.date = orderedDates[i];
    });
    spare = [];
  } else {
    for (const l of legs) {
      if (!l.date && spare.length > 0) l.date = spare.shift();
    }
  }

  /* 11. Trip type. */
  let trip: ParsedFlightQuery['trip'];
  let retTok: YMD | null = returnTok;

  if (
    legs.length === 2 &&
    roundFlag &&
    legs[0].from &&
    legs[0].to &&
    legs[1].from?.toLowerCase() === legs[0].to.toLowerCase() &&
    legs[1].to?.toLowerCase() === legs[0].from.toLowerCase()
  ) {
    retTok = retTok ?? legs[1].date ?? null;
    legs.splice(1);
  }

  if (legs.length >= 2) {
    trip = 'multi';
    retTok = null;
  } else if (retTok) {
    trip = 'return';
  } else if (oneWayFlag) {
    trip = 'oneway';
  } else if (roundFlag) {
    trip = 'return';
  } else if (spare.length > 0) {
    trip = 'return';
    retTok = spare[0];
  } else {
    trip = 'oneway';
  }

  /* 12. Year ordering: a yearless date earlier than the one before it moves to the next year. */
  const seq: YMD[] = [];
  legs.forEach((l) => {
    if (l.date) seq.push(l.date);
  });
  if (retTok) seq.push(retTok);
  let prev: YMD | null = null;
  seq.forEach((t) => {
    if (prev && t.yearless && cmpYMD(t, prev) < 0) {
      const bumped = nextOccurrence(t.m, t.d, prev);
      if (bumped) {
        t.y = bumped.y;
      }
    }
    prev = t;
  });

  /* 13. Output. */
  const outLegs = legs.map((l) => ({
    from: (l.from ?? '').trim(),
    to: (l.to ?? '').trim(),
    date: l.date ? fmt(l.date) : '',
  }));
  const returnDate = retTok ? fmt(retTok) : '';

  const missing: string[] = [];
  if (outLegs.length === 1) {
    if (!outLegs[0].from) missing.push('From');
    if (!outLegs[0].to) missing.push('To');
    if (!outLegs[0].date) missing.push('Depart date');
  } else {
    outLegs.forEach((l, i) => {
      if (!l.from) missing.push(`Leg ${i + 1} From`);
      if (!l.to) missing.push(`Leg ${i + 1} To`);
      if (!l.date) missing.push(`Leg ${i + 1} date`);
    });
  }
  if (trip === 'return' && !returnDate) missing.push('Return date');

  const result: ParsedFlightQuery = { trip, legs: outLegs, returnDate, missing };

  const finalAdults = adultsN ?? (impAdults !== undefined ? clampPax(impAdults) : undefined);
  const finalChildren = childrenN ?? (impChildren !== undefined && impChildren > 0 ? clampPax(impChildren) : undefined);
  if (finalAdults) result.adults = finalAdults;
  if (finalChildren) result.children = finalChildren;
  if (infants) result.infants = infants;
  if (cabin) result.cabin = cabin;
  if (nonstop) result.nonstop = true;
  if (times.length) result.times = times;
  if (airlines.length) result.airlines = airlines;
  if (maxPrice) result.maxPrice = maxPrice;
  if (currency) result.currency = currency;
  return result;
}
