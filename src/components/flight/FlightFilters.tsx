import React, { useId, useMemo, useState } from 'react';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import Modal from '../ui/Modal';
import { filterFacets, type DepartureBucket, type FlightFilterState, type FlightStops } from './filters';
import type { Offer } from './types';

interface Props {
  offers: Offer[];
  airlines: Record<string, string>;
  value: FlightFilterState;
  onChange: (next: FlightFilterState) => void;
  /** Number of flights currently shown after filtering. */
  resultCount: number;
}

const STOP_LABEL: Record<FlightStops, string> = { 0: 'Non-stop', 1: '1 stop', 2: '2+ stops' };
const TIME_LABEL: Record<DepartureBucket, [string, string]> = {
  morning: ['Morning', '05:00 to 11:59'],
  afternoon: ['Afternoon', '12:00 to 16:59'],
  evening: ['Evening', '17:00 to 20:59'],
  night: ['Night', '21:00 to 04:59'],
};

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter(x => x !== item) : [...list, item];
}

export default function FlightFilters({ offers, airlines, value, onChange, resultCount }: Props) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const facets = useMemo(() => filterFacets(offers, airlines), [offers, airlines]);

  const range = facets.priceMax - facets.priceMin;
  const step = range > 0 ? Math.max(1, 10 ** Math.floor(Math.log10(range / 50))) : 1;
  const lo = Math.floor(facets.priceMin / step) * step;
  const hi = Math.ceil(facets.priceMax / step) * step;
  const [curLo, curHi] = value.price ? [Math.max(lo, value.price[0]), Math.min(hi, value.price[1])] : [lo, hi];
  const money = useMemo(() => new Intl.NumberFormat('en-IN', { style: 'currency', currency: facets.currency, maximumFractionDigits: 0 }), [facets.currency]);
  const setPrice = (a: number, b: number) => onChange({ ...value, price: a <= lo && b >= hi ? null : [a, b] });

  const active = (value.price ? 1 : 0) + (value.upTo1 ? 1 : 0) + value.stops.length + value.airlines.length + value.times.length;
  const count = resultCount;
  const clear = () => onChange({ price: null, stops: [], upTo1: false, airlines: [], times: [] });
  const pct = (n: number) => (hi > lo ? ((n - lo) / (hi - lo)) * 100 : 0);

  const panel = (prefix: string) => (
    <div className="ff-panel">
      {hi > lo && (
        <fieldset className="ff-group">
          <legend>Price</legend>
          <div className="ff-range" style={{ '--ff-a': `${pct(curLo)}%`, '--ff-b': `${pct(curHi)}%` } as React.CSSProperties}>
            <div className="ff-track" aria-hidden="true" />
            <input data-public-ui="" type="range" aria-label="Minimum price" min={lo} max={hi} step={step} value={curLo}
              aria-valuetext={money.format(curLo)} onChange={e => setPrice(Math.min(Number(e.currentTarget.value), curHi), curHi)} />
            <input data-public-ui="" type="range" aria-label="Maximum price" min={lo} max={hi} step={step} value={curHi}
              aria-valuetext={money.format(curHi)} onChange={e => setPrice(curLo, Math.max(Number(e.currentTarget.value), curLo))} />
          </div>
          <div className="ff-money"><span>{money.format(curLo)}</span><span>{money.format(curHi)}</span></div>
        </fieldset>
      )}
      {facets.stops.length > 0 && (
        <fieldset className="ff-group">
          <legend>Stops</legend>
          {facets.upTo1Count > 0 && facets.stops.length > 1 && (
            <label className="ff-check" htmlFor={`${prefix}-stop-upto1`}>
              <Checkbox id={`${prefix}-stop-upto1`} checked={value.upTo1} onChange={() => onChange({ ...value, upTo1: !value.upTo1 })} />
              <span className="ff-label">Up to 1 stop</span><span className="ff-count">{facets.upTo1Count}</span>
            </label>
          )}
          {facets.stops.map(s => (
            <label key={s.value} className="ff-check" htmlFor={`${prefix}-stop-${s.value}`}>
              <Checkbox id={`${prefix}-stop-${s.value}`} checked={value.stops.includes(s.value)} onChange={() => onChange({ ...value, stops: toggle(value.stops, s.value) })} />
              <span className="ff-label">{STOP_LABEL[s.value]}</span><span className="ff-count">{s.count}</span>
            </label>
          ))}
        </fieldset>
      )}
      {facets.airlines.length > 0 && (
        <fieldset className="ff-group">
          <legend>Airlines</legend>
          {facets.airlines.map(a => (
            <label key={a.code} className="ff-check" htmlFor={`${prefix}-air-${a.code}`}>
              <Checkbox id={`${prefix}-air-${a.code}`} checked={value.airlines.includes(a.code)} onChange={() => onChange({ ...value, airlines: toggle(value.airlines, a.code) })} />
              <span className="ff-label">{a.name}</span><span className="ff-count">{a.count}</span>
            </label>
          ))}
        </fieldset>
      )}
      {facets.times.length > 0 && (
        <fieldset className="ff-group">
          <legend>Departure time</legend>
          {facets.times.map(t => (
            <label key={t.value} className="ff-check" htmlFor={`${prefix}-time-${t.value}`}>
              <Checkbox id={`${prefix}-time-${t.value}`} checked={value.times.includes(t.value)} onChange={() => onChange({ ...value, times: toggle(value.times, t.value) })} />
              <span className="ff-label">{TIME_LABEL[t.value][0]}<small>{TIME_LABEL[t.value][1]}</small></span><span className="ff-count">{t.count}</span>
            </label>
          ))}
        </fieldset>
      )}
      <Button variant="secondary" size="sm" glyph={false} onClick={clear} disabled={active === 0}>Clear filters</Button>
    </div>
  );

  return (
    <div className="ff">
      <aside className="ff-side" aria-label="Filter flights">{panel(`${uid}-d`)}</aside>
      <div className="ff-mobile">
        <Button variant="secondary" size="sm" glyph={false} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>Filters ({active})</Button>
      </div>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Filters" appearance="public" size="md" footerAlign="stretch"
        footer={<Button variant="primary" size="md" glyph={false} onClick={() => setOpen(false)}>{`Show ${count} ${count === 1 ? 'flight' : 'flights'}`}</Button>}>
        {panel(`${uid}-m`)}
      </Modal>
      <style jsx global>{`
        .ff{min-width:0;align-self:stretch}
        .ff-side{display:none}
        .ff-mobile{display:block}
        .ff-panel{display:grid;gap:20px;min-width:0;color:var(--public-body,inherit);font-size:var(--public-meta-size,14px)}
        .ff-group{display:grid;gap:2px;margin:0;padding:0;border:0;min-width:0}
        .ff-group legend{padding:0;margin-bottom:6px;font-size:var(--public-body-size,16px);font-weight:600;color:var(--public-brand-green,#1a1a1a)}
        .ff-check{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer;min-width:0}
        .ff-label{flex:1;min-width:0;overflow-wrap:anywhere}
        .ff-label small{display:block;font-size:inherit;opacity:.7}
        .ff-count{font-variant-numeric:tabular-nums;opacity:.7}
        .ff-range{position:relative;height:44px;margin-inline:10px}
        .ff-track{position:absolute;inset-inline:0;top:50%;height:4px;margin-top:-2px;border-radius:2px;background:linear-gradient(to right,var(--public-hairline,rgba(26,26,26,.14)) var(--ff-a),var(--public-brand-green,#1a1a1a) var(--ff-a),var(--public-brand-green,#1a1a1a) var(--ff-b),var(--public-hairline,rgba(26,26,26,.14)) var(--ff-b))}
        .ff-range input{position:absolute;inset:0;width:100%;height:100%;min-height:0!important;margin:0;padding:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:none!important;pointer-events:none;-webkit-appearance:none;appearance:none}
        .ff-range input::-webkit-slider-runnable-track{background:transparent;height:44px}
        .ff-range input::-moz-range-track{background:transparent;height:44px}
        .ff-range input::-webkit-slider-thumb{pointer-events:auto;-webkit-appearance:none;appearance:none;width:24px;height:24px;margin-top:10px;border-radius:50%;border:2px solid var(--public-brand-green,#1a1a1a);background:var(--public-brand-lime,#d1f470);cursor:grab}
        .ff-range input::-moz-range-thumb{pointer-events:auto;width:20px;height:20px;border-radius:50%;border:2px solid var(--public-brand-green,#1a1a1a);background:var(--public-brand-lime,#d1f470);cursor:grab}
        .ff-range input:focus-visible{outline:none}
        .ff-range input:focus-visible::-webkit-slider-thumb{outline:3px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
        .ff-range input:focus-visible::-moz-range-thumb{outline:3px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
        .ff-money{display:flex;justify-content:space-between;gap:8px;font-variant-numeric:tabular-nums}
        @media(min-width:900px){
          .ff-mobile{display:none}
          .ff-side{display:block;position:sticky;top:calc(120px + 16px);max-height:calc(100dvh - 120px - 32px);overflow-y:auto;padding:16px;border:1px solid var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px)}
        }
      `}</style>
    </div>
  );
}
