import ClosingBand from '../components/public/ClosingBand';
import HomeMobilePilotStyles from '../components/public/HomeMobilePilotStyles';
/**
 * Home — the company page.
 *
 * The rotating headline pill is the SAME mechanism as the Grahak OS hero and the
 * Nano Climate headline, not a lookalike: the same continuous rotation interval and easings
 * (.16,1,.3,1 for the wipe and the width glide, .34,1.56,.64,1 for the dot pop),
 * identical white shutter and .33em dot entrance. The three pages are meant to
 * animate as one family, so if you retune one, retune all three.
 *
 * COPY IS PROVISIONAL, and carries the owner's positioning: AI worth having reduces
 * cost and complexity, favours real-world utility over scale, and compounds across
 * domains. The rotation is doing argumentative work rather than decoration - the
 * pill cycling through four unrelated domains is the "across every domain" claim
 * enacted rather than asserted, which is why the headline does not need to say it.
 * The sub-line carries the cost/complexity half. To reword, edit CYCLE_WORDS and
 * .home-sub; nothing else depends on the strings.
 *
 * WORD LENGTH IS A DESIGN CONSTRAINT, not a copy detail, for one measured reason:
 * the pill animates to each word's measured width, so the spread between the
 * shortest and longest word is how far the headline's tail travels on every tick.
 * Measured at 1280px by tools/browser/animcheck.js: consumers 278, enterprises 280,
 * climate tech 290, frontier tech 300, AI applications 361. Spread 83px.
 *
 * See the note above CYCLE_WORDS for why "climate" became "climate tech" - briefly,
 * the bare noun was 178px, which made that spread 183px, and it was also the only
 * entry in the set answering a different question from the other four.
 *
 * The real constraint is NOT the spread, it is reflow: the headline growing to a
 * second line on the longest word only would shift every section below it every
 * 2400ms. That cannot happen here because .home-head-line is display:block, so the
 * pill owns its own line and the h1's line count does not depend on the active word.
 * Verified, not assumed: h1 height is constant for every word at all 21 viewports
 * from 320 to 1920, and constant across a live rotation.
 *
 * Re-measure after changing a word: `node tools/browser/animcheck.js`. The harness
 * is in the repo, under tools/browser/, so that instruction stays true across sandbox
 * resets - it used to name a file that existed nowhere on disk.
 *
 * A unit test cannot see reflow, so src/test/HomePage.test.tsx pins only the one
 * thing it can: no word longer than 18 characters, i.e. long enough to still fit
 * the pill's own line at the narrowest breakpoint.
 *
 * The four tint/dot pairs are reused VERBATIM from the Grahak OS hero - no new
 * colours. Hue maps onto sense the way it does on the other two pages: green for our
 * own domain, blue for communication, purple for intelligence, amber for service.
 * Like the channel tints, this per-subject system sits outside the brand palette by
 * design, which is why lime is absent here.
 *
 * The rotating markup MUST stay inline in this return tree. styled-jsx only attaches
 * its scoping class to elements it can statically see there, so lifting the pill into
 * a variable or a child component silently drops every style and the words render
 * stacked with no pill. That has already happened twice on the other two pages.
 *
 * Classes stay home- prefixed. The globally imported src/styles/*.css declares
 * unscoped rules for generic names and styled-jsx does not shield a page from them.
 */

import React, { useRef } from 'react';
import { useHomeMotionReplay } from '../hooks/useHomeMotionReplay';
import { PUBLIC_BRAND_LOGO_URL } from '../components/BrandLockup';
import Head from 'next/head';
// next/link, not a bare <a>, for the one internal link on this page. The mega-menu and the
// product CTAs still use <a> - they escape @next/next/no-html-link-for-pages only because
// their hrefs are dynamic expressions the rule cannot resolve, which is a lint accident
// rather than a decision. Link is already the pattern in Layout, PageHeader, Breadcrumbs
// and the dashboard pages, and on a trailingSlash:true export '/contact/' resolves the
// same either way - so this side is the one worth being consistent with.
import Link from 'next/link';
import WorkflowTerminal from '../components/WorkflowTerminal';
import RotatingPill from '../components/RotatingPill';
import { homeHeroWords, HOME_HERO_PALETTE, PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';
import publicPages from '../../config/public-pages.json';

// S6 services, in display order. Each links to the service's first page.
const HOME_SERVICES = [
  { slug: 'home-elsewhere', name: 'Elsewhere', path: '/elsewhere/trip' },
  { slug: 'home-dastavez', name: 'Dastavez', path: '/dastavez/registration' },
  { slug: 'home-aastha', name: 'Aastha', path: '/aastha/vidhi' },
  { slug: 'home-hunar', name: 'Hunar', path: '/hunar/kaushal' },
  { slug: 'home-niji-setu', name: 'Niji Setu', path: '/niji-setu/parichay' },
  { slug: 'home-bharat-search', name: 'Bharat Search', path: '/bharat-search/jan-suvidha' },
] as const;

// Flat geometric art for the Who we are cards, drawn in --who-art (a deeper tone of the card's pastel).
// Module scope so the JSX is built once. Decorative: the link carries the accessible name.
const HOME_WHO_ART: Record<string, React.ReactNode> = {
  'home-elsewhere': <><circle cx="70" cy="70" r="52" fill="none" stroke="var(--who-art)" strokeWidth="20" /><circle cx="70" cy="70" r="17" fill="var(--who-art)" /></>,
  'home-dastavez': <g transform="rotate(14 70 70)"><path fillRule="evenodd" fill="var(--who-art)" d="M50 16H90A34 34 0 0 1 124 50V90A34 34 0 0 1 90 124H50A34 34 0 0 1 16 90V50A34 34 0 0 1 50 16ZM54 54V86H86V54Z" /></g>,
  'home-aastha': <path fillRule="evenodd" fill="var(--who-art)" d="M70 4C74 48 92 66 136 70C92 74 74 92 70 136C66 92 48 74 4 70C48 66 66 48 70 4ZM86 70A16 16 0 1 0 54 70A16 16 0 1 0 86 70Z" />,
  'home-hunar': <g fill="var(--who-art)" fillOpacity=".72"><circle cx="50" cy="50" r="40" /><circle cx="90" cy="50" r="40" /><circle cx="50" cy="90" r="40" /><circle cx="90" cy="90" r="40" /></g>,
  'home-niji-setu': <path d="M70 6L125 38V102L70 134L15 102V38Z" fill="var(--who-art)" stroke="var(--public-brand-green)" strokeWidth="5" strokeLinejoin="round" />,
  'home-bharat-search': <><circle cx="58" cy="58" r="40" fill="none" stroke="var(--who-art)" strokeWidth="12" /><path d="M88 88L128 128" stroke="var(--who-art)" strokeWidth="16" strokeLinecap="round" /></>,
};

// Module scope, not inside the component: the rotation effect reads .length, and a
// literal declared in the body would make that a changing dependency and force an
// exhaustive-deps suppression the way Nano Climate needed one.
// Lowercase: these sit mid-sentence, not at the head of one.
//
// THE SET, AND WHY THESE FOUR, AND WHY THE FRAME SAYS "BUILT FOR".
// `consumers` and `enterprises` are audiences; `climate tech` and `frontier tech` are
// fields. Those are two different axes, and the old frame - "Everyday services for" -
// only accepted the first: "Everyday services for climate tech" does not parse, because
// a field is not something you deliver a service to.
// That is the same test that removed `AI applications`, and it applied just as much to
// these two; leaving them in was inconsistent. Rather than cut half the set, the FRAME
// changed. "Everyday AI, built for" is true of all four - you build for consumers and you
// build for climate tech - and it puts AI back above the fold, which had been lost when
// `AI applications` came out.
// Length was deliberate too: 22 characters against the old frame's 21, so the h1's first
// line keeps its visual weight against the pill below it. "Everyday AI for" was rejected
// at 15 characters for leaving that line visibly short.
// DO NOT re-add `AI applications` under this frame: it renders "Everyday AI, built for AI
// applications", with AI twice, and "applications" is what you build rather than a field
// you build for.
// `AI applications` was removed on the owner’s instruction - see the note below. Every entry stays true on the day a single
// offering changes, which is the property the earlier sets did not have.
//
// NO SERVICE NAMES HERE, EVER. travel, rituals, documents, reflection and disputes
// were each in this array at some point and each named a SERVICE. A service can be
// repriced, renamed or discontinued, and on the day one is, the headline is simply
// false. Channel names (WhatsApp, SMS, email, phone) are fine by contrast - they are
// how we reach people, not what we sell, which is why the Grahak OS hero may rotate
// them and this one may not.
//
// Three words were adjusted from the owner's list for grammar, not meaning:
//   consumer   -> consumers    "services for consumer" is not English
//   enterprise -> enterprises  parallel with consumers
//   ai         -> AI           an initialism, and the rest of the page capitalises it
// Revert any of those if the original wording was deliberate.
//
// `AI applications` WAS DROPPED, and it was the outlier that set the pill’s travel.
// Rendered widths at 1280px, from tools/browser/animcheck.js:
//   consumers 278 | enterprises 280 | climate tech 298 | frontier tech 300
//   (`AI applications` measured 361 and is gone; `climate` measured 178 before it
//    became `climate tech`)
// The spread is now about 22px against 83px before, so the pill barely moves per tick.
//
// THE CONSEQUENCE WORTH KNOWING: AI is now mentioned NOWHERE in the hero. The sub-line
// does not name it either, so the only AI claim on this page is "one AI foundation" in
// the flow section below the fold. That is a positioning decision the owner made
// knowingly; if the hero should carry AI again, the sub-line is the place for it, not
// this rotation - the frame is "Everyday services for ___" and every entry has to be
// something you can serve.
// Bare "climate" was much the shortest word in the set, so the pill's tail swung 183px
// every tick against 83px across the other four - 2.2x the movement for one word.
// `climate tech` measures ~290px, which puts the spread back to ~83px. It also fixes
// the sense: "climate" is a domain, while the other four are audiences or kinds of
// thing we build, so the bare noun was the only entry answering a third question.
// It now reads in parallel with `frontier tech` on both counts.
//
// RE-MEASURE AFTER CHANGING A WORD: `node tools/browser/animcheck.js`. That harness
// lives inside the repo precisely so this instruction stays true - it previously named
// a file that existed nowhere on disk, in this comment and three other places.
//
// REFLOW IS THE REAL CONSTRAINT, not the spread. A headline that grows to a second
// line on the longest word only would shift every section below it every 2400ms. That
// cannot happen on this page because .home-head-line is display:block, so the pill
// owns its own line and the h1's line count is independent of which word is showing -
// measured constant for every word at all 21 viewports from 320 to 1920, and again
// through a live rotation. Do not make the pill inline to save a line: the two sibling
// surfaces that do that, /atmos/nano-climate/ and /hilos/, both reflow at narrow widths.
//
// Home owns the four words and the shared four-slot palette. No new hues.
const CYCLE_WORDS = homeHeroWords( ['consumers', 'enterprises', 'governments', 'communities'] );

const HomePage: React.FC = () => {
  const homeRef = useRef<HTMLElement | null>( null );
  useHomeMotionReplay( homeRef );
  // The same RotatingPill owns the finite first-paint entrance, four-word
  // rotation, palette, pause and reduced-motion behavior on all public heroes.
  // Home owns the coordinated entrance replay; the rotating pill and terminal remain independent.

  return (
    <>
      {/* NO title AND NO description HERE - BOTH ARE INHERITED FROM _app.tsx ON PURPOSE.
          This Head used to declare `<title>WECARE.DIGITAL</title>` and
          `<meta name="description" content="WECARE.DIGITAL." />`. Because next/head lets a
          page's Head win over _app's, those two lines were silently overriding the sitewide
          metadata on the single most important URL on the site: the home page's title was
          the bare brand name with nothing about what the company does, and its description
          was the brand name followed by a full stop. The sitewide description had already
          been rewritten to "WECARE.DIGITAL builds everyday AI for consumers, enterprises,
          climate tech and frontier tech..." and the home page was the one page never
          receiving it.
          The sitewide values are correct for this route without modification - _app.tsx
          describes the company, and this IS the company page - so the fix is to stop
          overriding them rather than to restate them here. Every other public page declares
          its own because it is about something narrower.
          The canonical stays: it is keyed, so it replaces rather than duplicates _app's,
          and the root is the one canonical that cannot be derived from a pathname. */}
      <Head>
        <link rel="canonical" key="canonical" href="https://wecare.digital/" />
        <link rel="preload" as="image" href={ PUBLIC_BRAND_LOGO_URL } fetchPriority="high" key="public-brand-logo" />
      </Head>
      {/* NO aria-label ON <main>. It carried aria-label="WECARE.DIGITAL home", which was
          character-for-character the same as the header's home link (Header.tsx:299). A
          screen reader therefore announced that string twice - once as a link, once as the
          main landmark - and a landmark whose name repeats a link is no use for navigating,
          which is the only reason to name a landmark at all. A page with a single <main>
          and an <h1> needs no accessible name; the h1 already describes it. */}
      <main className="home-shell" data-home-mobile-pilot="v1" ref={ homeRef }>
        <div className="home-layout">
          <div className="home-hero">
            <h1 className="home-head">
              <span className="home-head-line">Everyday&nbsp;AI, built&nbsp;for</span>
              <RotatingPill words={ CYCLE_WORDS } />
            </h1>

            <p className="home-sub">
              Transparent prices, guided steps and real support, in your language.
            </p>
          </div>

          {/* The 96px gap on .home-layout is the section rhythm this was reserved for -
              it existed with one child specifically so the next block would land on it.
              WorkflowTerminal styles itself; styled-jsx cannot reach into it from here,
              which is why it takes no className.

              THE TERMINAL NO LONGER SITS ALONE AT FULL WIDTH. On its own it ran the whole
              1252px measure with a 650px black panel and nothing to read beside it, which
              is what made the section feel heavy and left the right-hand side empty. It
              is now the left column of a two-column band, with the section's heading and
              a short list of what the workflow is doing in the right column - so the
              panel is explained rather than just displayed, and the space is used. */}
          { /* S4: a section heading above the S2 block, with a reserved blank slot under it for
               content to come. One labelled section holds the heading, the slot and the S2 block,
               so the heading always has content under it. The slot is aria-hidden, blank and
               unoutlined. Own classes (not .home-flow-title) so scripts that pick the first
               .home-flow-title still find the S2 flow title. */ }
          <section className="home-everything" aria-labelledby="home-who-title">
            { /* HF1 (owner-approved, mockups/prs/home-fresh.html): the "Everything you need, in one place"
                 heading is gone, so "Care in everything we do." is the section's h2 and labels it. Right
                 side: "Discover our ecosystem" and a 2-column staggered grid of pastel cards (the right
                 column sits 45px lower). Each card keeps the link and name the S6 cards had (#4178),
                 colours come from PUBLIC_SHELF_CARD_PALETTE and the flat art is inline SVG. */ }
            <div className="home-who">
              <div className="home-who-left">
                <p className="home-who-eyebrow"><span className="home-who-dot" aria-hidden="true" />Who we are</p>
                <h2 className="home-who-title" id="home-who-title">Care in everything we do.</h2>
                <p className="home-who-lead">Guided by curiosity, innovation and care, we build products and services that create meaningful value for people, businesses and communities.</p>
              </div>
              <div className="home-who-right">
                <div className="home-who-rhead">
                  <h3 className="home-who-rtitle">Discover our ecosystem</h3>
                  <p className="home-who-hint">Scroll to explore</p>
                </div>
                <ul className="home-who-cards" aria-label="Our ecosystem">
                  { HOME_SERVICES.map( ( service, index ) => {
                    const page = publicPages.pages.find( row => row.path === service.path );
                    const colours = PUBLIC_SHELF_CARD_PALETTE[ index % PUBLIC_SHELF_CARD_PALETTE.length ];
                    const art = HOME_HERO_PALETTE[ ( index % PUBLIC_SHELF_CARD_PALETTE.length ) % HOME_HERO_PALETTE.length ].dot;
                    return (
                      <li key={ service.slug }>
                        <Link href={ service.path + '/' } className="home-who-card" data-home-who-card={ service.slug }
                          aria-label={ page?.description ? service.name + '. ' + page.description : service.name }
                          style={ { '--who-fill': colours.fill, '--who-edge': colours.accent, '--who-art': index % PUBLIC_SHELF_CARD_PALETTE.length === 4 ? 'var(--public-brand-lime)' : art } as React.CSSProperties }>
                          <svg className="home-who-art" viewBox="0 0 140 140" aria-hidden="true" focusable="false">{ HOME_WHO_ART[ service.slug ] }</svg>
                          <span className="home-who-label">{ service.name }</span>
                        </Link>
                      </li>
                    );
                  } ) }
                </ul>
              </div>
            </div>
          <section className="home-flow" aria-labelledby="home-flow-intro-title">
            { /* S2: a heading block above the code panel, spanning both columns so the panel
                 stays left and the copy stays right. Own classes (not .home-flow-title) so the
                 existing title and lead keep their measured selectors; the R7 reveal hook
                 lists these two classes. */ }
            <div className="home-flow-intro">
              <h3 className="home-flow-intro-title" id="home-flow-intro-title">We work in the background</h3>
              <p className="home-flow-intro-lead">
                One backend runs every service. Here’s a request moving through it, start to finish.
              </p>
            </div>
            <div className="home-flow-panel">
              <WorkflowTerminal />
            </div>
            { /* THE COPY FOLLOWS THE PANEL'S NEW SUBJECT. It used to describe an agent -
                 "work that runs itself", plans, low-confidence results - which together
                 with the old stream positioned this as an agentic AI product. It is not:
                 many services run here, they run on one shared foundation, and AI is a
                 feature inside a few of them rather than the thing being sold. */ }
            <div className="home-flow-copy">
              {/* WRITTEN FOR A CUSTOMER, NOT FOR AN ENGINEER. The previous version of this
                  column said "they share one login, one audit trail, one bill and one place
                  to watch them" and called the terminal "the panel". Audit trails, queues,
                  identity and monitoring are how the thing is BUILT; nobody arriving at this
                  page is shopping for those. The old wecare.digital site already had the
                  right instinct and said so outright - customers may never see the
                  underlying systems, but they feel simpler access, clearer communication,
                  prompt follow-ups and more reliable delivery. This column now says that,
                  and the headline gives the black terminal beside it a reason to exist for
                  someone non-technical: it is the part you are not meant to have to look at. */}
              <h2 className="home-flow-title" id="home-flow-title">What you notice</h2>
              <p className="home-flow-lead">
                Fewer steps, less effort and better coordination.
              </p>
              { /* THREE BEATS, EACH ONE SOMETHING A CUSTOMER CAN NOTICE HAPPENING TO THEM.
                   These have now been rewritten twice. First they named components ("Built
                   once, used everywhere"). Then they named consequences but still in our
                   own vocabulary - audit trails, carriers, channels leaving in the same
                   moment, "nobody gets paged". Better, still inward-facing: a carrier
                   outage and an on-call page are OUR problems, and describing how well we
                   handle them quietly asks the reader to care about our operations.
                   Each one is now written from the outside: sign in once, hear from us
                   where you actually look, and get the message late rather than never. The
                   mechanism is still there as the reason to believe it, just no longer the
                   subject of the sentence. */ }
              {/* THE LEAD ABOVE DELIBERATELY DOES NOT LIST THESE THREE. It used to end
                  "...you don’t keep repeating yourself, updates reach you where you are,
                  follow-ups happen automatically, and every experience feels familiar" -
                  which pre-announced all three beats a reader had not reached yet, and
                  duplicated the third one WORD FOR WORD about 150px above it. It also
                  promised four things while only three follow, the fourth being the beat
                  deleted earlier. Do not reintroduce a summary list there.
                  ON "AI FOUNDATION", WHICH HAS NOW GONE BOTH WAYS. It was cut from this
                  lead on the reasoning that the three beats below describe single sign-on,
                  multichannel delivery and automatic retry - none of which is AI - and that
                  labelling plumbing as AI invites a reader to discount the honest parts.
                  The owner then confirmed the positioning, so "AI" was restored here - and
                  has now come out again, because the HERO carries it: the h1 frame reads
                  "Everyday AI, built for". Saying "one AI foundation" one screen below that
                  put AI twice in quick succession, which is the same redundancy this section
                  was cleaned up to remove. The page still says AI once, above the fold, where
                  positioning belongs. The distinction that
                  made it honest while it was here: "one AI foundation" described the
                  PLATFORM the services share, not a claim that each beat below is itself AI. Keep
                  it that way - if a beat ever asserts AI, it needs something behind it.
                  "Nothing falls between them" replaces "You never have to manage the joins
                  between them", which was awkward and put the reader in charge of plumbing
                  they were just told not to think about. */}
              {/* THREE beats. It was four: a fourth read "It remembers the context", which
                  said the same thing as the closing band's "Tell us once. We remember the
                  context." about 200px further down the same page, and the same thing again
                  as the first beat's "your context carries forward". Three claims, one
                  idea. Removing it also evens the two columns of this section, which the
                  sticky copy column had been overrunning.
                  NO CHANNEL NAMES ON THIS PAGE, and that reverses an earlier decision
                  recorded here. They had been restored on the reasoning that the
                  no-service-names rule covers services, not delivery channels - which is
                  still true as a rule. The owner has since scoped it differently: the home
                  page does not promote WhatsApp. "Updates reach you wherever you already
                  are" carries the meaning without naming any channel.
                  Naming SMS, email and phone while omitting WhatsApp was the one option
                  ruled out - in India that reads as an oversight rather than a choice.
                  THIS IS SPECIFIC TO THE HOME PAGE. /hilos/ is deliberately
                  WhatsApp-led and its hero still rotates the four channels; do not
                  propagate this edit there. The floating WhatsApp support button stays on
                  every public page including this one - it is a way to reach us, not a
                  claim about what we sell.
                  Beat 1 names no auth mechanism either: no account, no sign-in, no OTP.
                  That was "One account. One continuous experience. / Sign in once..." and
                  promised a login model the owner has not committed to. */}
              <ul className="home-flow-list">
                <li>
                  <strong>Less to repeat</strong>
                  <span>What you share carries forward.</span>
                </li>
                <li>
                  <strong>Updates come to you</strong>
                  <span>Stay informed as your request progresses.</span>
                </li>
                <li>
                  <strong>We handle follow-ups</strong>
                  <span>We help keep your request moving.</span>
                </li>
              </ul>
            </div>
          </section>
          </section>

          {/* THE CLOSING BAND, AND WHY IT IS NOT A SERVICE DIRECTORY ANY MORE.
              This slot held a ten-card grid listing every service by name. The owner's
              objection was that the list is not a fixed set - it is an internal, moving
              inventory - so publishing it on the home page made a promise about scope that
              would be wrong again every time something was added or retired. A closing
              argument does not go stale; a roster does.

              NOTHING IS ORPHANED BY REMOVING IT. Every product page is still linked from
              the header mega-menu, which renders on all sixteen public routes, and all of
              them are still in the sitemap - so the internal linking that made the grid
              worth having is intact without the home page having to enumerate anything.

              THE ANIMATION IS SCROLL-TRIGGERED, NOT LOOPING, and that is the point. There
              are already two continuously moving things above this - the rotating headline
              and the streaming panel - so a third loop would compete with both. This
              reveals once per full top-to-bottom pass: the lime rule draws itself across and
              the three lines stagger in behind it; small reverse scrolls never restart it. */}
          <ClosingBand id="home-close" managedMotion eyebrow="Everyday Bharat"
            title="Start with what you need today."
            lead="Bring us what’s next, and tell us in your own words."
            points={ [ 'Prices up front. Know the cost before you commit.', 'Your language. Use the one you’re comfortable in.', 'Clear status. See where everything stands.' ] }
            renderPoint={ ( point, index ) => {
              const label = [ 'Prices up front.', 'Your language.', 'Clear status.' ][ index ];
              return <>
                <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  { index === 0 && <path d="M4 2.5h16v19l-4-2-4 2-4-2-4 2zM9 6h7M9 9h7M9 6h2a3 3 0 0 1 0 6H9l5 5" /> }
                  { index === 1 && <path d="M21 14a4 4 0 0 1-4 4H9l-6 4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M8 10l3 3 5-5" /> }
                  { index === 2 && <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.8 2.8 5.5-6" /></> }
                </svg>
                <span>{ label && point.startsWith( label ) ? <><strong>{ label }</strong>{ point.slice( label.length ) }</> : point }</span>
              </>;
            } }
            href="/contact/" action="Tell us what you need" />
        </div>
      </main>
      <style jsx>{`
        /* TWO-COLUMN BAND: terminal left, explanation right.
           The panel is 1fr and the copy column is a fixed 380px rather than the reverse,
           because the terminal's content is monospace at a fixed size and reflows badly
           when squeezed, while prose reflows cleanly at any width.
           align-items:start keeps the copy at the top of the band instead of centring it
           against a 650px panel, which would leave a gap above and below it.
           Collapses to one column at 1024px - below that a 380px sidebar alongside a
           terminal gives both columns too little, and the copy reads better above the
           panel where it introduces it. */
        .home-flow{
          display:grid;
          grid-template-columns:minmax(0,1fr) 380px;
          gap:44px;
          align-items:start;
        }
        /* min-width:0 lets this grid child shrink below the terminal's intrinsic width (PR #932);
           overflow-x:clip is the ZOOM-CONTAINMENT addition - at a 200%-zoom reflow (~160 CSS-px
           viewport) the terminal's own fixed-size monospace lines overflow the shrunken panel,
           and without a clip here that overflow became the page floor (a .wt-request line reached
           ~181px against a 128px panel). Clipping at the panel - the home-shell box this page owns
           - contains it WITHOUT touching WorkflowTerminal, which styles itself. Normal-zoom layout
           is unchanged: the panel is wide enough there that nothing reaches the clip. overflow-x:
           hidden is the fallback for engines without clip. NO backtick in this comment. */
        .home-flow-panel{min-width:0;overflow-x:hidden;overflow-x:clip}
        /* S2 heading block. Spans both columns. Section rung for the heading, body rung for the
           lead (22px from 1024px, as in the approved mockup). 16px under the heading and 32px
           under the lead, so the panel sits 32px below the lead whatever the grid gap is. */
        .home-flow-intro{grid-column:1/-1;min-width:0;margin-block-end:-12px}
        /* S4 heading and reserved slot. Same section rung as the S2 heading. 24px heading to slot.
           The slot stays blank and unoutlined. */
        .home-everything{min-width:0}
        /* R9: from 768px every Home section gap is 96px (the .home-layout gap). Two shared rules
           would trim the hero gap, so Home cancels them here and the shared token stays as is:
           the fine-pointer hero margin from PublicPageFoundation (-32px over 1024px), and the
           old 64px trim for S4 between 768 and 1024px. Phones keep 64px. */
        @media(min-width:768px){
          .home-layout > .home-hero{margin-block-end:0}
          .home-everything{margin-block-start:0}
        }
        .home-who{display:grid;grid-template-columns:minmax(0,1fr);gap:32px;margin-block:24px 64px;min-width:0}
        .home-who-left,.home-who-right{min-width:0}
        .home-who-eyebrow{display:flex;align-items:center;gap:10px;margin:0 0 12px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600;line-height:1.3;color:var(--public-heading)}
        .home-who-dot{flex:none;box-sizing:border-box;inline-size:12px;block-size:12px;border-radius:50%;background:var(--public-brand-lime);border:2px solid var(--public-brand-green)}
        .home-who-title{
          margin:0 0 16px;max-inline-size:9ch;font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
          letter-spacing:var(--public-section-tracking);color:var(--public-heading);text-wrap:balance;overflow-wrap:break-word;
        }
        .home-who-lead{margin:0;max-inline-size:34ch;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body);text-wrap:pretty;overflow-wrap:break-word}
        .home-who-rhead{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 12px}
        .home-who-rtitle{margin:0;font-size:var(--public-card-size);font-weight:700;line-height:1.25;color:var(--public-heading)}
        .home-who-hint{margin:0;font-size:16px;line-height:1.3;color:var(--public-body)}
        /* HF1 cards: 2 columns at every width, the right column 45px lower. 44px+ targets (the
           whole card is the link), name bottom-left, pastel fill and edge from the shared palette. */
        .home-who-cards{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
        .home-who-cards > li{display:flex;min-width:0}
        .home-who-cards > li:nth-child(even){margin-block-start:45px}
        .home-who-cards :global(.home-who-card){box-sizing:border-box;display:grid;grid-template-rows:1fr auto;justify-items:start;inline-size:100%;min-block-size:220px;padding:14px;
          border:1px solid var(--who-edge);border-radius:12px;background:var(--who-fill);color:var(--public-brand-green);text-decoration:none}
        .home-who-cards :global(.home-who-card):focus-visible{outline:3px solid var(--public-control-focus,#2563eb);outline-offset:2px}
        .home-who-art{place-self:center;inline-size:min(120px,78%);block-size:auto;aspect-ratio:1;overflow:visible}
        .home-who-label{font-size:max(17px,var(--public-phone-text-floor));line-height:1.2;font-weight:700;letter-spacing:-.01em;color:var(--public-brand-green);overflow-wrap:break-word}
        @media(min-width:768px){
          .home-who{margin-block-end:96px}
          .home-who-cards :global(.home-who-card){min-block-size:260px}
          .home-who-art{inline-size:min(130px,70%)}
          .home-who-cards{gap:16px}
        }
        @media(min-width:1024px){
          .home-who{grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:48px;align-items:start}
        }
        .home-flow-intro-title{
          margin:0 0 16px;font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
          letter-spacing:var(--public-section-tracking);color:var(--public-heading);text-wrap:balance;overflow-wrap:break-word;
        }
        .home-flow-intro-lead{
          margin:0;max-inline-size:40ch;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);
          letter-spacing:var(--public-body-tracking);color:var(--public-body);text-wrap:pretty;overflow-wrap:break-word;
        }
        /* ZOOM CONTAINMENT (unified-mobile Phase 1). The copy column is the OTHER grid child,
           and a grid item defaults to min-width:auto, so at a 200%-zoom reflow (~160 CSS-px
           layout viewport) its list rows could not shrink below their content and became the
           page floor after the hero was contained (measured 170.5px-wide rows at a 160px
           viewport). min-width:0 lets it shrink like the panel beside it; overflow-wrap on the
           list text lets a long body line break rather than set an intrinsic floor. Normal-zoom
           layout is unchanged - the column only shrinks when the viewport forces it. */
        .home-flow-copy{min-width:0}
        .home-flow-list li{overflow-wrap:break-word}
        /* NOT STICKY, AND THE STICKY IT REPLACES WAS DOING NOTHING IT CLAIMED TO.
           This was position:sticky;top:128px under a comment saying the explanation "stays level
           with the panel while the eye follows the stream". It cannot. A sticky element only
           travels inside its own containing block, which here is the 650px grid band, and this
           column measures 570px - so the total sticky travel was 80px, against 1350px of stream
           in the panel beside it. It could stay level with about 6% of the thing it was said to
           follow, and the other 94% it scrolled away exactly like a static element.
           Measured at 1280x800: the column left the sticky position between scrollY 400 and 800
           and was above the viewport from there on.
           So it is static, which is what it was behaving as. align-items:start on the grid is
           what actually keeps it at the top of the band. If the intent ever returns, the honest
           way to get it is a taller band or a shorter column, not a sticky with no room. */
        /* Section h2: 700, HEAVIER than the hero h1's 600. That inversion is deliberate.
           The SIZE is now clamp(28px,3.2vw,40px) with lh 1.08 and ls -1.2px, which is
           identical to .home-close-title below - and that is the point of the change.
           This rule used to read clamp(26px,2.6vw,34px)/1.1/-1px under a comment claiming
           it was "the contract's rung ... the same on every page". It was neither: it
           resolved to 33.28px at 1280 while the other section heading on THIS page
           resolved to 40px, so one page carried two different section-h2 sizes for the
           same job, and the formula appeared nowhere else on the site.
           clamp(28px,3.2vw,40px)/700/1.08/-1.2px is the de-facto site rung - byte for byte
           the same declaration as .home-close-title, .cl-h2, .mo-h2, .brx-h2 and .pdp-h2,
           i.e. 12 headings across 10 public pages. Measure with
           node tools/browser/typecheck.js before changing it. (No backticks in this
           comment on purpose: it sits inside a style jsx template literal, where one
           stray backtick ends the literal and once produced 520 tsc errors.)
           NOTE this is not yet what .kiro/steering/hilos-design.md (retired 2026-10-09, af7858fa) says. The contract
           specifies clamp(32px,4.2vw,54px), which exists on /hilos/ and nowhere else;
           reconciling the two is an owner decision, and typecheck.js reports the gap. */
        .home-flow-title{
          font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
          letter-spacing:var(--public-section-tracking);color:var(--public-heading);margin:0 0 14px;text-wrap:balance;
        }
        /* The one body level: 20px/400/1.4/-.125px. */
        .home-flow-lead{
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
          color:var(--public-body);margin:0 0 24px;
        }
        /* EQUAL-HEIGHT ROWS, AND THAT IS THE FIX RATHER THAN A PREFERENCE.
           Each beat's lime rule is a border-inline-start on its own li, so every bar was
           exactly as tall as its own copy - and the bodies wrap to different line counts.
           Measured: 118 / 90 / 90 at 1280, and 118 / 90 / 118 at 390, so the bars were
           unequal AND the pattern changed with the viewport, which is what made it read as
           arbitrary rather than deliberate.
           grid with grid-auto-rows:1fr makes every row the height of the tallest, so the three
           bars match at every width while the rule still spans its whole beat - which is the
           thing the border was for. The alternative was a short fixed marker like
           .wt-lane-bar, but that turns a rule that brackets the text into a bullet beside it.
           The cost is honest: the two shorter beats gain the difference as whitespace, so the
           band grows by that much. Cheaper than copy edited to equal length, which would be
           changing what the page says to fix how it looks. */
        /* grid-template-columns:minmax(0,1fr) is the ZOOM-CONTAINMENT half of this rule. The
           single implicit column was auto-sized (minmax(min-content,max-content)), so each row
           grew to its content's max-content width and set the page floor at a 200%-zoom reflow
           (~160 CSS-px viewport). minmax(0,1fr) lets the column shrink to the container width so
           the rows wrap instead; the grid-auto-rows:1fr equal-height behaviour below is
           unaffected, and normal-zoom layout is unchanged because 1fr equals the full width there. */
        .home-flow-list{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:1fr;gap:18px}
        /* LIME, AND 3px RATHER THAN 1px - both parts are deliberate.
           This was a 1px #e5e7eb hairline. The owner asked for the separating line to be
           lime green, and lime simply does not survive at 1px: #d1f470 measures about
           1.4:1 against white, so a hairline of it reads as almost nothing on a bright
           screen - the change would have been invisible and the request unmet.
           3px is not a violation of the 1px-static / 2px-hoverable border rule either.
           That rule governs BORDERS ON SURFACES, where thickness signals whether a box can
           be hovered; this is a typographic accent bar beside text, a different role, and
           at 3px it cannot be mistaken for a hover affordance the way 2px could.
           padding-left goes 16px -> 18px to keep the optical gap between bar and text the
           same now that the bar is 2px wider. */
        /* LOGICAL: the accent bar belongs on the edge the reader starts from. As border-left
           it stayed on the physical left in Arabic, where it reads as a bar the text has
           already passed rather than one introducing it. */
        /* THREE COLOURS, ONE PER BEAT - owner's choice of option B from docs/divider-review.
           All three were lime #d1f470 until 2026-09-28.

           WHY THE MOCK'S OWN COLOURS ARE NOT THE ONES HERE. The mock offered amber #f0a818,
           purple #9849e8 and green #3da35a - the first three of the four subject hues - and
           its cost table claimed "all three are >=3:1 on white". That was wrong, and measured
           rather than assumed the moment it came to be built:

             #f0a818 amber    2.04:1   <- fails
             #9849e8 purple   4.72:1
             #3da35a green    3.19:1
             #2563eb blue     5.17:1
             #dc2626 red      4.83:1
             #d1f470 lime     1.24:1   <- what shipped before, and see below

           Amber is out on the measurement. Red is out for a different reason: on a beat that
           reads "Follow-ups happen automatically", a red rule reads as a warning about the
           thing being described. Blue replaces amber, so the set is green / blue / purple -
           3.19, 5.17 and 4.72 - every one above 3:1, and no new colour value anywhere: all
           three are already in this repo's per-subject palette.

           ON THE 3:1 FLOOR NOT STRICTLY APPLYING, because it is worth being honest about
           which rule is doing the work. WCAG 1.4.11 covers graphics REQUIRED to understand
           content, and these rules are decorative - each beat's text is complete without
           them, which is why lime at 1.24:1 was acceptable for as long as it shipped. The
           reason to hold 3:1 now is different: the moment three bars differ, the difference
           is something a reader is meant to perceive, and amber at 2.04:1 beside purple at
           4.72:1 would have read as one washed-out bar and two solid ones - inconsistent
           weight rather than three colours.

           NOT AN ENCODING, so 1.4.1 (Use of Colour) is not engaged: the three beats are told
           apart by their own sentences, and the colours carry no meaning a reader has to
           decode. If a bar colour ever comes to mean something, it needs a second signal.

           WORTH KNOWING: band 1's hero pill rotates these same hues for its four audiences
           (amber consumers, purple enterprises, green climate tech, red frontier tech), so
           purple appears in two places on this page meaning two unrelated things. Judged
           acceptable - the pill shows one hue at a time, rotating, roughly 1000px above three
           static bars - but that is the cost of reusing the palette rather than inventing
           colours, which is the trade the owner picked.

           Hue-to-beat is deliberate, not arbitrary: green for continuity, blue for delivery
           (it is the messaging hue elsewhere in this repo), purple for the automated system. */
        .home-flow-list li{--flow-accent:#3da35a;position:relative;padding:14px 16px 14px 24px;border:0;border-radius:12px}
        .home-flow-list li:nth-child(2){--flow-accent:#2563eb}
        .home-flow-list li:nth-child(3){--flow-accent:#9849e8}
        .home-flow-list li::before{content:"";position:absolute;inset-block:10px;inset-inline-start:10px;inline-size:4px;border-radius:999px;background:var(--flow-accent);opacity:calc(.45 + .55 * var(--sync-on,0));transform:scaleY(calc(.55 + .45 * var(--sync-on,0)))}
        /* Approved readable motion; a fresh return to the top can replay the entrance without changing layout or rotation. */
        @media(prefers-reduced-motion:no-preference){
          .home-flow-intro-title[data-home-motion-in]{animation:home-section-rise .48s cubic-bezier(.16,1,.3,1) backwards}
          .home-flow-intro-lead[data-home-motion-in]{animation:home-section-rise .45s cubic-bezier(.16,1,.3,1) .12s backwards}
          .home-flow-title[data-home-motion-in],.home-flow-copy[data-public-motion-in] .home-flow-title{animation:home-section-rise .48s cubic-bezier(.16,1,.3,1) backwards}
          .home-flow-lead[data-home-motion-in],.home-flow-copy[data-public-motion-in] .home-flow-lead{animation:home-section-rise .45s cubic-bezier(.16,1,.3,1) .12s backwards}
          .home-flow-list li[data-home-motion-in],.home-flow-list[data-public-motion-in] li{animation:home-section-rise .48s cubic-bezier(.16,1,.3,1) backwards}
          .home-flow-list li[data-home-motion-in]:nth-child(2),.home-flow-list[data-public-motion-in] li:nth-child(2){animation-delay:.12s}
          .home-flow-list li[data-home-motion-in]:nth-child(3),.home-flow-list[data-public-motion-in] li:nth-child(3){animation-delay:.24s}
          @keyframes home-section-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
        }
        /* Card-heading rung at the small end: 17px/700, a step below .pp-strip-title's
           22px because these sit inside a sidebar rather than on the page. */
        /* BOTH RUNGS WERE OFF THE CONTRACT LADDER, measured against every other text
           element on this page. The title was 17px - the site's BASE body size - where the
           contract's card-heading rung is 22px/700 (the same rung as .pp-strip-title and
           .trust-wordmark). The body was 16px, which made it the SMALLEST text on the page,
           below the 17px base and well below the contract's single body level of 20px/400
           that .home-sub, .home-flow-lead and .home-close-lead all already use. It also
           carried no letter-spacing while every other body rung uses -.125px.
           Both are now on their proper rungs. Everything here is Inter, as it already was -
           there was never a font-family mismatch, only a size one. */
        .home-flow-list strong{display:block;margin:0 0 6px;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);letter-spacing:var(--public-card-tracking);line-height:var(--public-card-leading);color:var(--public-heading);text-wrap:balance}
        /* Body rung at the neutral colour rgba(0,0,0,.898), matching .home-flow-lead,
           .home-sub and .home-close-lead. It was rgba(0,0,0,.54) (muted grey), which made
           this the only body copy on the page at that colour and read as a different, lighter
           treatment than the closing-band list beside it (which was #1a3a2a green). Both
           lists are now on the one neutral body colour so the two sections read as siblings. */
        .home-flow-list span{display:block;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body)}

        @media(max-width:1024px){
          .home-flow{grid-template-columns:minmax(0,1fr);gap:32px}
          .home-flow-intro{margin-block-end:0}
          /* Runtime first on narrow screens. The DOM already renders .home-flow-panel before
             .home-flow-copy, so keeping natural order puts the Platform Runtime trace above
             "The part you don’t have to think about" and its three explanatory points. */
        }

        /* The font stack is declared here, not inherited. This is the same stack .page
           declares on /hilos/, and the declaration is unchanged.
           THE REASON RECORDED HERE WAS WRONG AND IS CORRECTED, not deleted - it claimed a
           dependency that would have made removing an import look dangerous. It said the
           page rendered in Inter "only because @aws-amplify/ui-react's styles.css sets a
           font-family on body", and that Pages.css's --font-sans "contains no Inter at
           all". Measured in a browser: body's computed family is
           'Inter', ui-sans-serif, system-ui, … which is Layout.css:116's value, NOT
           Amplify's ('Inter', -apple-system, BlinkMacSystemFont, …), and Pages.css:60
           begins with 'Inter'. The Amplify stylesheet is no longer a global import;
           src/styles/amplify-base.css holds the handful of rules it was contributing. */
        /* MIN-HEIGHT: the intent is "at least a screenful", and it was written as
           calc(100vh - 69px) with a second value of calc(100vh - 85px) under 768px. Both
           were wrong in the same two ways.
           The subtrahend matched nothing. 69 and 85 correspond to no element in this
           layout - the header is 108px and 96px, the footer 179px and 192px - so they
           could not be maintained against anything, and nothing would have noticed if a
           real height changed.
           100vh is the wrong unit on a phone: it means the viewport with the browser
           chrome HIDDEN, so an element sized to it is taller than what the visitor can
           actually see. dvh is the unit that tracks the visible viewport, declared second
           so a browser without it keeps the vh value rather than nothing.
           This is currently invisible because the page's content is three times a
           viewport, so min-height never binds - which is exactly what makes it a trap for
           whoever shortens this page and then wonders why the fold is in the wrong place. */
        .home-shell{
          min-height:100vh;
          min-height:100dvh;
          padding-top:var(--public-shell-header-height);
          box-sizing:border-box;
          background:var(--public-bg);
          font-family:var(--font-sans);
          color:var(--public-text);
        }
        /* gap:96px is the SECTION rhythm and stays that even though there is one
           section today - it is what the next block will sit on. The eyebrow-to-
           headline distance is deliberately NOT this gap: it is 20px, owned by
           .home-eyebrow below, matching .hero-eyebrow on Grahak OS and .vl-eyebrow
           on Nano Climate. That is why the badge and the headline are wrapped in
           .home-hero rather than being two flex children - as siblings they would
           have been pushed 96px apart. */
        .home-layout{
          width:100%;
          max-width:var(--public-content-max);
          margin:0 auto;
          padding:var(--public-hero-top) var(--public-page-gutter) var(--public-page-bottom);
          padding-left:var(--public-safe-gutter-left);
          padding-right:var(--public-safe-gutter-right);
          box-sizing:border-box;
          display:flex;
          flex-direction:column;
          gap:var(--public-hero-section-gap);
          /* ZOOM CONTAINMENT (unified-mobile Phase 1) - the page-level backstop. Each section
             above is contained on its own, but .home-layout wraps them all and clipping here
             guarantees no descendant can give the PAGE horizontal scroll at a 200%-zoom reflow,
             which is the device-compat contract (no horizontal scroll from 320px up, honoured to
             200% zoom). min-width:0 keeps this flex-column item from being floored by a child's
             intrinsic width. At normal zoom nothing overflows the 1300px canvas, so the clip never
             bites and layout is unchanged. overflow-x:hidden is the fallback for engines without
             clip. NO backtick in this comment. */
          min-width:0;
          overflow-x:hidden;
          overflow-x:clip;
        }
        /* align-items:flex-start replaces the align-self the eyebrow used to carry.
           Without it the badge is stretched to the full 1300px measure by the flex
           default. It has to be handled on a wrapper rather than passed to the badge:
           styled-jsx does not scope composite components, so anything sent in from
           this page arrives unstyled. */
        /* ZOOM CONTAINMENT (unified-mobile Phase 1). At 200% zoom a phone reflows to a
           ~160-188 CSS-px layout viewport, and the hero was the one home-shell box that set a
           ~234px page floor: the rotating pill is a nowrap lozenge whose active word returns to
           flow (position:static), so its measured intrinsic width could not shrink and pushed
           document.scrollWidth past the viewport (measured 74px over at 160, 46px at 188).
           min-width:0 lets this flex item shrink below its content's intrinsic width, and
           overflow-x:clip lets the pill overflow its OWN box at that extreme without the page
           gaining horizontal scroll - the pill keeps its measured-width glide, the h1 keeps a
           constant height, and normal-zoom layout is unchanged because nothing overflows there.
           clip (not scroll) so no stray scrollbar appears; overflow-x:hidden is the fallback for
           engines without clip and behaves the same for this case (no programmatic scroll here).
           NO backtick in this comment - a stray one ends the styled-jsx CSS literal. */
        .home-hero{
          display:flex;
          flex-direction:column;
          align-items:flex-start;
          min-width:0;
          max-width:100%;
          overflow-x:hidden;
          overflow-x:clip;
        }
        /* Hero h1 rung from the design contract: 600, which is LIGHTER than the 700
           section level. That inversion is notion's and is intentional - the same
           note guards .vl-head and .hero-left h1. Do not "correct" it.

           LETTER-SPACING IS IN em, AND IT USED TO BE THREE FIXED PIXEL VALUES.
           font-size here is fluid - clamp(36px,4.3vw,60px) - but the tracking was -2.2px
           with media-query overrides to -1.2px under 768 and -.8px under 480. A fixed px
           value against a fluid font means the OPTICAL tightness changes with the width,
           and measured across the breakpoints it swung from -2.22% to -6.11% of the font
           size: a 2.75x spread. The worst case was 768-820px, where the font is still at
           the 36px clamp floor while the tracking was the value chosen for 60px, so a
           tablet headline carried nearly twice the tightness of the desktop one it was
           tuned for.
           -0.04em is -4% at every size. It deliberately barely moves what was signed off -
           at 1440 the tracking goes from -2.2px to -2.4px and the h1 from 556px to 552px,
           which is not visible - while fixing the tablet case. It also lets both media-query
           overrides go, so there is one number here instead of three and the next change to
           font-size cannot desynchronise them again. */
        .home-head{
          font-size:var(--public-hero-size);
          font-weight:var(--public-hero-weight);
          line-height:var(--public-hero-leading);
          letter-spacing:var(--public-hero-tracking);
          color:var(--public-heading);
          margin:0;
          /* 900px CAPS the measure; min(...,100%) also keeps it within a reflowed viewport at
             200% zoom (the cap never floors the width). min-width:0 lets the h1 shrink below the
             nowrap pill's intrinsic width so it no longer sets a page min-width floor - paired
             with overflow-x:clip on .home-hero above, the pill overflows its own box, not the
             page. The headline text still wraps normally; the pill still glides to its measured
             width. */
          max-width:min(900px, 100%);
          min-width:0;
        }
        /* The single body rung, matching .hero-left p on Grahak OS exactly. The
           contract allows ONE body level across a page and this is it.
           max-width is 560px rather than the headline's 900px: at 20px the 900px
           measure runs to ~110 characters a line, well past the 45-75 the rest of
           the site holds to. 24px above it is the hero's paragraph gap. */
        .home-sub{
          font-size:var(--public-body-size);
          font-weight:var(--public-body-weight);
          line-height:var(--public-body-leading);
          letter-spacing:var(--public-body-tracking);
          color:var(--public-body);
          margin:var(--public-hero-description-gap) 0 0;
          max-width:var(--public-copy-max);
          /* At a flat 560px this sentence broke after "over" and left "scale." alone
             on the second line. balance evens the two lines instead of filling the
             first greedily. It is a progressive enhancement - unsupported browsers
             get the greedy break, which is the current behaviour, not a regression -
             so it needs no @supports guard. Only safe because this is a short,
             known-length string; balance is capped at a handful of lines and is the
             wrong tool for flowing body copy. */
          text-wrap:balance;
        }

        /* Blocks, so the frame and the pill never share a line. See the note in the
           markup: this is what stops the h1's height depending on which word is active.
           The pill itself - its lozenge, dot, width glide, word fade
           - now lives in RotatingPill, which self-scopes its own rp-* CSS and is driven by
           the shared finite CSS entrance. styled-jsx here cannot
           reach a child component's markup, which is why the pill owns its own styles. */
        .home-head-line{display:block;max-width:100%;overflow-wrap:anywhere;text-wrap:balance}
        .home-sub,.home-everything-title,.home-flow-intro-title,.home-flow-intro-lead,.home-flow-title,.home-flow-lead,.home-flow-list li{overflow-wrap:anywhere}

        /* Foldable hinge progressive enhancement. Normal responsive widths cannot represent an
           occluded physical hinge. If a browser exposes two side-by-side viewport segments,
           keep Home's single-column reading surface wholly inside one pane rather than spanning
           critical copy/controls across the hinge. Unsupported browsers ignore this safely. */
        /* Home closing CTA is meaningful action copy, not metadata; keep the 18px app rung
           on desktop/tablet as well as phones.
           THESE SELECTORS NAME THE BAND (.cb.home-close) BECAUSE THE BARE ONES NEVER APPLIED.
           .home-close-cta is one class, and ClosingBand's own scoped .cb-cta.jsx-* rule is two,
           so the scoped 17px won: measured 17px at every width on 2026-10-26, and the phone
           rules below lost the same way (the closing heading stayed 28px under a 32px section
           heading). Three classes outrank the scoped rules without !important and still match
           only Home's band, so other routes stay untouched until their own migration.
           The closing heading also balances at every width. The sitewide balance rule stops at
           767px, so tablets and desktop got the greedy break, which left "today." alone. */
        /* Keep the shared ClosingBand unchanged on product pages. */
        :global(.cb.home-close .home-close-panel){
          display:grid;grid-template-columns:minmax(0,1fr);row-gap:14px;align-items:start;
          border-radius:16px;background:#f7fbe6;border:1.5px solid #c5e76d;padding:clamp(24px,4vw,48px)
        }
        :global(.cb.home-close .home-close-panel > *){margin:0;min-width:0}
        :global(.cb.home-close .home-close-eyebrow){grid-area:1/1;padding-inline-start:36px;font-size:16px;letter-spacing:1.7px}
        :global(.cb.home-close .home-close-rule){
          grid-area:1/1;align-self:center;width:25px;height:3px;border-radius:3px;background:#99c534
        }
        :global(.cb.home-close .home-close-title){line-height:1.08;max-width:17ch}
        :global(.cb.home-close .home-close-lead){font-size:var(--public-body-size);line-height:1.52;max-width:397px;text-wrap:balance}
        :global(.cb.home-close .home-close-points){gap:0;max-width:none}
        :global(.cb.home-close .home-close-panel .home-close-points > li){
          display:flex;align-items:center;gap:20px;padding:23px 0;font-size:18px;line-height:1.45
        }
        :global(.cb.home-close .home-close-points > li::before){display:none}
        :global(.cb.home-close .home-close-points > li + li){border-top:1px solid #d7e5c3}
        :global(.cb.home-close .home-close-points span){min-width:0;overflow-wrap:anywhere}
        :global(.cb.home-close .home-close-points strong){display:block;font-size:20px;letter-spacing:-.03em;font-weight:680}
        :global(.cb.home-close .home-close-points svg){
          flex:none;box-sizing:border-box;width:56px;height:56px;border-radius:15px;padding:13px;
          background:#e0f2d2;color:#287a49
        }
        :global(.cb.home-close .home-close-points li:nth-child(2) svg){background:#dfecff;color:#3269c4}
        :global(.cb.home-close .home-close-points li:nth-child(3) svg){background:#eee5ff;color:#824bc6}
        :global(.cb.home-close .home-close-cta[data-wc-action]){justify-self:start;margin-block-start:10px}
        @media(min-width:900px){
          :global(.cb.home-close .home-close-panel){
            grid-template-columns:repeat(2,minmax(0,1fr));
            grid-template-areas:"label points" "title points" "lead points" "action points";
            column-gap:clamp(32px,4vw,56px);row-gap:18px
          }
          :global(.cb.home-close .home-close-eyebrow),:global(.cb.home-close .home-close-rule){grid-area:label}
          :global(.cb.home-close .home-close-title){grid-area:title}
          :global(.cb.home-close .home-close-lead){grid-area:lead}
          :global(.cb.home-close .home-close-cta){grid-area:action}
          :global(.cb.home-close .home-close-points){grid-area:points;align-self:center}
        }
        @media(max-width:899px){
          :global(.cb.home-close .home-close-panel){padding:26px 21px;border-radius:14px}
          :global(.cb.home-close .home-close-lead){font-size:var(--public-body-size);text-wrap:pretty;max-width:54ch}
          :global(.cb.home-close .home-close-panel .home-close-points > li){gap:14px;padding:16px 0;font-size:18px}
          :global(.cb.home-close .home-close-points strong){font-size:20px}
          :global(.cb.home-close .home-close-points svg){width:44px;height:44px;border-radius:12px;padding:10px}
          :global(.cb.home-close .home-close-cta[data-wc-action]){margin-block-start:0}
        }
        /* Phones: taller closing card, same padding and row spacing as the approved mockup. Height only. */
        @media(max-width:767px){
          :global(.cb.home-close .home-close-panel){padding:calc(var(--space-10) + var(--space-1)) var(--space-6) var(--space-12)}
          :global(.cb.home-close .home-close-panel .home-close-title){margin-block-end:var(--space-5)}
          :global(.cb.home-close .home-close-panel .home-close-lead){margin-block-end:var(--space-3)}
          :global(.cb.home-close .home-close-panel .home-close-points > li){padding-block:calc(var(--space-6) + 2px)}
          :global(.cb.home-close .home-close-panel .home-close-cta[data-wc-action]){margin-block-start:var(--space-5)}
        }
        @media(max-width:319px){
          :global(.cb.home-close .home-close-panel .home-close-points > li){flex-direction:column;align-items:flex-start;gap:8px}
          :global(.cb.home-close .home-close-rule){display:none}
          :global(.cb.home-close .home-close-eyebrow){padding-inline-start:0}
        }
        @media(prefers-reduced-motion:no-preference){
          @keyframes home-benefit-icon{from{opacity:0;transform:scale(.85)}to{opacity:1;transform:scale(1)}}
          :global(.cb.home-close .home-close-points li[data-home-motion-in] svg){
            animation:home-benefit-icon .4s cubic-bezier(.16,1,.3,1) backwards
          }
          :global(.cb.home-close .home-close-points li:nth-child(1)[data-home-motion-in] svg){animation-delay:.34s}
          :global(.cb.home-close .home-close-points li:nth-child(2)[data-home-motion-in] svg){animation-delay:.42s}
          :global(.cb.home-close .home-close-points li:nth-child(3)[data-home-motion-in] svg){animation-delay:.5s}
          :global(.cb.home-close .home-close-eyebrow[data-home-motion-in] ~ .home-close-title),
          :global(.cb.home-close .home-close-eyebrow[data-home-motion-in] ~ .home-close-lead){
            animation:home-section-rise .48s cubic-bezier(.16,1,.3,1) .07s backwards
          }
          :global(.cb.home-close .home-close-eyebrow[data-home-motion-in] ~ .home-close-lead){animation-delay:.13s}
          :global(.cb.home-close .home-close-points > li[data-home-motion-in]:nth-child(1)){animation-delay:.18s}
          :global(.cb.home-close .home-close-points > li[data-home-motion-in]:nth-child(2)){animation-delay:.25s}
          :global(.cb.home-close .home-close-points > li[data-home-motion-in]:nth-child(3)){animation-delay:.32s}
          :global(.cb.home-close .home-close-cta[data-home-motion-in]:not(:focus)){animation-delay:.5s}
        }
        :global(.cb.home-close .home-close-cta){font-size:18px;max-width:100%;min-width:0;justify-content:center;text-align:center;overflow-wrap:anywhere}
        :global(.cb.home-close .home-close-title){text-wrap:balance;overflow-wrap:anywhere}
        :global(.cb.home-close .home-close-lead),
        :global(.cb.home-close .home-close-eyebrow){overflow-wrap:anywhere}
        /* Shared footer and action rail own their safe gutters. */

        @media(horizontal-viewport-segments:2){
          .home-layout{
            width:env(viewport-segment-width 0 0);
            max-width:env(viewport-segment-width 0 0);
            margin-left:env(viewport-segment-left 0 0);
            margin-right:auto;
          }
          :global([dir='rtl']) .home-layout{
            width:env(viewport-segment-width 1 0);
            max-width:env(viewport-segment-width 1 0);
            margin-left:env(viewport-segment-left 1 0);
            margin-right:0;
          }
        }

        @media(max-width:767px){
          /* Leave room below the closing card for the fixed support pill. */
          :global(.cb.home-close .home-close-panel){padding:24px 20px}
          /* R3: 48px icons share one left edge; the shared CTA spans the card with no arrow. */
          :global(.cb.home-close .home-close-points svg){width:48px;height:48px;padding:11px}
          :global(.cb.home-close .home-close-cta[data-wc-action]){display:flex;justify-self:stretch;inline-size:100%;margin-block-start:8px;min-block-size:var(--public-cta-height);font-size:var(--public-mobile-cta-font-size)}
          /* Let the elapsed time wrap before it splits a command. */
          .home-flow-panel :global(.wt-call-main){flex-basis:max-content}
          .home-flow-panel :global(.wt-call-text),
          .home-flow-panel :global(.wt-line-text){text-wrap:pretty}
          .home-shell{padding-top:var(--public-shell-header-height)}
          .home-layout{
            padding:var(--public-hero-top) var(--public-mobile-page-gutter) var(--public-page-bottom);
            padding-left:var(--public-safe-gutter-left);
            padding-right:var(--public-safe-gutter-right);
            gap:var(--public-hero-section-gap);
          }
          /* line-height only. The letter-spacing override that used to sit here is gone:
             tracking is now -0.04em, which scales itself, so restating it per breakpoint is
             what caused the 2.75x optical swing this replaced. */
          /* APP-FIRST HOME REFERENCE. These values now come from the shared mobile foundation,
             making Home the locked reference consumer rather than a bag of one-off literals. */
          .home-head{font-size:var(--public-mobile-hero-size);line-height:1.1}
          /* The Runtime and its explanation are two beats of the same mobile section, but the
             old 32px tablet gap made them read as one crowded block. Reuse the canonical 64px
             mobile section rhythm here so the terminal hands off cleanly to the heading below. */
          .home-flow{gap:var(--public-mobile-section-gap)}
          .home-flow-intro{margin-block-end:calc(32px - var(--public-mobile-section-gap))}
          .home-flow-intro-title,.home-everything-title,.home-flow-title{font-size:var(--public-mobile-section-size)}
          .home-flow-list strong{font-size:var(--public-feature-heading-size)}
          /* Equal-height rows are useful beside the desktop terminal, where matching colour
             rails read as a set. On a phone the first benefit has substantially more copy, so
             forcing all three rows to its height creates large dead gaps around the shorter
             points. Let mobile rows size to content and use one explicit inter-point rhythm. */
          .home-flow-list{grid-auto-rows:auto;gap:28px}
          /* Home closing hierarchy remains the reference. */
          :global(.cb.home-close .home-close-title){font-size:var(--public-mobile-section-size)}

        }

        /* COMMON PHONE HERO. Keep the approved compact scale and one-line English
           frame when it fits. A translated phrase, larger system font or a narrower
           safe-area-adjusted measure must be allowed to wrap, not clipped by nowrap.
           The rotating pill still owns its separate line. */
        @media(min-width:280px) and (max-width:399px){
          .home-head{font-size:var(--public-narrow-hero-size)}
          .home-head-line{max-width:100%;white-space:normal;text-wrap:wrap}
          .home-flow-title{font-size:var(--public-mobile-section-size);max-width:min(288px,100%);text-wrap:balance}
          /* The closing section title shares the flow title's size here. Pinning only the flow
             title left / with two section-h2 sizes (28px and 30.23px at 390px). */
          :global(.cb.home-close .home-close-title){font-size:var(--public-mobile-section-size)}
        }
        @media(max-width:279px){
          /* Extreme reflow: the global fluid hero token already shrinks the English
             words; also allow longer translated words to wrap inside the pill.
             The inline measured width is intentionally overridden only here so
             the ordinary width-glide is untouched on physical phone widths. */
          .home-head-line{white-space:normal;text-wrap:wrap}
          .home-head :global(.rp-mark){display:inline-flex;align-items:center;gap:.18em;white-space:normal}
          .home-head :global(.rp-mark-dot){flex:0 0 .33em;margin-inline-end:0}
          .home-head :global(.rp-cycle){width:auto!important;min-width:0;max-width:100%;height:auto;line-height:1.1;transition:none}
          .home-head :global(.rp-cyc-word.on){max-width:100%;white-space:normal;overflow-wrap:anywhere}
          .home-flow-title{font-size:var(--public-mobile-section-size)}
          :global(.cb.home-close .home-close-title){font-size:var(--public-mobile-section-size)}
          :global(.cb.home-close .home-close-panel){padding:clamp(10px,5vw,28px)}
          :global(.cb.home-close .home-close-cta){padding:8px clamp(6px,4vw,14px)}
        }
      `}</style>
      <HomeMobilePilotStyles />
    </>
  );
};

export default HomePage;
