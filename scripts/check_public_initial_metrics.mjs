import { test } from 'node:test';
import { capturePublicInitialMetrics } from './public_initial_metrics.mjs';
import { installPublicLayoutShiftTrace } from './public_layout_shift_trace.mjs';
const fixture = {
  "origin": "https://wecare.digital",
  "observed": {
    "lcpMs": 400,
    "cls": 0.2
  },
  "observationMs": 550,
  "fcpMs": 120,
  "navigation": {
    "responseStart": 90,
    "domContentLoadedEventEnd": 300,
    "loadEventEnd": 450,
    "transferSize": 400
  },
  "entries": [
    {
      "origin": "https://wecare.digital",
      "pathname": "/vendor/global-public.css",
      "initiatorType": "link",
      "transferSize": 510,
      "encodedBodySize": 410
    },
    {
      "origin": "https://fonts.googleapis.com",
      "hostname": "fonts.googleapis.com",
      "pathname": "/css2",
      "initiatorType": "link",
      "transferSize": 110,
      "encodedBodySize": 70
    },
    {
      "origin": "https://fonts.gstatic.com",
      "pathname": "/s/font.woff2",
      "initiatorType": "css",
      "transferSize": 0,
      "encodedBodySize": 0
    },
    {
      "origin": "https://wecare.digital",
      "pathname": "/font.woff2",
      "initiatorType": "css",
      "transferSize": 210,
      "encodedBodySize": 170
    },
    {
      "origin": "https://wecare.digital",
      "pathname": "/get/o/stream/media/m/logo",
      "initiatorType": "img",
      "transferSize": 310,
      "encodedBodySize": 270
    },
    {
      "origin": "https://wecare.digital",
      "pathname": "/_next/chunk.js",
      "initiatorType": "script",
      "transferSize": 610,
      "encodedBodySize": 550
    },
    {
      "origin": "https://example.test",
      "pathname": "/video",
      "initiatorType": "video",
      "transferSize": 0,
      "encodedBodySize": 0
    },
    {
      "origin": "https://wecare.digital",
      "pathname": "/api/read",
      "initiatorType": "fetch",
      "transferSize": 50,
      "encodedBodySize": 30
    },
    {
      "origin": "https://example.test",
      "pathname": "/untyped",
      "contentType": "image/avif",
      "initiatorType": "css",
      "transferSize": 0,
      "encodedBodySize": 0
    },
    {
      "origin": "https://example.test",
      "pathname": "/private-path",
      "initiatorType": "css",
      "transferSize": 0,
      "encodedBodySize": 0
    }
  ]
};
function verifyMetrics(sample) {
  const r=capturePublicInitialMetrics(sample);
  const eq=(a,b,m)=>{if(a!==b)throw Error(m+": "+a+" != "+b)};
  eq(r.resources.sameOrigin.count,5,"same-origin entries");eq(r.resources.sameOrigin.knownTransferBytes,1690,"same-origin bytes");eq(r.resources.crossOrigin.count,5,"cross-origin entries");eq(r.resources.crossOrigin.zeroTransferEntries,4,"zero sizes");
  eq(r.resourceTypes.css.sameOrigin.count,1,"local CSS");eq(r.resourceTypes.css.crossOrigin.count,1,"font stylesheet");eq(r.resourceTypes.font.crossOrigin.zeroTransferEntries,1,"unknown font bytes");eq(r.resourceTypes.font.sameOrigin.knownTransferBytes,210,"local font");
  eq(r.resourceTypes.image.sameOrigin.count,1,"rewritten image");eq(r.resourceTypes.image.crossOrigin.count,1,"MIME image");eq(r.resourceTypes.script.sameOrigin.count,1,"script");eq(r.resourceTypes.media.crossOrigin.count,1,"media");eq(r.resourceTypes.other.sameOrigin.count,1,"fetch");eq(r.resourceTypes.other.crossOrigin.count,1,"unclassified CSS initiated resource");
  for(const side of ["sameOrigin","crossOrigin"])for(const key of ["count","knownTransferBytes","encodedBodyBytes","zeroTransferEntries"])eq(Object.values(r.resourceTypes).reduce((n,x)=>n+x[side][key],0),r.resources[side][key],"sum "+side+" "+key);
  eq(r.lcpMs,400,"LCP preserved");eq(r.cls,0.2,"CLS preserved");eq(r.fcpMs,120,"FCP preserved");eq(r.navigationTransferBytes,400,"nav bytes");
  if(/https:|private-path|fonts\.googleapis|\/api\/read/.test(JSON.stringify(r)))throw Error("URL or path leaked");
  const empty=capturePublicInitialMetrics({origin:sample.origin,entries:[],observed:{},observationMs:0});
  eq(empty.resources.sameOrigin.count,0,"empty entries");eq(empty.fcpMs,null,"unsupported FCP");eq(empty.ttfbMs,null,"missing navigation");
  const unknown=capturePublicInitialMetrics({origin:sample.origin,entries:[{initiatorType:"",transferSize:NaN,encodedBodySize:-1}],observed:{}});
  eq(unknown.resourceTypes.other.crossOrigin.count,1,"invalid URL");eq(unknown.resourceTypes.other.crossOrigin.knownTransferBytes,0,"invalid size");eq(unknown.resourceTypes.other.crossOrigin.encodedBodyBytes,0,"negative size");eq(unknown.initiators.other,1,"fallback initiator");
  return "All resource aggregation, privacy, empty and invalid-entry assertions passed";
}
test('resource type totals, privacy and unknown timing are preserved', () => verifyMetrics(fixture));

test('layout shift trace is bounded, region-based and excludes input shifts', async () => {
  const { runInNewContext } = await import('node:vm');
  let callback, options;
  class Observer {
    static supportedEntryTypes = ['layout-shift'];
    constructor(fn) { callback = fn; }
    observe(value) { options = value; }
  }
  const browserWindow = {};
  runInNewContext('('+installPublicLayoutShiftTrace.toString()+')()', {window:browserWindow,PerformanceObserver:Observer});
  if (options.type !== 'layout-shift' || !options.buffered) throw Error('Buffered observer required');
  const source = {node:{nodeType:1,closest:selector=>selector==='.vl-clock-group'?{}:null,
    textContent:'private text',id:'private id'},
    previousRect:{x:1.3,y:2.8,width:30,height:40},
    currentRect:{x:1,y:75,width:30,height:40}};
  callback({getEntries:()=>[
    ...Array.from({length:12},(_,i)=>({value:(i+1)/100,startTime:i*100,sources:[source,source,source,source,source,source]})),
    {value:0.9,startTime:1300,hadRecentInput:true,sources:[source]},
    {value:NaN,startTime:1400,sources:[source]},
    {value:0.13,startTime:1500,sources:[]},
  ]});
  const trace=browserWindow.__wcLayoutShiftTrace;
  if(trace.length!==8||trace[0].value!==0.13||trace[1].value!==0.12)throw Error('Expected eight largest non-input shifts');
  if(trace[1].affected.length!==5||trace[1].affected[0].region!=='climate-clock')throw Error('Expected bounded attributed region');
  if(JSON.stringify(trace[1].affected[0].before)!=='[1,3,30,40]')throw Error('Expected numeric geometry');
  if(/private|vl-clock-group/.test(JSON.stringify(trace)))throw Error('Private content or raw selector leaked');
  const report=capturePublicInitialMetrics({...fixture,layoutShiftTrace:trace});
  if(report.layoutShiftTrace.length!==8||report.cls!==fixture.observed.cls)throw Error('Attribution must preserve independent CLS');
  const unsupported={};
  runInNewContext('('+installPublicLayoutShiftTrace.toString()+')()', {window:unsupported});
  if(unsupported.__wcLayoutShiftTrace!==null)throw Error('Unsupported browser must be explicit');
});
