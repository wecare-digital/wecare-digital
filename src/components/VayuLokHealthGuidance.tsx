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
    <div className="vl-health-header"><h3 id={ id } className="vl-health-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z M8.5 12l2.5 2.5 4.5-5"/></svg>{ title }</h3>
    { groups.length > 1 && <div className="vl-health-picker">
      <span className="vl-health-field-label">Population group</span>
      <PublicSearchDropdown label="Health guidance group" value={ selected.id } options={ groups.map( group => ( { key: group.id, label: LABELS[ group.id ]?.[ 0 ] || group.label, searchText: LABELS[ group.id ]?.[ 1 ] } ) ) } onChange={ onSelect } searchPlaceholder="Find a group" />
    </div> }</div>
    <div className="vl-health-recommendation" aria-live="polite">
      { groups.length === 1 && <h4>{ LABELS[ selected.id ]?.[ 1 ] || selected.label }</h4> }
      <p>{ selected.recommendation }</p>
    </div>
    <style jsx>{`
      .vl-health-guidance{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin:0;padding:22px 0 24px;border:0;border-bottom:2px solid var(--public-brand-lime);border-radius:0;background:var(--public-bg);min-width:0}
      .vl-health-header{display:grid;grid-template-columns:minmax(0,1fr) minmax(230px,330px);gap:12px 28px;align-items:start;min-width:0}
      .vl-health-title{display:flex;align-items:center;gap:12px;margin:0;font-size:var(--public-card-size);line-height:1.27;font-weight:var(--public-card-weight);color:var(--public-heading);letter-spacing:var(--public-card-tracking)}
      .vl-health-title svg{width:27px;height:27px;flex:none;stroke:var(--public-brand-green);fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .vl-health-picker{min-width:0;max-width:100%}
      .vl-health-field-label{display:block;color:var(--public-brand-green);font-size:16px;font-weight:600;line-height:1.45}
      .vl-health-picker :global(.public-picker-trigger){background:transparent;border:0;border-bottom:2px solid var(--public-brand-lime);border-radius:0;min-height:54px;padding:7px 0}
      .vl-health-recommendation{border:0;margin:0;padding:0;min-width:0;max-width:940px}
      .vl-health-recommendation p{margin:2px 0 0;font-size:20px;line-height:1.5;color:var(--public-body);overflow-wrap:break-word;word-break:normal}
      .vl-health-recommendation h4{font-size:16px;margin:0 0 6px;color:var(--public-brand-green)}
      @media(max-width:767px){.vl-health-guidance{padding:16px 0 20px;gap:9px}.vl-health-header{grid-template-columns:minmax(0,1fr);gap:9px}.vl-health-recommendation p{line-height:1.45}}
    `}</style>
  </section>;
}
