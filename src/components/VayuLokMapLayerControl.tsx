import React from 'react';
import { PublicProgressSlider } from './PublicProgress';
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
  return <div className="nc-map-layers" role="group" aria-label="Map layers">
    <button className="nc-map-switch" type="button" role="switch" aria-checked={ active } onClick={ onToggle }>
      <span className="nc-map-switch-label"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5"/></svg>{ label }</span>
      <span className="nc-map-switch-track" aria-hidden="true"><i /></span>
      <span className="nc-map-switch-state" aria-hidden="true">{ active ? 'On' : 'Off' }</span>
    </button>
    { mode === 'air' && <PublicSearchDropdown label="Heatmap layer" options={ airLayers } value={ airType } onChange={ key => { const match = airLayers.find( item => item.key === key ); if ( match ) onChooseAir( match.key ); } } searchPlaceholder="Search heatmap" /> }
    { active && <div className="nc-map-legend">
      <p>{ mode === 'air' ? selected?.note : 'Current precipitation · experimental provider coverage.' }</p>
      <div className="nc-map-opacity"><span>Heatmap opacity <strong data-wc-no-translate="true">{ opacity }%</strong></span><PublicProgressSlider min={ 20 } max={ 100 } value={ opacity } onChange={ onOpacityChange } aria-label="Heatmap opacity" valueText={ opacity + '%' } /></div>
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
      .nc-map-switch:focus-visible{outline:2px solid var(--public-brand-green,#1a3a2a);outline-offset:2px}
      .nc-map-layers :global(.public-picker){min-width:0;width:100%}
      .nc-map-layers :global(.public-picker-trigger){min-width:0;min-height:44px;width:100%;box-sizing:border-box;border:0;box-shadow:none;font-size:14px;white-space:normal;overflow-wrap:anywhere}
      .nc-map-layers :global(.public-picker-label){white-space:normal;overflow-wrap:anywhere;min-width:0}
      .nc-map-layers :global(.public-picker-list button){white-space:normal;overflow-wrap:anywhere}
      .nc-map-legend{display:grid;gap:4px;padding:4px 0 0;min-width:0;color:#536259;font-size:12px;line-height:1.45}
      .nc-map-legend p{margin:0;overflow-wrap:anywhere}
      .nc-map-opacity{display:grid;min-width:0;gap:0}.nc-map-opacity>span{display:flex;justify-content:space-between;gap:5px;flex-wrap:wrap}
      @media(forced-colors:active){.nc-map-switch[aria-checked=true] .nc-map-switch-track{background:Highlight}.nc-map-switch-track{border:1px solid ButtonText}.nc-map-switch-track i{border:1px solid ButtonText}}
    `}</style>
  </div>;
}
