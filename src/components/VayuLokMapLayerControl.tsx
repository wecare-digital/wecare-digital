import React from 'react';
import PublicSearchDropdown from './PublicSearchDropdown';
import type { AirHeatmapLayer, AirHeatmapType } from './VayuLokLive.helpers';

interface Props {
  mode: 'air' | 'weather';
  airLayers: readonly AirHeatmapLayer[];
  airType: AirHeatmapType;
  active: boolean;
  onChooseAir: ( type: AirHeatmapType ) => void;
  onToggle: () => void;
  opacity: number;
  onOpacityChange: ( value: number ) => void;
}

/** Selection is local UI state. Only the parent switch starts an existing provider overlay. */
export default function VayuLokMapLayerControl( { mode, airLayers, airType, active, onChooseAir, onToggle, opacity, onOpacityChange }: Props ) {
  const selected = airLayers.find( item => item.key === airType );
  const label = mode === 'air' ? 'Heatmap' : 'Precipitation';
  const progress = Math.max( 0, Math.min( 100, ( opacity - 20 ) * 1.25 ) );
  return <div className="nc-map-layers" role="group" aria-label="Map layers">
    <button className="nc-map-switch" type="button" role="switch" aria-checked={ active } onClick={ onToggle }>
      <span className="nc-map-switch-label"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5"/></svg>{ label }</span>
      <span className="nc-map-switch-track" aria-hidden="true"><i /></span>
      <span className="nc-map-switch-state" aria-hidden="true">{ active ? 'On' : 'Off' }</span>
    </button>
    { mode === 'air' && <PublicSearchDropdown label="Heatmap layer" options={ airLayers } value={ airType } onChange={ key => { const match = airLayers.find( item => item.key === key ); if ( match ) onChooseAir( match.key ); } } searchPlaceholder="Search heatmap" /> }
    { active && <div className="nc-map-legend">
      <p>{ mode === 'air' ? selected?.note : 'Current precipitation · experimental provider coverage.' }</p>
      <label className="nc-map-opacity"><span>Heatmap opacity <strong data-wc-no-translate="true">{ opacity }%</strong></span><input type="range" min={ 20 } max={ 100 } step={ 1 } value={ opacity } style={ { '--nc-opacity-progress': progress + '%' } as React.CSSProperties } aria-label="Heatmap opacity" aria-valuetext={ opacity + '%' } onChange={ event => onOpacityChange( Number( event.currentTarget.value ) ) } /></label>
    </div> }
    <style jsx>{`
      .nc-map-layers{display:grid;gap:6px;min-width:0;width:100%;color:var(--public-brand-green,#1a3a2a)}
      .nc-map-switch{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;min-height:44px;width:100%;box-sizing:border-box;padding:7px 0;border:0;box-shadow:none;background:transparent;color:inherit;text-align:start;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
      .nc-map-switch:hover,.nc-map-switch:active{background:transparent;border:0;box-shadow:none;transform:none}
      .nc-map-switch-label{display:flex;align-items:center;gap:7px;flex:1;min-width:0;overflow-wrap:anywhere}
      .nc-map-switch-label svg{width:18px;height:18px;flex:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;fill:none}
      .nc-map-switch-track{display:block;position:relative;width:34px;height:20px;flex:0 0 34px;border-radius:99px;background:#e0e5db;border:0;box-sizing:border-box}
      .nc-map-switch-track i{display:block;position:absolute;top:3px;inset-inline-start:3px;width:14px;height:14px;background:#fff;border:0;border-radius:50%;box-shadow:none}
      .nc-map-switch[aria-checked=true] .nc-map-switch-track{background:var(--public-brand-lime,#d1f470)}
      .nc-map-switch[aria-checked=true] .nc-map-switch-track i{inset-inline-start:17px;background:#1a3a2a}
      .nc-map-switch-state{flex:none;min-width:21px;font-size:12px;color:#536259}
      .nc-map-switch:focus-visible,.nc-map-opacity input:focus-visible{outline:2px solid var(--public-brand-green,#1a3a2a);outline-offset:2px}
      .nc-map-layers :global(.public-picker){min-width:0;width:100%}
      .nc-map-layers :global(.public-picker-trigger){min-width:0;min-height:44px;width:100%;box-sizing:border-box;border:0;box-shadow:none;font-size:14px;white-space:normal;overflow-wrap:anywhere}
      .nc-map-layers :global(.public-picker-label){white-space:normal;overflow-wrap:anywhere;min-width:0}
      .nc-map-layers :global(.public-picker-list button){white-space:normal;overflow-wrap:anywhere}
      .nc-map-legend{display:grid;gap:4px;padding:4px 0 0;min-width:0;color:#536259;font-size:12px;line-height:1.45}
      .nc-map-legend p{margin:0;overflow-wrap:anywhere}
      .nc-map-opacity{display:grid;min-width:0;gap:0}.nc-map-opacity>span{display:flex;justify-content:space-between;gap:5px;flex-wrap:wrap}
      .nc-map-opacity input{--nc-slider-direction:to right;appearance:none;-webkit-appearance:none;display:block;width:100%;min-width:0;height:44px;margin:0;padding:0;border:0;box-shadow:none;background:transparent;accent-color:var(--public-brand-lime,#d1f470);cursor:pointer}
      .nc-map-opacity input:dir(rtl){--nc-slider-direction:to left}
      .nc-map-opacity input::-webkit-slider-runnable-track{height:7px;border:0;box-shadow:none;border-radius:99px;background:linear-gradient(var(--nc-slider-direction),var(--public-brand-lime,#d1f470) 0 var(--nc-opacity-progress),#e0e5db var(--nc-opacity-progress) 100%)}
      .nc-map-opacity input::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;margin-top:-4.5px;width:16px;height:16px;border:0;border-radius:50%;box-shadow:none;background:radial-gradient(circle at center,var(--public-brand-green,#1a3a2a) 0 2px,var(--public-brand-lime,#d1f470) 2.5px)}
      .nc-map-opacity input::-moz-range-track{height:7px;border:0;box-shadow:none;border-radius:99px;background:#e0e5db}
      .nc-map-opacity input::-moz-range-progress{height:7px;border:0;box-shadow:none;border-radius:99px;background:var(--public-brand-lime,#d1f470)}
      .nc-map-opacity input::-moz-range-thumb{width:16px;height:16px;border:0;border-radius:50%;box-shadow:none;background:radial-gradient(circle at center,var(--public-brand-green,#1a3a2a) 0 2px,var(--public-brand-lime,#d1f470) 2.5px)}
      @media(forced-colors:active){.nc-map-switch[aria-checked=true] .nc-map-switch-track{background:Highlight}.nc-map-switch-track{border:1px solid ButtonText}.nc-map-switch-track i{border:1px solid ButtonText}.nc-map-opacity input{appearance:auto;-webkit-appearance:auto;accent-color:Highlight}.nc-map-opacity input::-webkit-slider-thumb{appearance:auto;-webkit-appearance:auto;background:Highlight}.nc-map-opacity input::-moz-range-thumb{background:Highlight}}
    `}</style>
  </div>;
}
