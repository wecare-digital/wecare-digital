import React, { useId } from 'react';
import { HEALTH_PERSONAS } from './VayuLokLive.helpers';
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
    <div className="vl-health-rail" role="group" aria-label="Health guidance groups">
      { groups.map( group => <button type="button" key={ group.id } aria-pressed={ group.id === selected.id } aria-label={ LABELS[ group.id ]?.join( ': ' ) || group.label } onClick={ () => onSelect( group.id ) }>
        <GroupIcon group={ group.id }/><span>{ LABELS[ group.id ]?.[ 0 ] || group.label }</span>
      </button> ) }
    </div>
    <div className="vl-health-recommendation" aria-live="polite">
      <h4><GroupIcon group={ selected.id }/>{ LABELS[ selected.id ]?.[ 1 ] || selected.label }</h4>
      <p>{ selected.recommendation }</p>
    </div>
    <style jsx>{`
      .vl-health-guidance{margin:0;padding:24px 0;min-width:0}
      .vl-health-title{display:flex;align-items:center;gap:10px;margin:0 0 16px;color:var(--public-heading);font-family:var(--font-sans);font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
      .vl-health-title :global(svg),.vl-health-recommendation h4 :global(svg){color:var(--public-brand-green)}
      .vl-health-rail{display:flex;gap:8px;overflow-x:auto;max-width:100%;min-width:0;padding:4px 4px 12px;scrollbar-width:thin;scrollbar-color:var(--public-brand-lime) #edf0e9;scroll-snap-type:x proximity;scroll-padding-inline:4px;overscroll-behavior-x:contain}
      .vl-health-rail button{display:flex;flex:1 0 116px;min-width:116px;min-height:88px;flex-direction:column;align-items:center;justify-content:center;gap:8px;border:0;border-radius:8px;background:#f3f5f0;padding:12px 8px;text-align:center;font:inherit;font-size:var(--public-supporting-size);font-weight:600;color:var(--public-brand-green);scroll-snap-align:start;cursor:pointer}
      .vl-health-rail button[aria-pressed=true]{background:var(--public-brand-lime)}
      .vl-health-rail button:not([aria-pressed=true]):hover{background:var(--public-hover-surface)}
      .vl-health-rail button:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
      .vl-health-rail::-webkit-scrollbar{height:6px}.vl-health-rail::-webkit-scrollbar-thumb{background:var(--public-brand-lime);border-radius:999px}
      .vl-health-recommendation{margin-top:12px;padding:20px;border-radius:8px;background:var(--public-hover-surface);color:var(--public-body);overflow-wrap:anywhere}
      .vl-health-recommendation h4{display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--public-heading);font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
      .vl-health-recommendation p{margin:0;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking)}
      @media(max-width:767px){.vl-health-title,.vl-health-recommendation h4{font-size:var(--public-mobile-card-size)}.vl-health-recommendation{padding:16px}}
      @media(max-width:279px){.vl-health-recommendation{padding:12px}}
      .vl-health-guidance,.vl-health-title,.vl-health-recommendation,.vl-health-recommendation h4{min-width:0;max-width:100%;overflow-wrap:anywhere;white-space:normal;word-break:normal}
      .vl-health-rail button>span{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
      .vl-health-title,.vl-health-recommendation h4{align-items:flex-start}
      @media(max-width:700px){.vl-health-rail{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,96px),1fr));overflow:visible;padding:4px 0 12px}.vl-health-rail button{min-width:0;min-height:80px}}
      .vl-health-recommendation p{max-width:var(--public-reading-max);overflow-wrap:anywhere}

      @media(forced-colors:active){.vl-health-rail{scrollbar-color:auto}.vl-health-rail button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-2px}}
    `}</style>
  </section>;
}
