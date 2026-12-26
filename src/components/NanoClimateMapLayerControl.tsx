import React from 'react';
import { PublicProgressSlider } from './PublicProgress';
import Switch from './ui/Switch';
import Select from './ui/Select';
import type { AirHeatmapLayer, AirHeatmapType } from './NanoClimateLive.helpers';

interface Props {
  mode: 'air' | 'weather';
  airLayers: readonly AirHeatmapLayer[];
  airType: AirHeatmapType;
  active: boolean;
  onChooseAir: ( type: AirHeatmapType ) => void;
  onToggle: () => void;
  opacity: number;
  onOpacityChange: ( value: number ) => void;
  weatherNote?: string;
  airNote?: string;
}

/** Selection is local UI state. Only the parent switch starts an existing provider overlay. */
export default function NanoClimateMapLayerControl( { mode, airLayers, airType, active, onChooseAir, onToggle, opacity, onOpacityChange, weatherNote, airNote }: Props ) {
  const selected = airLayers.find( item => item.key === airType );
  const label = mode === 'air' ? 'Heatmap' : 'Precipitation';
  return <div className="nc-map-layers" role="group" aria-label="Map layers">
    <Switch checked={ active } onChange={ () => onToggle() }>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5"/></svg>{ label }
    </Switch>
    { mode === 'air' && <Select label="Heatmap layer" menuClassName="public-checkout-select" options={airLayers.map(item=>({value:item.key,label:item.label}))} value={ airType } onChange={ key => { const match = airLayers.find( item => item.key === key ); if ( match ) onChooseAir( match.key ); } } /> }
    { active && <div className="nc-map-legend">
      <p>{ mode === 'air' ? [ selected?.note, airNote ].filter( Boolean ).join( ' ' ) : ( weatherNote || 'Current precipitation' ) }</p>
      <div className="nc-map-opacity"><span>Heatmap opacity <strong data-wc-no-translate="true">{ opacity }%</strong></span><PublicProgressSlider min={ 20 } max={ 100 } value={ opacity } onChange={ onOpacityChange } aria-label="Heatmap opacity" valueText={ opacity + '%' } /></div>
    </div> }
    <style jsx>{`
      .nc-map-layers{display:grid;gap:6px;min-width:0;width:100%;color:var(--public-brand-green,#1a1a1a)}
      .nc-map-legend{display:grid;gap:4px;padding:4px 0 0;min-width:0;color:#536259;font-size:max(12px,var(--public-phone-text-floor));line-height:1.45}
      .nc-map-legend p{margin:0;overflow-wrap:anywhere}
      .nc-map-opacity{display:grid;min-width:0;gap:0}.nc-map-opacity>span{display:flex;justify-content:space-between;gap:5px;flex-wrap:wrap}
    `}</style>
  </div>;
}
