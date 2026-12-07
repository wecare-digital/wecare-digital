import { test } from 'node:test';
import { installHeroTrace } from './public_hero_audit.mjs';

async function exerciseTrace(install, phases, expected) {
  const previous = Object.fromEntries(['window','document','MutationObserver'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  let current = phases[0], callback, observes = 0;
  const browserWindow = {};
  const document = {querySelector(selector) {
    if (selector !== 'h1.home-head .rp-mark, h1.rh-head .rp-mark, .rh-head[data-public-hero-visual-heading="true"] .rp-mark, .rh-decoration .rp-mark') throw Error('Hero scope changed');
    if (!current) return null;
    return {
      style: {backgroundColor: current.tint || ''},
      closest(selector) {
        if (selector !== '[data-checkout-route-loading]') throw Error('Wrong loading marker');
        return current.pending ? {} : null;
      },
      querySelector(selector) {
        if (selector === '.rp-mark-dot') return {style:{backgroundColor:current.dot || ''}};
        if (selector !== '.rp-cyc-word.on') throw Error('Active word selector changed');
        return current.word == null ? null : {textContent:current.word};
      },
    };
  }};
  class Observer {
    constructor(record) { callback=record; }
    observe(root,options) {
      if (root!==document||!options.subtree||!options.childList||!options.attributes||!options.attributeFilter.includes('class')) throw Error('Observer coverage changed');
      observes++;
    }
  }
  try {
    Object.defineProperty(globalThis,'window',{value:browserWindow,configurable:true});
    Object.defineProperty(globalThis,'document',{value:document,configurable:true});
    Object.defineProperty(globalThis,'MutationObserver',{value:Observer,configurable:true});
    await install({addInitScript: async fn => fn()});
    for (const phase of phases.slice(1)) { current=phase; callback(); }
    const actual=browserWindow.__wcHeroTrace.map(entry=>entry.word);
    if (JSON.stringify(actual)!==JSON.stringify(expected)||observes!==1) throw Error('Trace mismatch: '+JSON.stringify(actual)+' expected '+JSON.stringify(expected));
    if (!browserWindow.__wcHeroTrace.every(entry=>Number.isFinite(entry.time))) throw Error('Invalid observation time');
    const withPaint=phases.filter(phase=>phase&&!phase.pending&&phase.word&&phase.tint);
    for (const phase of withPaint) {
      const record=browserWindow.__wcHeroTrace.find(entry=>entry.word===phase.word.trim());
      if(record?.tint!==phase.tint||record?.dot!==phase.dot) throw Error('Missing active-word paint');
    }
  } finally {
    for (const [key,descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key];
    }
  }
}

const cases = [
  {
    "name": "checkout review records the actual first word and complete cycle",
    "phases": [
      {
        "pending": true,
        "word": "details"
      },
      null,
      {
        "word": " confirm "
      },
      {
        "word": "confirm"
      },
      {
        "word": "verify"
      },
      {
        "word": "pay"
      },
      {
        "word": "confirm"
      },
      {
        "word": "verify"
      }
    ],
    "expected": [
      "confirm",
      "verify",
      "pay",
      "confirm",
      "verify"
    ]
  },
  {
    "name": "recovery excludes a late loading shell without resetting history",
    "phases": [
      {
        "pending": true,
        "word": "details"
      },
      {
        "word": "payment"
      },
      {
        "pending": true,
        "word": "details"
      },
      {
        "word": "status"
      },
      {
        "word": "payment"
      },
      {
        "word": "status"
      }
    ],
    "expected": [
      "payment",
      "status",
      "payment",
      "status"
    ]
  },
  {
    "name": "ordinary Home hero retains the first and later active words",
    "phases": [
      null,
      {
        "word": "one"
      },
      {
        "word": "two"
      },
      {
        "word": "one"
      }
    ],
    "expected": [
      "one",
      "two",
      "one"
    ]
  },
  {
    "name": "static resolved hero retains one word",
    "phases": [
      {
        "pending": true,
        "word": "details"
      },
      {
        "word": "fixed"
      },
      {
        "word": "fixed"
      }
    ],
    "expected": [
      "fixed"
    ]
  },
  {
    "name": "unresolved loading and missing active word cannot create rotation evidence",
    "phases": [
      {
        "pending": true,
        "word": "details"
      },
      null,
      {
        "word": null
      }
    ],
    "expected": []
  }
];
for (const fixture of cases) test(fixture.name, () => exerciseTrace(installHeroTrace, fixture.phases, fixture.expected));

test('trace captures the actual active word and both inline target colours',()=>exerciseTrace(installHeroTrace,[
  null,
  {word:'one',tint:'rgb(254, 243, 199)',dot:'rgb(240, 168, 24)'},
  {word:'two',tint:'rgb(237, 233, 254)',dot:'rgb(152, 73, 232)'},
  {word:'three',tint:'rgb(224, 247, 200)',dot:'rgb(61, 163, 90)'},
  {word:'four',tint:'rgb(219, 234, 254)',dot:'rgb(37, 99, 235)'},
],['one','two','three','four']));
