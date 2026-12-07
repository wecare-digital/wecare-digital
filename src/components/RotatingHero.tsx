import React, { useEffect, useState } from 'react';
import BrandBadge from './BrandBadge';
import RotatingPill from './RotatingPill';

/**
 * The Home hero — badge, rotating headline pill, one body line — as a reusable,
 * SELF-STYLING component.
 *
 * WHY SELF-STYLING: styled-jsx does not scope composite components. A parent's
 * <style jsx> cannot reach in here, so a consumer passing className or relying on
 * its own rules would get unstyled markup. That is the documented pattern for
 * BrandBadge, BrandLockup and AuthBrand, and it is the only arrangement that works.
 * The consumer owns nothing but the props.
 *
 * WHY A COMPONENT AT ALL, given the sibling warning on the Home page that the
 * rotating markup "MUST stay inline in this return tree": that warning is about
 * lifting markup OUT of a page's own return while leaving the styles behind in the
 * page's <style jsx>. Moving the markup AND its styles together into a component that
 * styles itself is the supported case. The distinction cost a full debugging round on
 * the mega menu, where a renderLink() helper left the rules behind and every row fell
 * through to a global - so it is worth being exact about.
 *
 * Contact, Terms, Privacy, Orders, the product pages, Grahak OS and VayuLok
 * all use this. Home keeps its own headline (home-head) around the shared RotatingPill,
 * and `node tools/browser/animcheck.js` asserts that every rotating surface shares the
 * same computed transitions so the family cannot silently drift apart. Measured
 * identical as of this commit:
 *   pill width  0.52s cubic-bezier(.16,1,.3,1)
 *   word        0.42s opacity + transform, same easing
 *   tint        0.52s background-color, same easing
 *   dot         0.5s cubic-bezier(.34,1.56,.64,1) with a .72s delay
 *
 * ANIMATION CONSTANTS - do not retune one surface alone:
 *   2400ms interval, cubic-bezier(.16,1,.3,1) for the wipe and the width glide,
 *   cubic-bezier(.34,1.56,.64,1) .72s for the dot pop, .33em dot with a .18em gap.
 *
 * WORD LENGTH IS LAYOUT. The pill animates to each word's MEASURED width, so the
 * spread between shortest and longest is how far the line's tail travels every tick.
 * The pill sits on its own line here (.rh-head-line is display:block), which makes the
 * headline's line count independent of word width - that was a real defect on Home,
 * where "reflection" pushed the h1 from 75px to 138px at 1440px and the page below
 * jumped 63px every 2400ms. Keep a set within ~2-4 characters anyway, and re-run
 * `node tools/browser/animcheck.js` after changing one.
 *
 * THAT GUARANTEE IS WHY THIS COMPONENT IS THE ONE TO REUSE. The old inline Grahak OS
 * hero put "across <pill>" at a 36px floor and reflowed at 320px (168px on WhatsApp
 * against 128px on SMS/Email/Voice). `pillPrefix` brings the "across" line back on this
 * component's 32px/28px rungs (26px with a prefix at 300px and below), and animcheck.js
 * keeps it from reflowing.
 */

export interface CycleWord {
  word: string;
  /** Pale pill fill. */
  tint: string;
  /** Saturated dot of the same hue. */
  dot: string;
}

interface RotatingHeroProps {
  /**
   * Contextual eyebrow above the headline. Supply the page's actual identity:
   * product name + maker for first-party products, and a functional label for
   * editorial, catalogue and customer task pages. Never substitute a product's
   * rotating word or invent manufacturer attribution for a catalogue item.
   * The home page intentionally has no repeated brand-only eyebrow.
   */
  badgeLabel?: string;
  /** Fixed text on the first headline line. */
  frame: string;
  /** Optional fixed prefix rendered on the second line immediately before the rotating pill. */
  pillPrefix?: string;
  /**
   * Put the rotating keyword directly after the fixed frame on the first headline line.
   * When used, `secondLine` is rendered as the fixed second line. VayuLok uses this so
   * the headline reads "Bharat [keyword]" / "Intelligence" without changing other heroes.
   */
  pillAfterFrame?: boolean;
  /** Fixed second headline line used with `pillAfterFrame`. */
  secondLine?: string;
  /** Keep the exact article or product title as the heading; put the visual rotation below it. */
  decorativeRotation?: boolean;
  words: CycleWord[];
  /** Optional remount key for the rotating pill when an external mode must become the first word. */
  pillKey?: React.Key;
  /** The single body line under the headline. Optional. */
  sub?: React.ReactNode;
  /** Accessible name for the landmark. */
  ariaLabel: string;
  /**
   * Optional visual beside the copy. By default it is the right-hand hero column above
   * 1024px and stacks under the copy at 1024px and below. That breakpoint is a default, not a
   * rule: /vayulok/ keeps its globe beside the copy down to 861px (see the end of this note).
   *
   * The page's own styled-jsx still styles it. styled-jsx stamps its scope class at COMPILE
   * time on every lowercase element written inside the tree that holds the <style jsx>,
   * prop expressions included, so markup written inline in `visual={ ... }` keeps the page's
   * jsx-* class wherever this component renders it (verified in out/grahak-os/ and
   * out/vayulok/: .hero-right and .vl-hero-visual carry their page's hash). A page can
   * retune the split itself with `.<page-root> :global(.rh-split)`, as /vayulok/ does.
   */
  visual?: React.ReactNode;
  /** Optional route-specific surface immediately after the hero block and before normal page content. */
  afterHero?: React.ReactNode;
  /** Extra content below the hero, inside the page measure. */
  children?: React.ReactNode;
  /**
   * SUBORDINATE MODE, for a page that already owns its main landmark and its h1.
   *
   * By default this renders <main> and <h1>, which is right when the hero IS the page - the
   * home page, the seven product pages, the five Customer service pages. On a blog post it is not:
   * the article owns the <main> and the post title owns the <h1>, and stacking a second of
   * each produces markup that fails two checks in tools/audit/htmlcheck.js at once -
   * MANY-MAIN at HIGH and H1-MANY - which on the blog would mean 824 pages failing both.
   * Measured in the layout mock before this existed: 2 mains, 2 h1s.
   *
   * With subordinate set, the wrapper becomes a <section> and the headline an <h2>. Nothing
   * visual changes: .rh-head styles by class, not by tag, so the 55px/600 rung is identical
   * either way. What changes is only what the document says it is.
   * 
   * This flag only changes landmark/heading semantics. The global Contribute + Subscribe + Share
   * tail is owned by _app, outside RotatingHero, so embedding this hero cannot duplicate the dock.
   * Kept for a future surface that embeds this hero as a section of its own page.
   */
  subordinate?: boolean;
  /**
   * Embedded-primary mode: the page already owns the single <main>, but this hero still owns
   * the page's <h1>. This is for bespoke product pages that need the shared rotating band while
   * keeping additional page-specific sections inside one main landmark.
   */
  insideMain?: boolean;
  /**
   * Canonical mobile foundation by default; false is a page-specific exception.
   */
  mobileFoundation?: boolean;
  /**
   * Content-fit mode for transactional pages such as /auth. Landing pages reserve a full
   * viewport so their hero reads as a complete first screen; compact pages should end when
   * their actual content ends so the shared Stay connected/footer surfaces follow naturally.
   */
  compact?: boolean;
  /** Home section rhythm is the default, including content-fit transactional shells. */
  homeRhythm?: boolean;
  /** Shared approved mobile scale; explicit legacy opt-out remains available. */
  enlargedMobileType?: boolean;
  /** Keep the fully painted first frame for time-sensitive task pages. */
  animateEntrance?: boolean;
}

const RotatingHero: React.FC<RotatingHeroProps> = ( { badgeLabel, frame, pillPrefix, pillAfterFrame = false, secondLine, decorativeRotation = false, words, pillKey, sub, ariaLabel, visual, afterHero, children, subordinate = false, insideMain = false, mobileFoundation = true, compact = false, homeRhythm = true, enlargedMobileType = true, animateEntrance = true } ) => {
  /**
   * 'final' is the CSS default: shutter gone, dot popped, nothing animating. 'armed' puts
   * the start state back, 'shown' plays it. Starting at 'final' is what makes the entrance
   * additive - no JS, a failed bundle or reduced motion all render a complete pill.
   */
  const [ phase, setPhase ] = useState<'final' | 'armed' | 'shown'>( 'final' );

  useEffect( () => {
    if ( !animateEntrance ) return;
    // THE ENTRANCE IS OPT-IN, NOT OPT-OUT, and this was a real defect on twelve pages.
    //
    // The shutter used to default to scaleX(1) - a white panel covering the pill's tint - and
    // the dot to scale(0), with .rh-layout.show removing both once this effect had run. So
    // anything that stopped that class arriving left the headline followed by a blank white
    // lozenge with no dot, permanently. Measured on a built product-family child page with scripting
    // disabled: shutter matrix(1,0,0,1,0,0), dot matrix(0,0,0,0,0,0).
    //
    // index.tsx carried the same bug and was fixed; this component was not, so every page
    // using it kept it - the seven product pages and the five Customer service pages.
    //
    // The CSS now ships the FINISHED state and this effect adds .is-armed, which is what puts
    // it back to the start, and only once it knows the animation can play. No JS, a failed
    // bundle or reduced motion therefore all render a complete pill instead of an empty one.
    //
    // classList rather than state: a visual side-effect that changes nothing React renders,
    // which is the case react-hooks/set-state-in-effect exists to steer away from state.
    // DECLARATIVE, NOT classList - AND THAT MATTERS HERE SPECIFICALLY.
    //
    // The closing band on the home page arms itself with classList, which is right there: that
    // node never re-renders. THIS component used to re-render every 2400ms, because cycleIndex
    // advances the rotation - and React rewrites className on every render, silently dropping
    // any class added imperatively. Measured: with classList the built page showed
    // "rh-layout show" and no is-armed at all.
    //
    // It still animated, by accident: the first re-render lands at 60ms, which is exactly when
    // is-armed should come off, and because the CSS default is the finished state every later
    // re-render is a no-op. Correct output, for a reason nobody could rely on - adding
    // is-armed to the className template would have broken it.
    //
    // A phase variable makes the class attribute the single source of truth, so the rotation's
    // own re-renders cannot interfere. Scheduled in a timeout rather than set in the effect
    // body because that is the react-hooks/set-state-in-effect case, and because matchMedia is
    // browser-only and must not run during the static export.
    let cancelled = false;
    let reveal = 0;
    const start = window.setTimeout( () => {
      if ( cancelled ) return;
      const reduce = typeof window.matchMedia === 'function'
        && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
      // Stay at 'final': the CSS default is already the finished pill, so there is nothing
      // to do and nothing to animate.
      if ( reduce ) return;
      setPhase( 'armed' );
      reveal = window.setTimeout( () => { if ( !cancelled ) setPhase( 'shown' ); }, 60 );
    }, 0 );
    return () => {
      cancelled = true;
      window.clearTimeout( start );
      window.clearTimeout( reveal );
    };
  }, [ animateEntrance ] );

  const entrancePhase = animateEntrance ? phase : 'final';

  // The landmark and the heading level move together: a subordinate hero is a section of
  // someone else's page, so it must not claim either role. Styling is by class throughout, so
  // the rendered result is pixel-identical - only the semantics differ.
  const Shell = subordinate || insideMain ? 'section' : 'main';
  const Head = subordinate ? 'h2' : 'h1';

  return (
    <Shell className={ [
      'rh-shell',
      insideMain ? 'is-inside-main' : '',
      mobileFoundation ? 'uses-mobile-foundation' : '',
      compact ? 'is-compact' : '',
      homeRhythm ? 'uses-home-rhythm' : '',
      enlargedMobileType ? 'uses-enlarged-type' : '',
    ].filter( Boolean ).join( ' ' ) } aria-label={ ariaLabel }>
      <div className={ [
        'rh-layout',
        entrancePhase === 'armed' || entrancePhase === 'shown' ? 'is-armed' : '',
        entrancePhase === 'shown' ? 'show' : '',
      ].filter( Boolean ).join( ' ' ) }>
        <div className={ visual ? 'rh-split' : undefined }>
          <div className="rh-hero">
          {/* Wrapper carries the spacing. BrandBadge paints itself - styled-jsx
              cannot reach into it from here either. */}
          { badgeLabel && (
            <div className="rh-eyebrow">
              <BrandBadge label={ badgeLabel } />
            </div>
          ) }

          { words.length === 0 ? (
            <Head className="rh-head rh-title" data-public-static-heading="true">{ frame }</Head>
          ) : decorativeRotation ? (
            <>
              <Head className="rh-head rh-title">{ frame }</Head>
              <div className="rh-head rh-head-rotate rh-decoration">
                { pillPrefix && <span className="rh-head-prefix">{ pillPrefix } </span> }
                <RotatingPill key={ pillKey } words={ words } phase={ entrancePhase } />
              </div>
            </>
          ) : (
            <Head className={ pillPrefix ? 'rh-head has-prefix' : 'rh-head' }>
              { pillAfterFrame ? (
                <>
                  <span className="rh-head-line rh-head-inline-rotate">
                    <span>{ frame }</span>
                    <RotatingPill key={ pillKey } words={ words } phase={ entrancePhase } />
                  </span>
                  { secondLine && <span className="rh-head-line">{ secondLine }</span> }
                </>
              ) : (
                <>
                  <span className="rh-head-line">{ frame }</span>
                  <span className="rh-head-line rh-head-rotate">
                    { pillPrefix && <span className="rh-head-prefix">{ pillPrefix } </span> }
                    <RotatingPill key={ pillKey } words={ words } phase={ entrancePhase } />
                  </span>
                </>
              ) }
            </Head>
          ) }

          { sub && <p className="rh-sub">{ sub }</p> }
          </div>

          { visual }
        </div>

        { afterHero }
        { children }

      </div>

      <style jsx>{`
        /* Font stack declared, not inherited. The declaration stays; the reason this
           comment used to give was wrong. It said the pages rendered in Inter only
           because @aws-amplify/ui-react's styles.css set a family on body, and that
           Pages.css's --font-sans had no Inter in it. Neither is true: Layout.css:116
           sets body to 'Inter', ui-sans-serif, system-ui, … - the value measured in a
           browser on these pages - and Pages.css:60 starts with 'Inter' as well. The
           Amplify stylesheet is not imported globally any more; src/styles/
           amplify-base.css records the seven rules it was really contributing. */
        .rh-shell{
          min-height:100vh;
          min-height:100dvh;
          padding-top:var(--public-shell-header-height);
          box-sizing:border-box;
          background:var(--public-bg);
          font-family:var(--font-sans);
          color:var(--public-text);
        }
        .rh-shell.is-inside-main{min-height:0}
        .rh-shell.is-compact{min-height:0}
        .rh-shell.is-compact:not(.uses-home-rhythm) .rh-layout{padding-bottom:32px}
        .rh-layout{
          width:100%;max-width:var(--public-content-max);margin:0 auto;
          padding:var(--public-hero-top) var(--public-responsive-gutter) var(--public-page-bottom);box-sizing:border-box;
          padding-left:var(--public-safe-gutter-left);padding-right:var(--public-safe-gutter-right);
          min-width:0;
          display:flex;flex-direction:column;gap:var(--public-hero-section-gap);
        }
        /* align-items:flex-start replaces an align-self on the badge: without it the
           flex default stretches the pill to the full 1300px measure. */
        .rh-hero{display:flex;flex-direction:column;align-items:flex-start;min-width:0;max-width:100%}
        .rh-split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;align-items:start}
        @media(max-width:1024px){
          .rh-split{grid-template-columns:minmax(0,1fr);gap:40px}
        }
        .rh-eyebrow{display:flex;align-items:center;justify-content:flex-start;align-self:flex-start;margin:0 0 12px;min-width:0;max-width:100%}

        /* A quiet, one-shot entrance in the same phase as the rotating headline.
           The eyebrow is visible by default, including before hydration and
           without JavaScript. Only transform and a small opacity change animate;
           neither the layout nor the brand colours change.
           The shown phase remains stable as the headline words rotate. */
        @media(prefers-reduced-motion:no-preference){
          .rh-layout.is-armed.show .rh-eyebrow{
            animation:rh-eyebrow-enter .32s cubic-bezier(.16,1,.3,1) both;
          }
          @keyframes rh-eyebrow-enter{
            from{opacity:.85;transform:translateY(4px)}
            to{opacity:1;transform:translateY(0)}
          }
        }

        /* Hero h1 rung: 600, LIGHTER than the 700 section level. That inversion is
           notion's and is intentional - the same guard sits on Home's .home-head, and
           Grahak OS and VayuLok use this rule. Do not "correct" it. */
        .rh-head{
          font-size:var(--public-hero-size);font-weight:var(--public-hero-weight);line-height:var(--public-hero-leading);
          /* TRACKING IN em, NOT px. A fixed px value against a fluid clamp() font means the
             OPTICAL tightness changes with the viewport: measured across the breakpoints it ran
             -2.22% to -6.11% of the font size, a 2.75x spread, worst at 768-820px where the font
             is still on its 36px floor while the tracking was chosen for 60px. -0.04em is -4% at
             every size, and it lets both media-query overrides go - restating it per breakpoint
             is what caused the spread. index.tsx fixed this; these three copies had not. */
          letter-spacing:var(--public-hero-tracking);color:var(--public-heading);margin:0;max-width:min(900px,100%);min-width:0;overflow-wrap:anywhere;
        }
        /* Blocks, so the frame and the pill never share a line. This is what makes the
           h1's height independent of which word is showing. The pill itself (its lozenge,
           dot, width glide, word fade and entrance) lives in RotatingPill, which self-scopes
           its own rp-* CSS - styled-jsx here cannot reach a child component's markup. */
        .rh-head-line{display:block;max-width:100%;overflow-wrap:anywhere;text-wrap:balance}
        .rh-head-rotate{display:flex;align-items:baseline;gap:.18em;flex-wrap:wrap;min-width:0}
        .rh-head-inline-rotate{display:flex;align-items:baseline;gap:.18em;flex-wrap:wrap;min-width:0}
        .rh-head-prefix{display:inline-block;min-width:0;overflow-wrap:anywhere}
        .rh-title{text-wrap:balance}
        .rh-decoration{margin-top:0}

        /* The single body rung the contract allows: 20px/400/1.4/-.125px at
           rgba(0,0,0,.898). 560px rather than the headline's 900px, because at 20px a
           900px measure runs to ~110 characters a line, well past the 45-75 the rest
           of the site holds to. text-wrap:balance evens the two lines instead of
           leaving one word orphaned; it is pure progressive enhancement, so it needs
           no @supports guard. */
        .rh-sub{
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
          color:var(--public-body);margin:var(--public-hero-description-gap) 0 0;max-width:min(var(--public-copy-max),100%);text-wrap:balance;overflow-wrap:anywhere;
        }

        @media(max-width:767px){
          .rh-split{gap:32px}
          .rh-shell{min-height:100vh;min-height:100dvh;padding-top:var(--public-shell-header-height)}
          .rh-shell.is-compact{min-height:0}
          .rh-layout{padding-top:var(--public-hero-top);padding-bottom:var(--public-page-bottom);gap:var(--public-hero-section-gap)}
          .rh-shell.is-compact:not(.uses-home-rhythm) .rh-layout{padding-bottom:24px;gap:48px}
          .rh-head{line-height:1.1}
          /* Shared mobile typography is default; compact spacing stays intact. */
          .rh-shell.uses-mobile-foundation .rh-head{font-size:var(--public-mobile-hero-size)}
        }
        /* A width-only viewport cannot represent an occluded hinge. Migrated hero families stay
           wholly inside one reported pane when the browser exposes two horizontal segments. */
        @media(horizontal-viewport-segments:2){
          .rh-shell.uses-mobile-foundation .rh-layout{
            width:env(viewport-segment-width 0 0);
            max-width:env(viewport-segment-width 0 0);
            margin-left:env(viewport-segment-left 0 0);
            margin-right:auto;
          }
          :global([dir='rtl']) .rh-shell.uses-mobile-foundation .rh-layout{
            width:env(viewport-segment-width 1 0);
            max-width:env(viewport-segment-width 1 0);
            margin-left:env(viewport-segment-left 1 0);
            margin-right:0;
          }
        }
        /* Home's approved physical-phone headline scale applies to every
           standard shared hero. The pill reserves all words and wraps, so longer
           contextual copy does not require its own arbitrary font ladder. */
        @media(min-width:280px) and (max-width:399px){
          .rh-shell.uses-mobile-foundation .rh-head{font-size:var(--public-narrow-hero-size)}
          .rh-shell.uses-mobile-foundation .rh-head-line{white-space:normal;text-wrap:wrap}
        }
        /* Retain the legacy opt-out and extreme reflow safety, not a second
           ordinary phone scale. Compact transactional spacing stays independent. */
        @media(max-width:400px){
          .rh-shell:not(.uses-mobile-foundation) .rh-head{font-size:32px}
        }
        @media(max-width:340px){
          .rh-shell:not(.uses-mobile-foundation) .rh-head{font-size:min(28px,var(--public-mobile-hero-size))}
        }
        @media(max-width:300px){
          .rh-shell:not(.uses-mobile-foundation) .rh-head.has-prefix{font-size:min(26px,var(--public-mobile-hero-size))}
        }
        @media(max-width:279px){
          .rh-shell.uses-mobile-foundation .rh-head{font-size:min(28px,var(--public-mobile-hero-size))}
          .rh-shell.uses-mobile-foundation .rh-head.has-prefix{font-size:min(26px,var(--public-mobile-hero-size))}
        }
        @media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
          .rh-shell.uses-mobile-foundation.uses-enlarged-type .rh-head{font-size:var(--public-enlarged-hero-size);line-height:1.1}
        }
        @media(max-width:480px){
        }

      `}</style>
    </Shell>
  );
};

export default RotatingHero;
