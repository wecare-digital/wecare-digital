import React, { useId } from 'react';
import { HEALTH_PERSONAS } from './VayuLokLive.helpers';
import PublicSearchDropdown from './PublicSearchDropdown';
import type { AirState, HealthPersonaDefinition } from './VayuLokLive.types';

const LABELS: Record<string, [string, string]> = {
  general: ['Everyone', 'General population'],
  elderly: ['Older adults', 'Older adults'],
  respiratory: ['Lung health', 'People with lung disease'],
  heart: ['Heart health', 'People with heart disease'],
  athletes: ['Athletes', 'Athletes'],
  pregnant: ['Pregnancy', 'Pregnant women'],
  children: ['Children', 'Children'],
};
export default function VayuLokHealthGuidance( { recommendations, selectedId, onSelect, title = 'Health guidance' }: {
  recommendations?: AirState['healthRecommendations']; selectedId: string; onSelect: ( id: string ) => void; title?: string;
} ) {
  const id = useId();
  const groups = HEALTH_PERSONAS.map( group => ( { ...group, recommendation: recommendations?.[ group.apiKey ] } ) )
    .filter( ( group ): group is HealthPersonaDefinition & { recommendation: string } => typeof group.recommendation === 'string' && Boolean( group.recommendation.trim() ) );
  const selected = groups.find( group => group.id === selectedId ) || groups.find( group => group.id === 'general' ) || groups[ 0 ];
  if ( !selected ) return null;
  return <section className="vl-health-guidance" aria-labelledby={ id }>
    <div className="vl-health-header"><h3 id={ id } className="vl-health-title">{ title }</h3>
    { groups.length > 1 && <div className="vl-health-picker">
      <PublicSearchDropdown label="Health guidance group" value={ selected.id } options={ groups.map( group => ( { key: group.id, label: LABELS[ group.id ]?.[ 0 ] || group.label, searchText: LABELS[ group.id ]?.[ 1 ] } ) ) } onChange={ onSelect } searchPlaceholder="Find a group" />
    </div> }</div>
    <div className="vl-health-recommendation" aria-live="polite">
      { groups.length === 1 && <h4>{ LABELS[ selected.id ]?.[ 1 ] || selected.label }</h4> }
      <p>{ selected.recommendation }</p>
    </div>
    <style jsx>{`
      .vl-health-guidance{margin:0 0 16px;padding:14px;border:1px solid var(--public-hairline);border-radius:var(--radius-xl,14px);background:var(--public-bg);min-width:0}
      .vl-health-title{display:flex;align-items:center;gap:10px;margin:0;color:var(--public-heading);font-family:var(--font-sans);font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
      .vl-health-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 12px}.vl-health-header>.vl-health-title{flex:1 1 140px}
      .vl-health-picker{min-width:min(100%,240px);max-width:100%;flex:0 1 264px}
      @media(max-width:600px){.vl-health-picker{flex:1 1 100%;min-width:0}}
      .vl-health-picker :global(.public-picker-label){word-break:normal;overflow-wrap:normal;white-space:normal}
      .vl-health-picker :global(.public-picker-trigger){flex-wrap:wrap}
      .vl-health-picker :global(.public-picker-label){flex:1 1 90px;overflow-wrap:anywhere}
      .vl-health-picker :global(.public-picker-trigger){border:0;border-radius:0;border-bottom:2px solid var(--public-search-underline);background:transparent;min-height:44px}
      .vl-health-picker :global(.public-picker-panel){max-width:100%;min-width:0}
      .vl-health-recommendation{margin-top:8px;padding:10px 0 0;border-top:1px solid var(--public-hairline);color:var(--public-body);overflow-wrap:anywhere}
      .vl-health-recommendation h4{display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--public-heading);font-size:var(--public-supporting-size);font-weight:600;line-height:var(--public-body-leading);letter-spacing:0}
      .vl-health-recommendation p{margin:0;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking)}
      @media(max-width:767px){.vl-health-title{font-size:var(--public-mobile-card-size)}.vl-health-guidance{padding:14px}}
      @media(max-width:279px){.vl-health-guidance{padding:8px}.vl-health-title{gap:6px}}
      .vl-health-guidance,.vl-health-title,.vl-health-recommendation,.vl-health-recommendation h4{min-width:0;max-width:100%;overflow-wrap:anywhere;white-space:normal;word-break:normal}
      .vl-health-title,.vl-health-recommendation h4{align-items:flex-start}
      .vl-health-recommendation p{max-width:var(--public-reading-max);overflow-wrap:anywhere}


    `}</style>
  </section>;
}
