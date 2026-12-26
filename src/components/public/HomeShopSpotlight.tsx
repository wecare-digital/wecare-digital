import React, { useEffect, useRef, useState } from 'react';
import IconButton from '../ui/IconButton';
import { REDUCED_MOTION_QUERY, prefersReducedMotion } from '../../lib/motion';
import { ShopCard, SHOP_CARD_SLOTS } from '../ShopCard';
import { cataloguePaletteBySlug, VISA_DIRECTORY_HREF, type ShopDisplayListing } from '../../lib/publicCatalogueOrder';

const HOLD_MS = 6500;
const SLIDE_MS = 420;
const DIRECTIONS = [[1,0],[0,1],[-1,0],[0,-1]] as const;

export default function HomeShopSpotlight({ listings, visaCount }: { listings: ShopDisplayListing[]; visaCount: number }) {
  const [index, setIndex] = useState(0);
  const [previous, setPrevious] = useState<number | null>(null);
  const [vector, setVector] = useState<readonly [number,number]>(DIRECTIONS[0]);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true); // Static, usable first paint/SSR.
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const region = useRef<HTMLDivElement | null>(null);
  const touchStart = useRef<{x:number;y:number} | null>(null);
  const nextDirection = useRef(0);
  const paletteMap = React.useMemo(() => cataloguePaletteBySlug(listings, SHOP_CARD_SLOTS), [listings]);
  const current = listings[index];
  const accent = current ? paletteMap.get(current.slug)?.accent : undefined;
  useEffect(() => {
    const media = window.matchMedia(REDUCED_MOTION_QUERY);
    const preference = () => setReduced(prefersReducedMotion());
    const visibility = () => setPageVisible(!document.hidden);
    preference(); visibility();
    media.addEventListener('change', preference);
    document.addEventListener('visibilitychange', visibility);
    const observer = typeof IntersectionObserver === 'undefined' ? undefined :
      new IntersectionObserver(entries => setVisible(entries[0].isIntersecting && entries[0].intersectionRatio >= .25), {threshold:[0,.25]});
    if (observer && region.current) observer.observe(region.current);
    return () => {observer?.disconnect();media.removeEventListener('change', preference);document.removeEventListener('visibilitychange', visibility)};
  }, []);
  function move(delta: number, direction: readonly [number,number]) {
    if (listings.length < 2 || previous !== null) return;
    setVector(direction);
    if (!reduced) setPrevious(index);
    setIndex((index + delta + listings.length) % listings.length);
  }
  useEffect(() => {
    if (previous === null) return;
    if (reduced) {setPrevious(null);return}
    const timer = window.setTimeout(() => setPrevious(null), SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [previous,reduced]);
  useEffect(() => {
    if (paused || reduced || !visible || !pageVisible || hover || focused || touching || previous !== null || listings.length < 2) return;
    const timer = window.setTimeout(() => {
      const direction = DIRECTIONS[nextDirection.current++ % DIRECTIONS.length];
      setVector(direction);
      setPrevious(index);
      setIndex((index + 1) % listings.length);
    }, HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [paused,reduced,visible,pageVisible,hover,focused,touching,previous,index,listings.length]);
  const running = !(paused || reduced || !visible || !pageVisible || hover || focused || touching) && listings.length > 1;
  if (!current) return null;
  return <div className="home-who-right" style={{'--active-slot-accent':accent,'--slide-x':vector[0]*100+'%','--slide-y':vector[1]*100+'%'} as React.CSSProperties}>
    <div className="spot-head">
      <h3 className="spot-heading" id="home-services-title">Our services<span key={index+'-'+running} className={'spot-progress'+(running?' is-running':'')} aria-hidden="true"/></h3>
      {listings.length>1 && <IconButton size="sm" appearance="public" className="spot-pause" ariaLabel={paused?'Resume automatic product rotation':'Pause automatic product rotation'} aria-pressed={paused}
        title={paused?'Resume automatic product rotation':'Pause automatic product rotation'} onClick={()=>setPaused(value=>!value)} disabled={reduced}>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
          {paused?<path d="M8 5l12 7-12 7z"/>:<path d="M7 5h4v14H7zM14 5h4v14h-4z"/>}
        </svg>
      </IconButton>}
    </div>
    <div ref={region} className="home-spotlight" role="region" aria-roledescription="carousel" aria-labelledby="home-services-title"
      tabIndex={0}
      onPointerEnter={event=>{if(event.pointerType==='mouse')setHover(true)}}
      onPointerLeave={()=>setHover(false)}
      onFocus={()=>setFocused(true)}
      onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setFocused(false)}}
      onKeyDown={event=>{
        if(event.target!==event.currentTarget)return;
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
        event.preventDefault();
        const n=event.key==='ArrowRight'||event.key==='ArrowDown'?1:-1;
        move(n,event.key==='ArrowUp'||event.key==='ArrowDown'?[0,n]:[n,0]);
      }}
      onTouchStart={e=>{const t=e.touches[0];if(t){touchStart.current={x:t.clientX,y:t.clientY};setTouching(true)}}}
      onTouchCancel={()=>{touchStart.current=null;setTouching(false)}}
      onTouchEnd={e=>{
        const start=touchStart.current,t=e.changedTouches[0];
        touchStart.current=null;setTouching(false);
        if(start&&t){const dx=start.x-t.clientX,dy=start.y-t.clientY;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)){const n=dx>0?1:-1;move(n,[n,0])}}
      }}>
      <div className="spot-track" data-spotlight-index={index} data-spotlight-count={listings.length}>
        {/* Only the card on screen, plus the one sliding out, is in the page. */}
        {listings.map((listing,i)=>{
          const active=i===index, leaving=i===previous;
          if(!active&&!leaving) return null;
          return <div key={listing.slug} className={'spot-slide'+(active?' is-active':'')+(leaving?' is-leaving':'')+(active&&previous!==null?' is-entering':'')}
            aria-hidden={!active} inert={!active}>
            <ShopCard listing={listing} query="" palette={paletteMap.get(listing.slug)} headingLevel={4} spotlight
              description={listing.href===VISA_DIRECTORY_HREF?`Visa preparation · ${visaCount} destinations`:undefined}/>
          </div>
        })}
      </div>
    </div>
    <style jsx>{`
      .home-who-right{min-width:0}
      .spot-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-block-end:20px}
      .spot-heading{position:relative;margin:0;padding-block-end:12px;font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading);overflow-wrap:anywhere}
      .spot-heading::after,.spot-progress{content:'';position:absolute;inset-inline-start:0;bottom:0;width:56px;max-width:100%;height:4px;border-radius:4px}
      .spot-heading::after{background:var(--active-slot-accent,#f8d477);opacity:.3}
      .spot-progress{background:var(--active-slot-accent,#f8d477);transform-origin:left center;z-index:1}
      .home-spotlight{position:relative;min-width:0;touch-action:pan-y;border-radius:13px}
      .home-spotlight:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      .spot-track{display:grid;overflow:hidden;isolation:isolate;border-radius:13px;min-width:0}
      .spot-slide{grid-area:1/1;display:flex;min-width:0;visibility:hidden;pointer-events:none}
      .spot-slide.is-active,.spot-slide.is-leaving{visibility:visible}
      .spot-slide.is-active{pointer-events:auto;z-index:2}
      .spot-slide :global(.shop-card[data-shop-spotlight]){min-height:406px}
      .spot-slide.is-leaving{z-index:1}
      .spot-head :global(.spot-pause){flex:none;display:grid;place-items:center;inline-size:44px;block-size:44px;min-inline-size:44px;border-radius:50%;border:1px solid var(--active-slot-accent,#f8d477);background:#fff;color:var(--public-brand-green);cursor:pointer;padding:0}
      .spot-head :global(.spot-pause:disabled){visibility:hidden}
      .spot-head :global(.spot-pause:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:3px}
      @media(prefers-reduced-motion:no-preference){
        .spot-slide.is-entering{animation:spot-in .42s cubic-bezier(.16,1,.3,1) both}
        .spot-slide.is-leaving{animation:spot-out .42s cubic-bezier(.16,1,.3,1) both}
        .spot-progress.is-running{animation:spot-fill 6.5s linear both}
        @keyframes spot-fill{from{transform:scaleX(.08)}to{transform:scaleX(1)}}
        @keyframes spot-in{from{transform:translate(var(--slide-x),var(--slide-y))}to{transform:none}}
        @keyframes spot-out{from{transform:none}to{transform:translate(calc(-1 * var(--slide-x)),calc(-1 * var(--slide-y)))}}
      }
      @media(forced-colors:active){.home-spotlight :global(.spot-pause){border:1px solid ButtonText;color:ButtonText;background:ButtonFace}.spot-progress{background:CanvasText}}
    `}</style>
  </div>;
}
