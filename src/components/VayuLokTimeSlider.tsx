import React from 'react';

/** One native, keyboard-accessible time control; no surrounding box or step buttons. */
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
    <>
      <input className="vl-time-slider" type="range" aria-label="Select time" aria-valuetext={ valueText }
        min="0" max={ max } step="1" value={ value } disabled={ count < 2 }
        onChange={ event => onSelect( Number( event.currentTarget.value ) ) }
        style={ { '--vl-slider-progress': progress + '%' } as React.CSSProperties } />
      <style jsx>{`
        .vl-time-slider{
          --vl-slider-direction:to right;
          --vl-slider-track:linear-gradient(var(--vl-slider-direction),var(--public-brand-lime,#d1f470) 0 var(--vl-slider-progress),var(--public-hairline,#e1e6df) var(--vl-slider-progress) 100%);
          -webkit-appearance:none;appearance:none;display:block;width:100%;min-width:0;
          height:var(--tap-min,44px);min-height:var(--tap-min,44px);margin:0;padding:0;
          border:0;border-radius:0;box-shadow:none;background:transparent;cursor:pointer;
          accent-color:var(--public-brand-green,#1a3a2a);
        }
        .vl-time-slider:dir(rtl){--vl-slider-direction:to left}
        .vl-time-slider::-webkit-slider-runnable-track{height:6px;border:0;border-radius:999px;background:var(--vl-slider-track);box-shadow:none}
        .vl-time-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;margin-top:-6px;border:0;border-radius:50%;background:var(--public-brand-green,#1a3a2a);box-shadow:none}
        .vl-time-slider::-moz-range-track{height:6px;border:0;border-radius:999px;background:var(--vl-slider-track);box-shadow:none}
        .vl-time-slider::-moz-range-progress{background:transparent;border:0}
        .vl-time-slider::-moz-range-thumb{width:18px;height:18px;border:0;border-radius:50%;background:var(--public-brand-green,#1a3a2a);box-shadow:none}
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
    </>
  );
}
