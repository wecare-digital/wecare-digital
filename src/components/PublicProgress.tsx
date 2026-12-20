import React from 'react';

const clampPercent = ( value: number ) => Number.isFinite( value ) ? Math.max( 0, Math.min( 100, value ) ) : 0;

/** Read-only measurements and page position. Zero-length segments are omitted, including at endpoints. */
export function PublicProgressIndicator( { value, offset = 0, label, valueText }: {
  value: number | null; offset?: number; label?: string; valueText?: string;
} ) {
  const start = clampPercent( offset );
  const fill = Math.min( 100 - start, clampPercent( value ?? 0 ) );
  const end = Math.max( 0, 100 - start - fill );
  return <span className="public-progress-indicator" role={ label && value !== null ? 'progressbar' : undefined }
    aria-label={ label && value !== null ? label : undefined } aria-hidden={ !label || value === null ? true : undefined }
    aria-valuemin={ label && value !== null ? 0 : undefined } aria-valuemax={ label && value !== null ? 100 : undefined }
    aria-valuenow={ label && value !== null ? fill : undefined } aria-valuetext={ label && value !== null ? valueText : undefined }>
    { start > 0 && <span className="public-progress-inactive" style={ { flexGrow: start } } /> }
    { fill > 0 && <span className="public-progress-active" style={ { flexGrow: fill } } /> }
    { end > 0 && <span className="public-progress-inactive" style={ { flexGrow: end } } /> }
    <style jsx>{`
      .public-progress-indicator{display:flex;align-items:stretch;width:100%;height:var(--public-progress-height,8px);min-width:0;gap:var(--public-progress-gap,4px);border:0;box-shadow:none}
      .public-progress-indicator>span{display:block;flex-basis:0;min-width:0;flex-shrink:1;border:0;box-shadow:none;border-radius:999px}
      .public-progress-active{background:var(--public-brand-lime,#d1f470)}
      .public-progress-inactive{background:var(--public-progress-track,#e9ede4)}
      @media(forced-colors:active){.public-progress-active{forced-color-adjust:none;background:Highlight}.public-progress-inactive{forced-color-adjust:none;background:CanvasText}}
    `}</style>
  </span>;
}

/** A real native range retains keyboard, pointer, touch and screen-reader semantics. Its painted
 * sibling uses the same logical handle position, with separated tracks and no decorative outline. */
export function PublicProgressSlider( { min = 0, max = 100, step = 1, value, onChange, disabled = false, hideWhenDisabled = false, valueText, 'aria-label': label, className = '' }: {
  min?: number; max?: number; step?: number; value: number; onChange: ( value: number ) => void;
  disabled?: boolean; hideWhenDisabled?: boolean; valueText?: string; 'aria-label': string; className?: string;
} ) {
  const current = Math.max( min, Math.min( max, Number.isFinite( value ) ? value : min ) );
  const percent = max > min ? clampPercent( ( current - min ) / ( max - min ) * 100 ) : 0;
  return <span className={ 'public-progress-slider ' + className } data-disabled={ disabled ? 'true' : undefined } data-hidden={ disabled && hideWhenDisabled ? 'true' : undefined }
    style={ { '--public-progress-position': 'calc(' + percent + '% - ' + percent * .08 + 'px)' } as React.CSSProperties }>
    <input className="public-progress-native" type="range" min={ min } max={ max } step={ step } value={ current }
      disabled={ disabled } aria-label={ label } aria-valuetext={ valueText } onChange={ event => onChange( Number( event.currentTarget.value ) ) } />
    <span className="public-progress-visual" aria-hidden="true">
      <span className="public-progress-before" /><span className="public-progress-handle" /><span className="public-progress-after" />
    </span>
    <style jsx>{`
      .public-progress-slider{display:block;position:relative;width:100%;min-width:0;height:var(--tap-min,44px);min-height:44px;flex:none;border:0;box-shadow:none}
      .public-progress-native{position:absolute;inset:0;z-index:1;appearance:none;-webkit-appearance:none;display:block;width:100%;height:100%;margin:0;padding:0;border:0;box-shadow:none;opacity:0;background:transparent;cursor:pointer}
      .public-progress-native::-webkit-slider-runnable-track{height:100%;border:0;background:transparent}
      .public-progress-native::-moz-range-track{height:100%;border:0;background:transparent}
      .public-progress-native::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:var(--public-progress-handle-width,8px);height:var(--public-progress-handle-height,20px);margin-top:12px;border:0;background:transparent}
      .public-progress-native::-moz-range-thumb{width:var(--public-progress-handle-width,8px);height:var(--public-progress-handle-height,20px);border:0;background:transparent}
      .public-progress-visual{position:absolute;inset:0;display:block;pointer-events:none;border-radius:6px}
      .public-progress-before,.public-progress-after{position:absolute;top:50%;transform:translateY(-50%);height:var(--public-progress-height,8px);border:0;box-shadow:none;border-radius:999px}
      .public-progress-before{inset-inline-start:0;width:max(0px,calc(var(--public-progress-position) - var(--public-progress-gap,4px)));background:var(--public-brand-lime,#d1f470)}
      .public-progress-after{inset-inline-start:min(100%,calc(var(--public-progress-position) + var(--public-progress-handle-width,8px) + var(--public-progress-gap,4px)));inset-inline-end:0;background:var(--public-progress-track,#e9ede4)}
      .public-progress-handle{position:absolute;inset-inline-start:var(--public-progress-position);top:50%;transform:translateY(-50%);width:var(--public-progress-handle-width,8px);height:var(--public-progress-handle-height,20px);border-radius:var(--public-progress-handle-radius,3px);border:0;box-shadow:none;background:var(--public-brand-lime,#d1f470)}
      .public-progress-native:focus-visible+.public-progress-visual{outline:2px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
      .public-progress-slider[data-disabled=true]{opacity:.55}.public-progress-native:disabled{cursor:default}
      .public-progress-slider[data-hidden=true]{visibility:hidden}
      @media(forced-colors:active){.public-progress-before,.public-progress-handle{forced-color-adjust:none;background:Highlight}.public-progress-after{forced-color-adjust:none;background:CanvasText}.public-progress-native:focus+.public-progress-visual{outline:2px solid Highlight;outline-offset:2px}}
    `}</style>
  </span>;
}
