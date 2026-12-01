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
function GroupIcon( { group }: { group: string } ) {
  const paths: Record<string, React.ReactNode> = {
    general: <><circle cx="9" cy="7" r="3"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 4a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5v2"/></>,
    elderly: <><circle cx="10" cy="4" r="2"/><path d="m7 21 2-7-2-4 4-3 4 5h4M11 14l3 7M19 21v-8a2 2 0 0 0-4 0"/></>,
    respiratory: <path d="M12 3v8m0 0-3 3m3-3 3 3M9 6C6 4 2 11 2 17c0 3 4 4 7 2l3-3m3-10c3-2 7 5 7 11 0 3-4 4-7 2l-3-3"/>,
    heart: <><path d="M20.8 5.8a5 5 0 0 0-8.8 2 5 5 0 0 0-8.8-2C-1 10 6 17 12 21c6-4 13-11 8.8-15.2Z"/><path d="M3 12h5l2-4 3 8 2-4h6"/></>,
    athletes: <><circle cx="18" cy="4" r="2"/><path d="m3 11 5-2 4-3 4 5 5 1m-9-4-3 7 5 2 1 5M9 15l-5 6"/></>,
    pregnant: <><circle cx="11" cy="4" r="2"/><path d="M10 7c-3 3-4 7-4 11h4l1 4m1-15c4 0 7 4 7 8 0 2-2 3-5 3l-1 4M9 12l5 4"/></>,
    children: <><circle cx="12" cy="7" r="4"/><path d="M9 3c0-2 4-3 4 0M5 14l3-2 4 3 4-3 3 2-2 6H7Zm4 3 3 2 3-2"/></>,
  };
  return <svg className="vl-health-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{ paths[ group ] || paths.general }<style jsx>{`.vl-health-icon{width:28px;height:28px;flex:0 0 auto;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}`}</style></svg>;
}
export default function VayuLokHealthGuidance( { recommendations, selectedId, onSelect, title = 'Health guidance' }: {
  recommendations?: AirState['healthRecommendations']; selectedId: string; onSelect: ( id: string ) => void; title?: string;
} ) {
  const id = useId();
  const groups = HEALTH_PERSONAS.map( group => ( { ...group, recommendation: recommendations?.[ group.apiKey ] } ) )
    .filter( ( group ): group is HealthPersonaDefinition & { recommendation: string } => typeof group.recommendation === 'string' && Boolean( group.recommendation.trim() ) );
  const selected = groups.find( group => group.id === selectedId ) || groups.find( group => group.id === 'general' ) || groups[ 0 ];
  if ( !selected ) return null;
  return <section className="vl-health-guidance" aria-labelledby={ id }>
    <h3 id={ id } className="vl-health-title"><GroupIcon group="heart" />{ title }</h3>
    { groups.length > 1 && <div className="vl-health-picker">
      <PublicSearchDropdown label="Health guidance group" value={ selected.id } options={ groups.map( group => ( { key: group.id, label: LABELS[ group.id ]?.[ 0 ] || group.label, searchText: LABELS[ group.id ]?.[ 1 ] } ) ) } onChange={ onSelect } searchPlaceholder="Find a group" />
    </div> }
    <div className="vl-health-recommendation" aria-live="polite">
      <h4><GroupIcon group={ selected.id }/>{ LABELS[ selected.id ]?.[ 1 ] || selected.label }</h4>
      <p>{ selected.recommendation }</p>
    </div>
    <style jsx>{`
      .vl-health-guidance{margin:0 0 24px;padding:18px;border:1px solid var(--public-hairline);border-radius:var(--radius-xl,14px);background:var(--public-bg);min-width:0}
      .vl-health-title{display:flex;align-items:center;gap:10px;margin:0 0 16px;color:var(--public-heading);font-family:var(--font-sans);font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
      .vl-health-title :global(svg),.vl-health-recommendation h4 :global(svg){color:var(--public-brand-green)}
      .vl-health-picker{min-width:0;max-width:100%;width:min(100%,300px)}
      .vl-health-picker :global(.public-picker-trigger){border:0;border-radius:0;border-bottom:2px solid var(--public-search-underline);background:transparent;min-height:44px}
      .vl-health-picker :global(.public-picker-panel){max-width:100%;min-width:0}
      .vl-health-recommendation{margin-top:12px;padding:12px 0 0;border-top:1px solid var(--public-hairline);color:var(--public-body);overflow-wrap:anywhere}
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
