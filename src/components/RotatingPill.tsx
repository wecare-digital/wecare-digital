import React, { useEffect, useRef, useState } from 'react';
import { createHeroRotationClock, heroWordAt } from '../lib/publicHeroRotation';
import Button from './ui/Button';

/**
 * THE ROTATING LIME PILL, EXTRACTED SO EVERY HERO SHARES ONE IMPLEMENTATION.
 *
 * The home hero, the Grahak OS hero, the Nano Climate hero and the shared RotatingHero each
 * hand-rolled the SAME mechanism and the SAME CSS: a lime pill in the headline that cycles a
 * word every 2400ms, a dot in the pill's hue, an sr-only copy of the full word list, a width
 * reserved for the longest word. All heroes share the original entrance timings.
 *
 * The component owns the pill markup and its scoped styles. The finite
 * CSS entrance starts on mount, not on hydration, retries or word changes.
 *
 * A one-element words array stays static. Multiword heroes cycle continuously.
 * The pill itself is the accessible stop/resume control, without a second
 * visible button. The grid reserves the full word set; reduced motion stays static.
 */

export interface CycleWord {
  word: string;
  /** Pill background tint for this word. */
  tint: string;
  /** Saturated dot of the same hue. */
  dot: string;
}

interface RotatingPillProps {
  words: CycleWord[];
  /**
   * When set, the pill drops to its OWN LINE (display:block, width fit-content) below 375px. The
   * Grahak OS hero needs this: its headline reads "Reach customers / across <pill>", and the
   * pill's width swings ~146px between "SMS" and "WhatsApp", which re-breaks the line and changes
   * the h1's height on every rotation on a narrow screen. Giving the pill its own line below the
   * threshold holds the line count constant. Omit for heroes that do not need it.
   */
  blockBelow?: number;
}

const RotatingPill: React.FC<RotatingPillProps> = ( { words, blockBelow } ) => {
  const [ cycleIndex, setCycleIndex ] = useState( 0 );
  const [ paused, setPaused ] = useState( false );
  const markRef = useRef<HTMLSpanElement>( null );
  const cycleRef = useRef<HTMLSpanElement>( null );
  const rotatedRef = useRef( false );

  // Normal foreground browsing rotates indefinitely. A deliberate press of
  // the pill stops until the next press, even after focus moves elsewhere.
  // Off-screen pills, hidden tabs and reduced motion suspend the clock without resetting
  // the user's explicit pause or catching up missed ticks.
  useEffect( () => {
    if ( paused || words.length <= 1 ) return undefined;
    const media = typeof window.matchMedia === 'function' ? window.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
    const mark = markRef.current;
    let visible = true;
    const canRotate = () => visible && !media?.matches && document.visibilityState !== 'hidden';
    const clock = createHeroRotationClock(
      ( tick, delay ) => window.setInterval( tick, delay ),
      timer => window.clearInterval( timer ),
      () => {
        if ( canRotate() ) setCycleIndex( index => ( index + 1 ) % words.length );
      },
    );
    const sync = () => clock.sync( canRotate() );
    // No periodic layout reads. The observer stops the clock when the headline
    // is outside the viewport, including scroll and native WebView resizing.
    const observer = mark && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver( entries => {
        visible = entries.some( entry => entry.isIntersecting && entry.intersectionRatio > 0 );
        sync();
      } ) : null;
    if ( observer && mark ) {
      const bounds = mark.getBoundingClientRect();
      visible = bounds.bottom > 0 && bounds.top < window.innerHeight && bounds.right > 0 && bounds.left < window.innerWidth;
      observer.observe( mark );
    }
    sync();
    document.addEventListener( 'visibilitychange', sync );
    if ( media?.addEventListener ) media.addEventListener( 'change', sync );
    else media?.addListener?.( sync );
    return () => {
      observer?.disconnect();
      clock.stop();
      document.removeEventListener( 'visibilitychange', sync );
      if ( media?.removeEventListener ) media.removeEventListener( 'change', sync );
      else media?.removeListener?.( sync );
    };
  }, [ words.length, paused ] );

  const active = words.length ? cycleIndex % words.length : 0;

  // Width glide: once the clock has moved to another word, the pill eases to that word's own
  // width (.45s, see .rp-cycle) instead of holding the width of the longest word. Nothing is
  // set on first paint or under reduced motion, so the no-JS and static layouts are unchanged.
  useEffect( () => {
    const cycle = cycleRef.current;
    if ( cycleIndex !== 0 ) rotatedRef.current = true;
    if ( !cycle || !rotatedRef.current || words.length <= 1 || typeof document.createRange !== 'function' ) return;
    if ( window.matchMedia?.( '(prefers-reduced-motion: reduce)' ).matches ) return;
    const word = cycle.querySelector<HTMLElement>( '.rp-cyc-word.on' );
    if ( !word ) return;
    const range = document.createRange();
    range.selectNodeContents( word );
    const width = Math.ceil( range.getBoundingClientRect().width );
    if ( width > 0 ) cycle.style.width = `${width}px`;
  }, [ cycleIndex, words.length ] );
  const paintedWord = heroWordAt( words, active );
  const markClass = [
    'rp-mark',
    words.length > 1 ? 'is-interactive' : '',
    // The narrow-width "drop the pill to its own line" fix is a static rule below, gated on this
    // modifier so no dynamic interpolation lands inside the styled-jsx block (a nested backtick
    // there ends the CSS literal early - the codebase guards against exactly that).
    blockBelow ? 'is-block-narrow' : '',
  ].filter( Boolean ).join( ' ' );

  return (
    <span ref={ markRef } className={ markClass } style={ { background: paintedWord?.tint } }>
      <i className="rp-mark-dot" style={ { background: paintedWord?.dot } } aria-hidden="true" />
      <span ref={ cycleRef } className="rp-cycle">
        {/* The rotation is visual only: screen readers get the list once; every animated copy is hidden. */}
        <span className="rp-sr-only">{ words.map( w => w.word ).join( ', ' ) }</span>
        { words.map( ( w, i ) => (
          <span
            key={ w.word }
            className={ `rp-cyc-word${i === active ? ' on' : ''}` }
            data-wc-translate="true"
            aria-hidden="true"
          >{ w.word }</span>
        ) ) }
      </span>
      { words.length > 1 && (
        <Button data-wcs="components-rotatingpill" variant="bare"
          className="rp-toggle"
          aria-label="Pause headline animation"
          aria-pressed={ paused }
          title={ paused ? 'Resume animation' : 'Pause animation' }
          onClick={ () => setPaused( previous => !previous ) }
        />
      ) }

      <style jsx>{`
        /* The readable word is present at first paint. Only the decorative
           shutter and dot play their original finite CSS entrance. */
        /* Reserve the maximum intrinsic word width/height, capped by the
           actual headline. A word can wrap without clipping; the surrounding
           page does not shift when a different length becomes active. */
        .rp-mark{
          position:relative;display:inline-flex;align-items:center;gap:.18em;
          box-sizing:border-box;border-radius:9999px;
          padding:.02em .3em .02em .22em;margin-top:.08em;white-space:normal;
          transition:background-color .52s cubic-bezier(.16,1,.3,1);
          max-width:100%;min-width:0;
        }
        /* The existing pill is the hit area. No separate text, icon or row. */
        .rp-mark.is-interactive{min-height:44px;min-width:min(44px,100%)}
        .rp-toggle{position:absolute;inset:0;z-index:2;box-sizing:border-box;width:100%;height:100%;margin:0;padding:0;border:0;border-radius:inherit;background:transparent;cursor:pointer;touch-action:manipulation} :global([data-wcs="components-rotatingpill"].rp-toggle){position:absolute;inset:0;z-index:2;box-sizing:border-box;width:100%;height:100%;margin:0;padding:0;border:0;border-radius:inherit;background:transparent;cursor:pointer;touch-action:manipulation}
        .rp-toggle:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px} :global([data-wcs="components-rotatingpill"].rp-toggle:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:3px}
        @media(forced-colors:active){.rp-toggle:focus-visible{outline-color:Highlight} :global([data-wcs="components-rotatingpill"].rp-toggle:focus-visible){outline-color:Highlight}}
        .rp-mark::before{
          content:'';position:absolute;inset:0;background:#fff;border-radius:inherit;
          transform:scaleX(0);transform-origin:right center;z-index:0;pointer-events:none;
        }
        @media(prefers-reduced-motion:no-preference){
          .rp-mark::before{animation:rp-shutter-enter .78s cubic-bezier(.16,1,.3,1) .18s backwards}
          .rp-mark-dot{animation:rp-dot-enter .5s cubic-bezier(.34,1.56,.64,1) .72s backwards}
          @keyframes rp-shutter-enter{from{transform:scaleX(1)}to{transform:scaleX(0)}}
          @keyframes rp-dot-enter{from{transform:scale(0)}to{transform:scale(1)}}
        }
        .rp-mark-dot{
          position:relative;z-index:1;display:inline-block;width:.33em;height:.33em;flex:0 0 .33em;
          background:#3da35a;border-radius:50%;margin-inline-end:0;
          transform:scale(1);
        }
        /* All words share one grid cell, including the invisible ones.
           Intrinsic sizing follows late fonts and translations without JS
           measurement; short words cannot change the headline's line count. */
        .rp-cycle{
          position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1fr);
          width:max-content;max-width:100%;min-width:0;height:auto;min-height:1.06em;
          /* Reserve the font's ascender/descender overhang, not just its line box.
             This keeps the settled glyph range inside the animation clip. */
          box-sizing:border-box;padding-block:.10em;line-height:1.1;overflow:hidden;
        }
        @media(prefers-reduced-motion:no-preference){
          .rp-cycle{transition:width .45s cubic-bezier(.16,1,.3,1)}
        }
        .rp-cyc-word{
          grid-area:1/1;position:relative;display:block;min-width:0;align-self:center;
          white-space:normal;overflow-wrap:anywhere;opacity:0;transform:translateY(.42em);
          transition:opacity .42s cubic-bezier(.16,1,.3,1),transform .42s cubic-bezier(.16,1,.3,1);
        }
        .rp-cyc-word.on{opacity:1;transform:translateY(0);position:relative;display:block}
        .rp-cyc-word.on{max-width:100%;white-space:normal;overflow-wrap:anywhere}
        .rp-sr-only{
          position:absolute;width:1px;height:1px;padding:0;margin:-1px;
          overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;
        }
        @media(prefers-reduced-motion:reduce){
          /* The toggle is a shared <Button>, which does not receive the scoped
             jsx class, so hide it through its data-wcs hook as well. */
          .rp-toggle{display:none} so hide it through its data-wcs hook as well. */ :global([data-wcs="components-rotatingpill"].rp-toggle){display:none} :global([data-wcs="components-rotatingpill"].rp-toggle){display:none}
          .rp-mark,.rp-mark::before,.rp-mark-dot{transition:none;animation:none}
          .rp-cycle,.rp-cyc-word{transition:none}
        }
        /* Retain the opt-in narrow separate-line behavior for callers. */
        @media(max-width:374px){
          .rp-mark.is-block-narrow{display:flex;width:fit-content}
        }
      `}</style>
    </span>
  );
};

export default RotatingPill;
