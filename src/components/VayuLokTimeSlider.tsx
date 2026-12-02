import React from 'react';

/** Native time slider plus the reference's accessible previous/next hour controls. */
export default function VayuLokTimeSlider( { index, count, onSelect, valueText }: {
  index: number;
  count: number;
  onSelect: ( index: number ) => void;
  valueText: string;
} ) {
  const max = Math.max( 0, count - 1 );
  const value = Math.max( 0, Math.min( max, index ) );
  const progress = max > 0 ? 100 * value / max : 0;
  return (
    <div className="vl-time-stepper">
      <button type="button" aria-label="Previous reading" disabled={ value === 0 } onClick={ () => onSelect( value - 1 ) }>‹</button>
      <input className="vl-time-slider" type="range" aria-label="Choose a time" aria-valuetext={ valueText }
        min="0" max={ max } step="1" value={ value } disabled={ count < 2 }
        onChange={ event => onSelect( Number( event.currentTarget.value ) ) }
        style={ { '--vl-slider-progress': progress + '%' } as React.CSSProperties } />
      <button type="button" aria-label="Next reading" disabled={ value >= max } onClick={ () => onSelect( value + 1 ) }>›</button>
      <style jsx>{`
        .vl-time-stepper{display:flex;align-items:center;gap:12px;min-width:0;margin-top:12px;width:100%}
        .vl-time-stepper>button{flex:0 0 44px;width:44px;height:44px;border:0;border-radius:50%;background:var(--public-brand-lime);color:var(--public-brand-green);font-size:25px;font-weight:600;line-height:1;display:grid;place-items:center;padding:0}
        .vl-time-stepper>button:disabled{opacity:.6;cursor:default}
        .vl-time-slider{flex:1;
          --vl-slider-direction:to right;
          --vl-slider-track:linear-gradient(var(--vl-slider-direction),var(--public-brand-lime,#d1f470) 0 var(--vl-slider-progress),var(--public-lime-tint,#f2f9de) var(--vl-slider-progress) 100%);
          -webkit-appearance:none;appearance:none;display:block;width:100%;min-width:0;
          height:var(--tap-min,44px);min-height:var(--tap-min,44px);margin:0;padding:0;
          border:0;border-radius:0;box-shadow:none;background:transparent;cursor:pointer;
          accent-color:var(--public-brand-lime,#d1f470);
        }
        .vl-time-slider:dir(rtl){--vl-slider-direction:to left}
        .vl-time-slider::-webkit-slider-runnable-track{height:6px;border:0;border-radius:999px;background:var(--vl-slider-track);box-shadow:none}
        .vl-time-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:20px;height:20px;margin-top:-7px;border:0;border-radius:50%;background:var(--public-brand-lime,#d1f470);box-shadow:none}
        .vl-time-slider::-moz-range-track{height:6px;border:0;border-radius:999px;background:var(--vl-slider-track);box-shadow:none}
        .vl-time-slider::-moz-range-progress{background:transparent;border:0}
        .vl-time-slider::-moz-range-thumb{width:20px;height:20px;border:0;border-radius:50%;background:var(--public-brand-lime,#d1f470);box-shadow:none}
        .vl-time-slider:focus-visible{outline:2px solid var(--public-brand-green,#1a3a2a);outline-offset:2px;border-radius:6px}
        .vl-time-slider:disabled{opacity:.45;cursor:default}
        @media(forced-colors:active){
          .vl-time-slider{appearance:auto;-webkit-appearance:auto;forced-color-adjust:auto}
          .vl-time-slider::-webkit-slider-runnable-track{background:CanvasText}
          .vl-time-slider::-webkit-slider-thumb{background:Highlight}
          .vl-time-slider::-moz-range-track{background:CanvasText}
          .vl-time-slider::-moz-range-thumb{background:Highlight}
          .vl-time-slider:focus-visible{outline-color:Highlight}
        }
      `}</style>
    </div>
  );
}
