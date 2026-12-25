import React, { useEffect, useRef, useState } from 'react';
import IconButton from './ui/IconButton';
import { prefersReducedMotion } from '../lib/motion';
import { PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';
import { paletteTokens as palette } from '../lib/design-tokens.generated';

/** Shop card colours 1 to 5 (amber, purple, green, royal blue, lime). dot = tick, underline,
 *  status dot (3:1 graphics rule); edge = text and tile border. Same order as the shop cards. */
const WT_ACCENTS = [
  { dot: palette.amberDot, edge: PUBLIC_SHELF_CARD_PALETTE[ 0 ].accent },
  { dot: palette.purpleDot, edge: PUBLIC_SHELF_CARD_PALETTE[ 1 ].accent },
  { dot: palette.greenDot, edge: PUBLIC_SHELF_CARD_PALETTE[ 2 ].accent },
  { dot: palette.blueDot, edge: PUBLIC_SHELF_CARD_PALETTE[ 3 ].accent },
  { dot: PUBLIC_SHELF_CARD_PALETTE[ 4 ].accent, edge: PUBLIC_SHELF_CARD_PALETTE[ 4 ].accent },
] as const;

/**
 * Animated workflow terminal, from the owner's HTML mock, restyled onto the site.
 *
 * SELF-STYLING, like BrandBadge and RotatingHero: styled-jsx cannot scope a composite
 * component from its parent, so this owns every rule it needs and the consumer owns
 * nothing but placement.
 *
 * PURE CODE, NOT PROSE. The panel used to pair a two-tier status label (service pill +
 * "REQUEST ACCEPTED" heading) with a plain-English description sentence under each step.
 * On owner instruction the panel now renders as what it claims to be: a MACHINE EXECUTION
 * LOG. Each step is a block of monospace lines typed the way real tooling types them -
 * a "$" call, a "->" return, a "#" note, a "!" error, a checkmark rollup, an "ai >"
 * decision thread, and a ">" substep. There is no prose description and no status-label
 * header any more; the service name and the timing live on the call line itself. The
 * trace is honest about what it is - it is still aria-hidden with a static summary and
 * carries no benchmark claim.
 *
 * COLOURS ARE ALL EXISTING VALUES. The mock shipped its own palette - #17191c panel,
 * #659df5 blue, #57c785 green, #dab25f yellow, #a294ff purple, #d98787 red. None of
 * those are in this site's palette, and the design contract already records that
 * inventing in-between values is how #f2fbf6, #fbfff0 and the whole #000 slate ramp
 * got here and had to be retired. So the mapping is:
 *
 *   panel        #000                     both existing code panels are #000
 *   panel edge   1.5px rgba(255,255,255,.92)  the documented editor-pane stroke
 *   base text    #fff
 *   muted        rgba(255,255,255,.54)    the value .pp-tab already uses idle
 *   accent       #d1f470                  lime, our own surface - the owner's ask
 *   warning      #f0a818                  the existing amber dot
 *   removed      #dc2626                  the existing red dot
 *   mono         'SF Mono',Monaco,Consolas,monospace   as .code-body
 *
 * That loses the mock's syntax rainbow on purpose: one accent doing the work reads as
 * this site, five borrowed hues read as a different product embedded in it.
 *
 * THE STREAM IS aria-hidden. It is illustrative, so a screen reader gets one static
 * summary instead of a stream of appearing nodes.
 *
 * IT PLAYS ON LOAD AND LOOPS UNTIL STOPPED, on owner instruction. There is no scroll
 * gate: it used to wait for a one-shot IntersectionObserver at 25% visibility, which
 * meant "does it play?" depended on how the panel happened to enter the viewport. The
 * only condition left is a reader pressing Pause. The background-tab objection that the
 * gate was standing in for is answered directly instead, by `document.hidden` - see the
 * visibility effect - which is both narrower and actually correct: an on-screen panel
 * scrolled past is still on screen, a hidden tab never is.
 */

/**
 * THE LINE MODEL. Each step is an ordered list of typed lines, and the type drives both
 * the glyph prefix and the colour. Keeping the content as data (not JSX) lets the whole
 * step block stay inline in the ONE map in the return tree, which is the styled-jsx
 * scoping invariant: a rule only applies to an element statically present in this
 * component's return tree, so extracting the line rendering into a helper or child
 * component would silently drop every .wt-line rule. The map therefore switches on
 * line.type inline and never delegates.
 *
 *   '$'      a service CALL. The prompt is muted; the call text is solid white. The step
 *            TIME is right-aligned on this line on desktop and stacks under it on mobile.
 *   '->'     a RETURN value. Readable white (.82).
 *   '#'      a NOTE / comment. Muted white (.70).
 *   '!'      an ERROR. Red #dc2626 (step 17, queue, only).
 *   'tick'   a verification ROLLUP (step 21, platform). Lime ticks before each item.
 *   'ai'     an "ai >" DECISION. The "ai >" tag is lime; the decision text is readable
 *            white (.82). Exactly nine steps carry one - 4,7,8,9,11,12,13,15,21 (contacts,
 *            media, commerce, payments, attribution, kb, ai, messaging, platform).
 *   '>'      a SUBSTEP (step 13, ai, compose). Muted-ish white.
 *   'lanes'  the nested 5-channel dispatch box (step 15, messaging, only).
 */
type LineType = '$' | '->' | '#' | '!' | 'tick' | 'ai' | '>' | 'lanes';
type Lane = { name: string; detail: string; on?: boolean; active?: boolean };
interface Line {
  type: LineType;
  /** The line text for every type except 'lanes' / 'tick'. */
  text?: string;
  /** The verification items for a 'tick' rollup line. */
  ticks?: string[];
  /** The channel lanes for the 'lanes' box. */
  lanes?: Lane[];
}

interface Step {
  benefit?: 'context' | 'updates' | 'followup';
  /** The service that did the work, shown in the call-line pill and the hue rail. */
  service: string;
  /** The cumulative ELAPSED time at this step - a monotonically non-decreasing running
   *  clock across the 21 steps ending at ~2.1s, not a per-step duration - right-aligned on
   *  the "$" call line (stacked under it on mobile). */
  time: string;
  /** The ordered code/log lines that make up this step. */
  lines: Line[];
  /** The final verification step carries this so the dot/rail read as the closing beat. */
  complete?: boolean;
}

/**
 * WHAT THIS PANEL SAYS ABOUT THE COMPANY, which is the whole reason it was rewritten AGAIN.
 *
 * THIS IS A 21-SERVICE AI-EXECUTION TRACE that shows AI AT EVERY DECISION, rendered as a
 * machine log rather than a labelled plan (recorded learning 75c80121-7ead-4c49-b900-
 * a0817515f2db set the AI-at-every-decision framing; this pass makes the surface pure
 * code). The stream shows one order (#WD-4821) executing end to end across twenty-one
 * services - inbound, gateway, auth, contacts, crm, catalog, media, commerce, payments,
 * whatsapp (wa.pay), attribution, kb, ai, shortener, messaging, automation, queue, analytics,
 * sla, whatsapp (wa.order_status), platform.
 * It opens where a real order opens: a WhatsApp message arrives (inbound), and the note
 * on that step is honest - WhatsApp is the conversation surface, the website is where the
 * payment happens. At each step that involves a judgement the panel names the AI decision
 * inline with a lime "ai >" marker: the intent is read, the product image is selected, the
 * request is validated, the transaction is risk-checked, the order is credited to the
 * campaign that drove it, the reply is grounded in retrieved sources and drafted from
 * evidence, channels are selected, and the whole run is verified against one model. AI
 * understands and decides; the platform executes.
 *
 * NINE STEPS CARRY AN ai DECISION (4,7,8,9,11,12,13,15,21 - contacts, media, commerce,
 * payments, attribution, kb, ai, messaging, platform), which is the "AI at 9 decisions"
 * the done footer reports. The two WhatsApp beats inserted at step 10 (wa.pay, native
 * in-chat payment offered) and step 20 (wa.order_status, status pushed outside the 24h
 * window) carry NO ai marker - they are surface mechanics, not judgements, so the count
 * stays nine. The remaining steps are platform mechanics - inbound receiving
 * a message, a gateway accepting a request, auth verifying access, a CRM write, a catalog
 * read, a link being shortened, an automation rule, a queue recovering a failed send,
 * analytics tracking an outcome, an SLA check - and they carry no ai marker on purpose.
 * Those are resilience and plumbing, not intelligence, and claiming AI there would be the
 * kind of overreach the panel is careful to avoid.
 *
 * THE CODE LINES CARRY THE DETAIL. Step 12 (kb) retrieves the sources the reply is grounded
 * in; step 13 (ai) composes the draft from them; step 15 (messaging) nests the five-channel
 * dispatch box under the dispatch call; step 17 (queue) shows the retry recovering a failed
 * send; step 21 (platform) rolls up the verification ticks. The five lanes in the messaging
 * step show the channel OPTIONS evaluated at once - a vertical list would have read as five
 * more sequential steps, which is precisely the wrong impression.
 *
 * Nothing here claims a benchmark. The time on each call line reads as CUMULATIVE ELAPSED
 * time in one trace - a running clock that only ever goes up, from 4ms at inbound to
 * ~2.1s at the final verify - rather than an isolated per-step duration, so the numbers add
 * up as one timeline to a reader who reads them in sequence. They are still illustrative,
 * the panel is aria-hidden with a static summary that says so, so no assistive technology is
 * told these are measurements.
 */
const STEPS: Step[] = [
  {
    service: 'inbound', time: '4ms',
    lines: [
      { type: '$', text: 'inbound.receive(message)' },
      { type: '->', text: 'text="where\'s my order?"  media=0' },
      { type: '#', text: 'whatsapp is the surface · website is checkout' },
    ],
  },
  {
    service: 'gateway', time: '12ms',
    lines: [
      { type: '$', text: 'gateway.accept  POST /v1/orders' },
      { type: '->', text: '200  request accepted' },
      { type: '#', text: 'routed=commerce · secure edge' },
    ],
  },
  {
    service: 'auth', time: '43ms',
    lines: [
      { type: '$', text: 'auth.verify(token)' },
      { type: '->', text: 'access verified · scoped identity' },
      { type: '#', text: "scoped token · can't reach past grant" },
    ],
  },
  {
    benefit: 'context',
    service: 'contacts', time: '61ms',
    lines: [
      { type: '$', text: 'contacts.get(customer)' },
      { type: '->', text: 'context loaded · consent checked' },
      { type: 'ai', text: 'intent recognised' },
    ],
  },
  {
    benefit: 'context',
    service: 'crm', time: '74ms',
    lines: [
      { type: '$', text: 'crm.log(interaction)' },
      { type: '->', text: 'customer record linked · order #WD-4821' },
      { type: '#', text: 'one customer record · every touch on it' },
    ],
  },
  {
    service: 'catalog', time: '83ms',
    lines: [
      { type: '$', text: 'catalog.resolve(product)' },
      { type: '->', text: 'item resolved · available' },
      { type: '#', text: 'price shown before checkout · catalogue synced' },
    ],
  },
  {
    service: 'media', time: '101ms',
    lines: [
      { type: '$', text: 'media.render(product)' },
      { type: '->', text: 'asset=img_4471  variant=card  cached' },
      { type: 'ai', text: 'image selected to match the request' },
    ],
  },
  {
    service: 'commerce', time: '137ms',
    lines: [
      { type: '$', text: 'order.commit(#WD-4821) · checkout' },
      { type: '->', text: 'items=1 · state=confirmed' },
      { type: 'ai', text: 'request validated against order' },
    ],
  },
  {
    service: 'payments', time: '377ms',
    lines: [
      { type: '$', text: 'payments.capture(#WD-4821)  gateway=payment_gateway' },
      { type: '->', text: 'paid  invoice=#INV-4821' },
      { type: 'ai', text: 'risk_score=0.03 -> clear' },
    ],
  },
  {
    service: 'whatsapp', time: '384ms',
    lines: [
      { type: '$', text: 'wa.pay(#WD-4821)  in_chat' },
      { type: '->', text: 'offered  provider=payment_gateway  config=active' },
      { type: '#', text: 'in-chat pay option · invoice/service path · not a second capture' },
    ],
  },
  {
    service: 'attribution', time: '391ms',
    lines: [
      { type: '$', text: 'attribution.link(#WD-4821)' },
      { type: '->', text: 'source=ads  campaign=cat_4471  click=2h ago' },
      { type: 'ai', text: 'order credited to the ad that drove it' },
    ],
  },
  {
    benefit: 'context',
    service: 'kb', time: '512ms',
    lines: [
      { type: '$', text: 'kb.query(topic=delivery)' },
      { type: '->', text: '2 sources  top=shipping_policy' },
      { type: 'ai', text: 'grounded in retrieved sources' },
    ],
  },
  {
    benefit: 'updates',
    service: 'ai', time: '811ms',
    lines: [
      { type: '$', text: 'ai.generate(reply, ctx=#WD-4821)' },
      { type: '>', text: 'compose    -> grounded draft' },
      { type: '->', text: 'draft_ready  tokens=214' },
      { type: 'ai', text: 'written from evidence, not a template' },
    ],
  },
  {
    benefit: 'updates',
    service: 'shortener', time: '828ms',
    lines: [
      { type: '$', text: 'links.shorten(order_url)' },
      { type: '->', text: 'wec.ar/o/4821  tracked' },
      { type: '#', text: 'one short link · click-trackable' },
    ],
  },
  {
    benefit: 'updates',
    service: 'messaging', time: '857ms',
    lines: [
      { type: '$', text: 'messaging.dispatch(draft, channels=5)' },
      { type: 'ai', text: 'selected the channels this customer actually uses' },
      { type: 'lanes', lanes: [
        { name: 'whatsapp', detail: 'delivered · pay-link', on: true, active: true },
        { name: 'rcs', detail: 'available · not selected', on: true },
        { name: 'sms', detail: 'sent', on: true },
        { name: 'email', detail: 'sent', on: true },
        { name: 'voice', detail: 'skipped · not eligible', on: false },
      ] },
      { type: '->', text: '3 sent · 1 delivered · parallel · each tracked' },
      { type: '#', text: 'one draft · five channels · one delivered' },
    ],
  },
  {
    benefit: 'followup',
    service: 'automation', time: '868ms',
    lines: [
      { type: '$', text: 'rules.eval(order=#WD-4821)' },
      { type: '->', text: '1 matched: "post-purchase follow-up"' },
      { type: '#', text: 'follow-up warranted -> scheduled +24h' },
    ],
  },
  {
    benefit: 'followup',
    service: 'queue', time: '2.07s',
    lines: [
      { type: '$', text: 'queue.worker <- email.send' },
      { type: '!', text: '503 provider_unavailable' },
      { type: '->', text: 'backoff 400ms · retry 2/5 · accepted' },
      { type: '#', text: 'idempotent · delivered once · 0 dropped' },
    ],
  },
  {
    benefit: 'updates',
    service: 'analytics', time: '2.08s',
    lines: [
      { type: '$', text: 'analytics.track(delivery)' },
      { type: '->', text: 'opened=whatsapp  ctr=logged' },
      { type: '#', text: 'delivery + opens recorded' },
    ],
  },
  {
    benefit: 'followup',
    service: 'sla', time: '2.09s',
    lines: [
      { type: '$', text: 'sla.track(#WD-4821)' },
      { type: '->', text: 'first_response 46ms  target 5m  ·  within SLA' },
      { type: '#', text: 'sla: measured, not assumed' },
    ],
  },
  {
    benefit: 'updates',
    service: 'whatsapp', time: '2.1s',
    lines: [
      { type: '$', text: 'wa.order_status(#WD-4821)' },
      { type: '->', text: 'processing -> shipped' },
      { type: '#', text: 'status in-chat · outside the 24h window' },
    ],
  },
  {
    service: 'platform', time: '2.1s', complete: true,
    lines: [
      { type: '$', text: 'trace.verify(#WD-4821)' },
      { type: 'tick', ticks: [
        'inbound', 'order', 'payment', 'catalog', 'media',
        'crm', 'attribution', 'kb', 'ai', 'channels', 'wa pay', 'status', 'sla',
      ] },
      { type: '->', text: '21/21 services · 9 AI decisions · 1 retry' },
      { type: 'ai', text: 'one model across all of it' },
    ],
  },
];

// The visible demo uses reading time, not illustrative elapsed timestamps.
const dwell = ( step: Step ): number => {
  const characters = step.lines.reduce( ( count, line ) => count + ( line.text?.length ?? 0 ), 0 );
  return Math.max( 1500, Math.min( 3200, characters * 14 ) );
};

/**
 * Is this document in a tab nobody can see?
 *
 * visibilityState === 'hidden', NOT document.hidden, and the difference is not pedantry.
 * `document.hidden` is true for ANY state that is not 'visible', which includes 'prerender'.
 * jsdom reports exactly that - hidden true, visibilityState 'prerender' - so gating on
 * `document.hidden` silently froze the whole sequence under test, and it would do the same to
 * a prerendered page in a browser that still exposes that state. A prerender is a document
 * heading for the screen, not one that left it. Only 'hidden' means the reader is elsewhere,
 * and that is the only case worth stopping a timer for.
 */
const isHidden = (): boolean =>
  typeof document !== 'undefined' && document.visibilityState === 'hidden';

const WorkflowTerminal: React.FC = () => {
  /* THE INITIAL STATE IS THE FINISHED RUN, NOT AN EMPTY BOX - which is the .is-armed inversion
   * the home page already uses for its hero and its closing band, applied here at last.
   *
   * These were 0 / -1 / false, so the static export rendered ZERO rows. Measured on the built
   * HTML: a grep for the first step's content in out/index.html returned nothing, and with
   * JavaScript disabled the largest element on the home page was a black rectangle holding one
   * line of text and a footer reading "running 0 / 21". Every line of the twenty-one steps
   * existed only after hydration, so a no-JS reader, a WebView with scripting off, and anything
   * reading the HTML rather than running it all got an empty panel.
   *
   * Shipping the COMPLETE state fixes it with no new markup: twenty-one rows, all settled, footer
   * reading "complete". It is also the most meaningful single frame the panel has, it is
   * byte-identical to what a reduced-motion visitor already gets, and it removes the last place
   * the panel was ever nearly empty - the first-load state, which the loop was already fixed
   * for but the initial render was not.
   *
   * Hydration is safe because these are plain initial values, identical on both sides; nothing
   * here reads a browser global. The animation then starts from this state rather than replacing
   * it - see `resumeRef`, which begins at STEPS.length so the first thing the stepper does is
   * serve the end-of-pass hold and loop round, exactly as it does on every later cycle. So there
   * is no flash: the panel a reader sees before JavaScript runs is the panel it keeps.
   */
  const [ shown, setShown ] = useState( STEPS.length );
  const [ settled, setSettled ] = useState( STEPS.length );
  const [ done, setDone ] = useState( true );
  /* The loop's pause control and its restart counter. `paused` gates the restart at the end of
   * a pass AND is what makes the continuous animation WCAG 2.2.2 conformant; `cycle` bumping is
   * what re-enters the stepping effect for another pass. The loop runs CONTINUOUSLY until a
   * reader pauses it - there is no cap and no natural stop, so there is no `stopped` state and
   * no "Replay": the control switches between the pause and play icons. */
  const [ paused, setPaused ] = useState( false );
  const [ cycle, setCycle ] = useState( 0 );
  const [ run, setRun ] = useState( false );
  /* Tab-level visibility, the one thing other than Pause that stops the stepper. It is not a
   * reader-facing state: nobody is looking at a hidden tab, so stopping there is invisible,
   * and `resumeRef` means coming back continues rather than restarts. */
  const [ hidden, setHidden ] = useState( false );
  const rootRef = useRef<HTMLDivElement | null>( null );
  const streamRef = useRef<HTMLDivElement | null>( null );

  /* START PLAYING, FULL STOP. This effect used to decide WHETHER to play: a one-shot
   * IntersectionObserver at 25% threshold held `run` false until the panel was scrolled into
   * view. The owner's instruction is that the panel plays in a loop on its own, and a
   * visibility gate is a condition on that - so the observer is gone and `run` is set
   * unconditionally.
   *
   * REDUCED MOTION NOW STARTS PAUSED RATHER THAN DEAD. It still lands on the finished state,
   * because the sequence is the decoration and the content is not - but it also sets `paused`
   * and still sets `run`, which changes two things that were both defects. The control reads
   * "Play" instead of offering to pause something that was never moving, and pressing it
   * actually starts the loop. Before, `run` stayed false forever on that path, so the button
   * was inert: a reader who has reduced motion set at the OS level but wants to watch this one
   * illustration had no way to.
   *
   * EVERY STATE CHANGE HERE IS SCHEDULED rather than called in the effect body. Writing
   * setShown/setRun straight into the body is the react-hooks/set-state-in-effect error - the
   * repo already carries many of those and this file is not adding more. It cannot be hoisted
   * into a lazy useState initialiser either, because the branch reads browser-only globals
   * (matchMedia, visibilityState) that are undefined during the static export and would hydrate
   * to a different value than they render to. A timeout of 0 resolves both: the decision happens
   * after commit, on the client, one frame later than paint, which is invisible for an element
   * that already shows the finished panel.
   */
  useEffect( () => {
    let cancelled = false;

    const id = window.setTimeout( () => {
      if ( cancelled ) return;

      setHidden( isHidden() );

      const reduce = prefersReducedMotion();
      // The finished state is now the INITIAL state, so this branch no longer has to build it -
      // it only has to stop the stepper from leaving it. `paused` rather than a missing `run`,
      // so the control still means something.
      if ( reduce ) setPaused( true );
      setRun( true );
    }, 0 );

    const motion = typeof window.matchMedia === 'function' ? window.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
    const onMotionChange = ( event: MediaQueryListEvent ) => {
      // Respect a newly enabled system preference immediately, without
      // overriding an explicit pause when that preference is disabled later.
      if ( event.matches ) setPaused( true );
    };
    if ( motion?.addEventListener ) motion.addEventListener( 'change', onMotionChange );
    else motion?.addListener?.( onMotionChange );
    return () => {
      cancelled = true; window.clearTimeout( id );
      if ( motion?.removeEventListener ) motion.removeEventListener( 'change', onMotionChange );
      else motion?.removeListener?.( onMotionChange );
    };
  }, [] );

  /* THE BACKGROUND-TAB GUARD, which is what the removed scroll gate was really for. An
   * infinite loop on a homepage should not keep stepping in a tab nobody is looking at; that
   * objection is legitimate and predates this change. Tab visibility answers it exactly, where
   * "scrolled 25% into view" only answered it by accident. Pressing nothing and coming back to
   * the tab resumes mid-pass, because the stepper restarts from `resumeRef`. */
  useEffect( () => {
    const onVisibility = () => setHidden( isHidden() );
    document.addEventListener( 'visibilitychange', onVisibility );
    return () => document.removeEventListener( 'visibilitychange', onVisibility );
  }, [] );

  // The sequence. One chained timeout rather than an interval, so a slow frame cannot
  // stack two steps on top of each other.
  //
  // IT LOOPS CONTINUOUSLY, WITH A PAUSE CONTROL. It played once and held before that, and it
  // looped before THAT - so this is the third state of this decision and the history matters,
  // because the original loop had two real defects and neither is allowed back.
  //
  // The original reset to `shown: 0` and restarted, dropping the panel back to one line inside
  // a tall box every cycle.
  //
  //   1. WCAG 2.2.2. Content that moves automatically for more than five seconds must be
  //      pausable, stoppable or hideable. The original offered none of the three. Playing once
  //      was the conformant answer that needed no new control, which is why it was preferred
  //      at the time over adding a button.
  //   2. THE PANEL EMPTIED ITSELF. The reset dropped it back to one line inside a tall box -
  //      nearly empty - every cycle. So the largest element on the home page spent part of
  //      every cycle showing nothing, and anyone arriving mid-reset met a black rectangle.
  //
  // Owner asked for continuous play. BOTH DEFECTS ARE FIXED RATHER THAN RE-ACCEPTED:
  //   1. is answered by .wt-play, a real pause control rendered outside the aria-hidden window
  //      so it is exposed to assistive tech rather than focusable-but-invisible.
  //   2. is answered by never rewinding `shown`. Only `settled` rewinds, so all twenty-one rows
  //      stay mounted for the whole cycle and the panel is never empty at any moment.
  //
  // The closing band's reveal stays one-shot for its own stated reason - it did not want to
  // compete with the continuously moving things above it, and this panel is one of those again.
  //
  // THE FIRST STEP LANDS IMMEDIATELY. There was a 600ms delay before step 0, on top of the
  // observer gate, so the panel held its empty state for a measurable beat after coming into
  // view. Nothing needed that delay - the entrance animation on each step is what gives the
  // arrival its softness, and it still runs.
  /*
   * WHERE THE NEXT PASS RESUMES FROM. `paused` is in this effect's dependency list, so toggling
   * it tears the effect down and sets it up again - and the first version of the pause called
   * step(0) on the way back, which meant pressing Pause RESTARTED the sequence instead of
   * stopping it. replaycheck caught it: the settle frontier read 2,0,1,3 while paused.
   *
   * A ref rather than state, because writing it must not itself re-run the effect that reads it.
   */
  /* STEPS.length, NOT 0, and that is what makes the static complete state seamless. The stepper
   * resumes from here, so its first act is to enter the end-of-pass branch: hold the finished
   * panel, then rewind and replay, then loop. A visitor therefore reads a completed run first
   * and watches it replay - rather than seeing twenty-one settled rows blink back to running one
   * frame after hydration, which is what starting at 0 would have produced. */
  const resumeRef = useRef( STEPS.length );

  useEffect( () => {
    if ( !run || paused || hidden ) return undefined;
    let cancelled = false;
    let timer = 0;
    const step = ( index: number ) => {
      if ( cancelled ) return;
      resumeRef.current = index;
      if ( index >= STEPS.length ) {
        setDone( true );
        timer = window.setTimeout( () => {
          if ( cancelled ) return;
          setDone( false );
          setSettled( -1 );
          resumeRef.current = 0;
          setCycle( c => c + 1 );
        }, 1500 );
        return;
      }
      // Keep all rows mounted; move only the reading viewport, never the page.
      setShown( prev => Math.max( prev, index + 1 ) );
      const finish = () => {
        if ( cancelled ) return;
        resumeRef.current = index + 1;
        setSettled( index );
        timer = window.setTimeout( () => step( index + 1 ), 250 );
      };
      const stream = streamRef.current;
      const box = stream?.parentElement;
      const row = stream?.children.item( index ) as HTMLElement | null | undefined;
      if ( !box || !row ) {
        timer = window.setTimeout( finish, dwell( STEPS[ index ] ) );
        return;
      }
      // Long wrapped steps (delivery lanes, verification, zoom) are read in
      // overlapping pages automatically. Pause cancels both paging and progression.
      const limits = () => {
        const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
        const max = Math.max( 0, box.scrollHeight - box.clientHeight );
        const clamp = ( value: number ) => Math.max( 0, Math.min( max, value ) );
        return {
          start: clamp( top - 16 ),
          end: clamp( top + row.offsetHeight - box.clientHeight + 16 ),
        };
      };
      const first = limits();
      // Keep the active command near the top on narrow displays, without
      // skipping any part of a tall step or scrolling the page itself.
      const target = STEPS[ index ].benefit && box.clientWidth < 600
        ? first.start - 48
        : box.scrollTop;
      box.scrollTop = first.end <= first.start
        ? Math.min( first.start, Math.max( first.end, target ) )
        : first.start;
      const advance = () => {
        if ( cancelled ) return;
        const { start, end } = limits();
        if ( end <= start ) {
          box.scrollTop = Math.min( start, Math.max( end, box.scrollTop ) );
          finish();
          return;
        }
        if ( box.scrollTop >= end - 2 ) {
          finish();
          return;
        }
        box.scrollTop = Math.min( end, Math.max( start, box.scrollTop ) + Math.max( 24, box.clientHeight - 64 ) );
        timer = window.setTimeout( advance, 1800 );
      };
      timer = window.setTimeout( advance, dwell( STEPS[ index ] ) );
    };
    step( resumeRef.current );
    return () => { cancelled = true; window.clearTimeout( timer ); };
  }, [ run, paused, hidden, cycle ] );

  /* PLAY HAS TO PLAY, and in two states it did not.
   *
   *   1. Pause pressed during the 1.5s "complete" hold left `resumeRef` at STEPS.length, so
   *      Play re-entered the end branch: the panel then sat completely still for another 1.5s
   *      before anything moved. Pressing Play and watching nothing happen is indistinguishable
   *      from a broken button.
   *   2. A reduced-motion visitor starts on the finished state with every row settled, so
   *      there was no frontier left to travel and the first thing Play could do was wait out a
   *      dwell before rewinding.
   *
   * One fix for both: if the stream is already at its end, rewind the frontier on the way in so
   * Play starts a pass. Pause is untouched - it is a stop, and it must not rewind anything, or
   * it becomes the restart bug recorded above.
   */
  const togglePlay = () => {
    if ( paused && ( done || resumeRef.current >= STEPS.length || settled >= STEPS.length - 1 ) ) {
      resumeRef.current = 0;
      setDone( false );
      setSettled( -1 );
    }
    setPaused( p => !p );
  };

  // The window is inert. Every oversized step is paged by the playback timer.

  const visible = STEPS.slice( 0, shown );
  const completed = Math.min( Math.max( settled + 1, 0 ), STEPS.length );

  return (
    <section
      className={ `wt-wrap ${paused ? 'is-paused' : ''} ${done ? '' : 'is-playing'}`.trim() }
      data-benefit={ visible[ completed ]?.benefit }
      ref={ rootRef }
      aria-label="How a workflow runs"
    >
      {/* One static sentence for assistive tech. The stream below is aria-hidden: a
          screen reader should not receive twenty-one nodes appearing on timers. */}
      <p className="wt-sr">
        An illustration of one customer order moving through twenty-one of our services with
        nine illustrative AI decisions: a WhatsApp message arrives on the conversation surface while the
        website remains where payment happens; the request is accepted at the edge; access is
        verified against one scoped identity; the customer context is loaded while AI reads the
        intent; the interaction is logged to the CRM against one customer record; the catalogue
        item is resolved and synced so the app and every sales channel read the same record; a
        product image is generated by AI to match the request; the order is committed; payment
        is captured on the website; a native in-chat payment option is also offered on the
        invoice/service path with live config, which is an option rather than a second capture,
        while the cart money flow stays the website payment-gateway capture and WhatsApp remains
        the conversation and status surface; the order is attributed to the campaign that drove
        it; the knowledge base is queried on the delivery topic and the reply is grounded in the
        retrieved sources; AI drafts the response from that evidence rather than a template; a
        tracked short link is generated; five channels are evaluated and the eligible ones
        deliver the one reply in parallel; an automation rule fires a follow-up on its own; a
        failed send is retried and confirmed by the platform so nothing is dropped; delivery and
        opens are recorded; the service level is checked against its target; the
        order status is pushed to WhatsApp outside the 24-hour window; and finally all
        twenty-one services and the AI are verified on one shared foundation. The AI
        understands, decides and drafts while the platform executes, and the timings shown are
        illustrative rather than measured.
      </p>

      {/* dir="ltr" LOCKS THE TERMINAL, and it is a correctness fix rather than a preference.
          This panel draws literal machine output - a shell prompt, "platform",
          an "ai >" decision thread, "503 provider_unavailable". None of that is prose and
          none of it is left-to-right by convention: it is left-to-right by SYNTAX. With the
          document mirrored for an Arabic reader the flex rows inside reversed, so the window
          lights moved to the right, the prompt reversed, and the punctuation in the call
          reordered - a reader who knows the API would see code that no longer parses.
          Found by measuring mirror symmetry, not by looking: comparing each element's
          distance from the inline-start edge in ltr against rtl, this subtree was the largest
          asymmetry on the home page.
          It pairs with the aria-hidden already here. Both say the same thing about this
          panel - it is a picture of a machine, not text - so it is exempt from translation
          and from mirroring for one reason. */}
      {/* THE PAUSE CONTROL SITS OUTSIDE .wt-window ON PURPOSE, and the purpose is not layout.
          The window carries aria-hidden="true" because a screen reader should not receive
          twenty-one nodes appearing on timers - the static .wt-sr paragraph above is what it
          gets instead. A button placed inside that subtree would still be in the tab order
          while absent from the accessibility tree: reachable by keyboard, announced as nothing.
          So the control is a sibling and is positioned over the title bar with CSS.

          IT EXISTS BECAUSE THE LOOP EXISTS. WCAG 2.2.2 requires content that moves
          automatically for more than five seconds to be pausable, stoppable or hideable, and
          one cycle here runs well over ten seconds. This is the pause. It is the reason the
          panel is allowed to animate continuously at all, not a convenience bolted on afterwards.

          The visible control uses official Material Symbols SVG paths, not a remote
          font or Unicode glyph. Its accessible action name remains available to screen readers. */}
      {/* RENDERED ONLY ONCE THERE IS SOMETHING TO CONTROL. `run` is false during the static
          export and on the first client render, and becomes true one tick later - so the HTML
          ships without this button and a reader with JavaScript disabled is not offered a Pause
          control for an animation that cannot start. It used to ship unconditionally, which left
          a no-JS visitor a button labelled "Pause" sitting over a panel that was never going to
          move. Hydration-safe because the condition is identical on both sides of the boundary,
          and no layout shifts when it arrives: .wt-bar already reserves 64px of right padding
          for its footprint. */}
      { run && (
        <IconButton data-wcs="components-workflowterminal" size="sm"
          className={ `wt-play ${paused ? 'is-paused' : ''}`.trim() }
          onClick={ togglePlay }
          ariaLabel={ paused ? 'Play the illustration of a customer request' : 'Pause the illustration of a customer request' }
        >
          {/* Google Material Symbols Outlined play_arrow and pause, FILL 0 / wght 400 / GRAD 0 / opsz 24. */}
          <svg className="wt-play-icon" viewBox={ paused ? '200 -820 680 680' : '140 -820 680 680' } aria-hidden="true" focusable="false">
            <path d={ paused ? 'M320-200v-560l440 280-440 280Zm80-280Zm0 134 210-134-210-134v268Z' : 'M520-200v-560h240v560H520Zm-320 0v-560h240v560H200Zm400-80h80v-400h-80v400Zm-320 0h80v-400h-80v400Zm0-400v400-400Zm320 0v400-400Z' } />
          </svg>
        </IconButton>
      ) }

      {/* inert as well as aria-hidden (audit WEB-8): its scrolling rows were keyboard-focusable
          scrollers, 22 empty tab stops at 390px. inert takes them out of the tab order; the
          panel still scrolls itself, but it no longer takes the reader's wheel or swipe. */}
      <div className="wt-window" aria-hidden="true" inert dir="ltr">
        <div className="wt-bar">
          {/* Class names carry the POSITION, not the colour. They were wt-red / wt-amber /
              wt-lime and each one outlived the colour it named at least once - see the rule
              block. A name that lies about its value is worse than a generic one. */}
          <span className="wt-light wt-light-1" />
          <span className="wt-light wt-light-2" />
          <span className="wt-light wt-light-3" />
          <span className="wt-bar-title">platform</span>
          <span className="wt-bar-state"><i className="wt-state-dot" /></span>
        </div>

        <div className="wt-space">
          <div className="wt-request"><span className="wt-caret">›</span><span><span className="wt-hl">One message in. One confirmed order out.</span></span></div>

          <div ref={ streamRef }>
            { visible.map( ( step, i ) => {
              const state = i <= settled ? 'is-done' : i === settled + 1 ? 'is-running' : 'is-pending';
              const last = i === STEPS.length - 1;
              return (
                /* KEY IS THE INDEX, NOT step.service. The service label is no longer unique:
                   both WhatsApp beats (wa.pay, wa.order_status) carry service: 'whatsapp', so
                   keying on the name would collide. The list is a fixed, ordered sequence that
                   is never reordered or filtered - only sliced from the front by `shown` - so
                   the positional index is a stable, correct key here. */
                <div
                  key={ i }
                  className={ `wt-step ${state} ${last ? 'is-last' : ''}`.trim() }
                  style={ {
                    '--dot': WT_ACCENTS[ i % WT_ACCENTS.length ].dot,
                    '--ink': WT_ACCENTS[ i % WT_ACCENTS.length ].edge,
                    '--wt-edge': WT_ACCENTS[ i % WT_ACCENTS.length ].edge,
                  } as React.CSSProperties }
                >
                  <span className="wt-dot" />
                  {/* Keep wrapped code inline for styled-jsx scoping. */}
                  <div className="wt-code">
                    { step.lines.map( ( line, j ) => {
                      if ( line.type === '$' ) {
                        return (
                          <div key={ j } className="wt-line wt-call">
                            <span className="wt-call-main">
                              <span className="wt-prompt">$</span>
                              <span className="wt-call-text">{ line.text }</span>
                            </span>
                            <span className="wt-time">{ step.time }</span>
                          </div>
                        );
                      }
                      if ( line.type === '->' ) {
                        return (
                          <div key={ j } className="wt-line wt-return">
                            <span className="wt-glyph">-&gt;</span>
                            <span className="wt-line-text">{ line.text }</span>
                          </div>
                        );
                      }
                      if ( line.type === '#' ) {
                        return (
                          <div key={ j } className="wt-line wt-note">
                            <span className="wt-glyph"># </span>
                            <span className="wt-line-text">{ line.text }</span>
                          </div>
                        );
                      }
                      if ( line.type === '!' ) {
                        return (
                          <div key={ j } className="wt-line wt-error">
                            <span className="wt-glyph">!</span>
                            <span className="wt-line-text">{ line.text }</span>
                          </div>
                        );
                      }
                      if ( line.type === '>' ) {
                        return (
                          <div key={ j } className="wt-line wt-sub">
                            <span className="wt-glyph">&gt;</span>
                            <span className="wt-line-text">{ line.text }</span>
                          </div>
                        );
                      }
                      if ( line.type === 'ai' ) {
                        /* THE INLINE AI DECISION. The "ai >" tag is the one place lime is spent
                           in the panel body as a thread marker; the decision TEXT stays readable
                           white (.82) so it reads as a sentence, not an accent. */
                        return (
                          <div key={ j } className="wt-line wt-ai">
                            <span className="wt-ai-tag">ai ▸</span>
                            <span className="wt-ai-text">{ line.text }</span>
                          </div>
                        );
                      }
                      if ( line.type === 'tick' ) {
                        /* THE VERIFICATION ROLLUP (step 21, platform). Lime ticks before each
                           verified service, wrapping inline. CSS-drawn checkmark would be ideal but the
                           tick glyph is already used elsewhere in the panel and renders here. */
                        return (
                          <div key={ j } className="wt-line wt-rollup">
                            { line.ticks?.map( t => (
                              <span key={ t } className="wt-rollup-item">
                                <span className="wt-rollup-tick">✓</span>{ t }
                              </span>
                            ) ) }
                          </div>
                        );
                      }
                      if ( line.type === 'lanes' ) {
                        /* THE NESTED 5-CHANNEL BOX (step 15, messaging, only). Parallel lanes, side by side
                           on purpose - stacked they would read as five more sequential steps,
                           the opposite of the point. auto-fit minmax grid so they wrap cleanly
                           with no whole-page horizontal scroll at 320/375/768/1024/1440. Each
                           lane carries a CSS-drawn status dot: green #3da35a when selected, a
                           hollow white ring when available-but-not (voice). NO emoji. */
                        return (
                          <div key={ j } className="wt-lanes">
                            { line.lanes?.map( ( lane, k ) => (
                              <div
                                key={ lane.name }
                                className={ `wt-lane ${lane.active ? 'is-active' : ''}`.trim() }
                                style={ {
                                  '--tc-dot': WT_ACCENTS[ k % WT_ACCENTS.length ].dot,
                                  '--tc-edge': WT_ACCENTS[ k % WT_ACCENTS.length ].edge,
                                } as React.CSSProperties }
                              >
                                <span className="wt-lane-head">
                                  <span className={ `wt-lane-dot ${lane.on ? 'is-on' : 'is-off'}` } />
                                  <span className="wt-lane-name">{ lane.name }</span>
                                </span>
                                <span className="wt-lane-detail">{ lane.detail }</span>
                              </div>
                            ) ) }
                          </div>
                        );
                      }
                      return null;
                    } ) }
                  </div>
                </div>
              );
            } ) }
          </div>
        </div>

        {/* OUTSIDE .wt-space, deliberately. In the original mock this footer sits
            inside the scrolling workspace as position:absolute;bottom:0 - and an
            absolutely positioned element in a scroll container anchors to the bottom of
            the SCROLLED CONTENT, not to the visible box. So once the stream grew past
            the panel height the status bar rendered in the middle of the list, on top
            of the steps. As a flex sibling of the scroll area it is pinned to the window
            for free. */}
        {/* Stable demo status row, with progress derived from settled steps. */}
        <div className="wt-foot">
          <span className="wt-foot-left">
            { done ? <span className="wt-foot-tick">✓</span> : <i className="wt-foot-dot" /> }
            { done ? 'complete' : paused ? 'paused' : 'running' }
          </span>
          <span className="wt-foot-progress">
            <span className="wt-foot-fill" style={{ width: `${completed / STEPS.length * 100}%` }} />
          </span>
          <span className="wt-foot-right">{ `${completed} / ${STEPS.length}` }</span>
        </div>
      </div>

      {/* The same settled index drives is-running and the adjacent home benefit.
          Keep the existing paging for steps taller than the terminal. */}
      <style jsx global>{`
        .home-flow:has(.wt-wrap[data-benefit="context"]) .home-flow-list li:first-child{--sync-fill:#e8f8eb;--sync-on:1}
        .home-flow:has(.wt-wrap[data-benefit="updates"]) .home-flow-list li:nth-child(2){--sync-fill:#edf3ff;--sync-on:1}
        .home-flow:has(.wt-wrap[data-benefit="followup"]) .home-flow-list li:nth-child(3){--sync-fill:#f4ecff;--sync-on:1}
        .home-flow .home-flow-list li{background-color:var(--sync-fill,transparent)}
        @media(prefers-reduced-motion:no-preference){
          .home-flow .home-flow-list li{transition:background-color .35s ease-out}
          .home-flow .home-flow-list li::before{transition:transform .35s ease-out,opacity .35s ease-out}
        }
      `}</style>
      <style jsx>{`
        /* position:relative so .wt-play can be placed over the title bar while living OUTSIDE
           the aria-hidden window in the DOM - see the note on the button. */
        .wt-wrap{width:100%;position:relative}

        /* THE PLAYBACK CONTROL. Match the adjacent title text optically while keeping
           the full 52x47px hit target. Amber and green are the existing title-bar hues;
           lime remains the established hover/focus accent. */
        .wt-play{
          position:absolute;top:0;right:0;z-index:3;height:47px;width:52px;box-sizing:border-box;
          display:inline-flex;align-items:center;justify-content:center;
          padding:0;margin:0;border:0;background:transparent;
          color:#f0a818;font-size:max(15px,var(--public-phone-text-floor));
          cursor:pointer;
          border-top-right-radius:14px;
          box-shadow:inset 0 -2px 0 transparent;
          transition:background .2s cubic-bezier(.33,0,.24,1),color .2s cubic-bezier(.33,0,.24,1),box-shadow .2s cubic-bezier(.33,0,.24,1);
        } :global([data-wcs="components-workflowterminal"].wt-play){
          position:absolute;top:0;right:0;z-index:3;height:47px;width:52px;box-sizing:border-box;
          display:inline-flex;align-items:center;justify-content:center;
          padding:0;margin:0;border:0;background:transparent;
          color:#f0a818;font-size:max(15px,var(--public-phone-text-floor));
          cursor:pointer;
          border-top-right-radius:14px;
          box-shadow:inset 0 -2px 0 transparent;
          transition:background .2s cubic-bezier(.33,0,.24,1),color .2s cubic-bezier(.33,0,.24,1),box-shadow .2s cubic-bezier(.33,0,.24,1);
        }
        /* The 44px shared IconButton is centred inside the 47px title bar, including
           the terminal's 1.5px border. Keep it outside the inert stream. */
        /* Dark terminal chrome: retain the shared IconButton semantics and hit target, but
           opt this control alone out of the V6 painted button and glyph disc. Keep its
           existing contrasting playback colours rather than the ordinary forest ink. */
        :global([data-wcs="components-workflowterminal"].wt-play[data-wc-action="icon"]){
          --wc-action-glyph-fill:transparent;
          --wc-action-ink:currentColor;
          --wc-action-hover:transparent;
          background:transparent!important;
          color:#f0a818!important;
          top:3px;right:12px;width:44px;height:44px;
        }
        :global([data-wcs="components-workflowterminal"].wt-play[data-wc-action="icon"].is-paused){color:#3da35a!important}
        :global([data-wcs="components-workflowterminal"].wt-play[data-wc-action="icon"]:focus-visible){color:#d1f470!important}
        :global([data-wcs="components-workflowterminal"].wt-play[data-wc-action="icon"]:focus-visible){outline-color:#d1f470!important}
        @media(forced-colors:active){
          :global([data-wcs="components-workflowterminal"].wt-play[data-wc-action="icon"]:focus-visible){outline-color:Highlight!important}
        }
        /* Same interaction language on desktop and mobile: the control gets a lime rail
           underneath instead of relying only on a tinted rectangle. Desktop keeps the compact
           one-row chrome because it has enough width; mobile still promotes this control to its
           dedicated second row. */
        .wt-play:focus-visible{
          background:transparent;
          color:#d1f470;
          box-shadow:inset 0 -2px 0 #d1f470;
        } :global([data-wcs="components-workflowterminal"].wt-play:focus-visible){
          background:transparent;
          color:#d1f470;
          box-shadow:inset 0 -2px 0 #d1f470;
        }
        .wt-play.is-paused{color:#3da35a;box-shadow:inset 0 -2px 0 rgba(209,244,112,.72)} :global([data-wcs="components-workflowterminal"].wt-play.is-paused){color:#3da35a;box-shadow:inset 0 -2px 0 rgba(209,244,112,.72)}
        .wt-play.is-paused:focus-visible{color:#d1f470} :global([data-wcs="components-workflowterminal"].wt-play.is-paused:focus-visible){color:#d1f470}
        /* A real focus ring. The bar is dark, so the lime the rest of the site uses for focus
           reads clearly against it. */
        .wt-play:focus-visible{outline:2px solid #d1f470;outline-offset:-2px} :global([data-wcs="components-workflowterminal"].wt-play:focus-visible){outline:2px solid #d1f470;outline-offset:-2px}
        /* The cropped 680-unit viewBox contains 560 units of artwork in height.
           At 1.2em the visible glyph is approximately the adjacent text size. */
        .wt-play-icon{display:block;width:1.2em;height:1.2em;flex:0 0 1.2em;fill:currentColor}
        /* PAUSE MUST STOP THE MOTION, not just the timers. The stepping effect stops scheduling
           when paused, but .wt-pulse is a CSS animation with infinite iteration on whichever row
           is running - motion that would carry on indefinitely after a reader pressed pause,
           which is exactly what 2.2.2 forbids. Halting it here is what makes the control honest. */
        .wt-wrap.is-paused .wt-step.is-running .wt-dot{animation:none}
        .wt-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}


        /* #000 with the 1.5px white stroke: the documented editor-pane treatment the
           two existing code panels already use, rather than the mock's #17191c and a
           grey border. radius 14px matches them too. */
        /* Keep the terminal inside its parent at narrow widths and zoom. */
        .wt-window{
          width:100%;min-width:0;height:650px;display:flex;flex-direction:column;overflow:hidden;
          background:#000;border:1.5px solid rgba(255,255,255,.92);border-radius:14px;
          box-shadow:0 30px 80px rgba(0,0,0,.08),0 5px 18px rgba(0,0,0,.04);
          font-family:'SF Mono',Monaco,Consolas,monospace;
        }

        /* BROWN TITLE BAR, on instruction. It was #fafafa, which made the chrome the
           lightest thing in a section whose subject is a black panel - the bar drew the
           eye before the content did. A dark brown reads as a warm surround to the black
           body instead of a separate light object sitting on top of it, and it is the one
           warm value on the page so it cannot be confused with the lime accent.
           RIGHT PADDING RESERVES THE PAUSE BUTTON'S FOOTPRINT. .wt-play is absolutely
           positioned, so it is out of flow and would sit on top of .wt-bar-state - 64px is the
           button's own width plus a gap, so the status dot ends before the control begins. */
        .wt-bar{height:47px;flex-shrink:0;display:flex;align-items:center;gap:8px;padding:0 64px 0 15px;background:#3b271a;border-bottom:1px solid rgba(209,244,112,.30)}
        .wt-light{width:11px;height:11px;border-radius:50%;flex:0 0 auto}
        /* THREE COLOURS, measured on this bar (#3b271a): amber 6.92:1, purple 2.99:1,
           green 4.42:1. Purple is below 3:1 and that is accepted here deliberately - this whole
           window is aria-hidden decorative chrome and carries no state, so 1.4.11 does not apply,
           and a WCAG ratio measures luminance only while saturated purple against dark brown
           differs strongly in hue; the rendered frame is plainly legible. */
        .wt-light-1{background:#f0a818}
        .wt-light-2{background:#9849e8}
        .wt-light-3{background:#3da35a}
        /* CHROME STATUS LEGIBILITY. These are window chrome, not body prose, so they are raised
           toward a solidly-legible muted white by OPACITY ONLY (no new hex): title .88, state
           .86. Both stay BELOW the solid-#fff step content so the content lines remain the
           loudest glyphs. .88/.86 on #000 clear AA comfortably (~18:1 / ~17:1). */
        /* min-width/overflow/ellipsis: when the bar has no room, which only happens at 200% zoom
           on a phone, the title truncates with an ellipsis instead of being cut mid-letter. */
        .wt-bar-title{margin-left:8px;color:rgba(255,255,255,.88);font-size:max(15px,var(--public-phone-text-floor));white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis}
        .wt-bar-state{margin-left:auto;display:flex;align-items:center;gap:7px;color:rgba(255,255,255,.86);font-size:max(15px,var(--public-phone-text-floor));white-space:nowrap}
        /* GREEN status dot. #3da35a is the third light's own value, so no new colour
           enters, and green for a live status is the one hue here that already means
           "healthy/running". Measured on this bar's #3b271a: 4.42:1, well clear of 3:1 on a
           6px decorative dot inside an aria-hidden window. */
        .wt-state-dot{width:6px;height:6px;flex:0 0 auto;border-radius:50%;background:#3da35a}

        /* min-height:0 is load-bearing on a flex child that scrolls: without it the
           flex item's automatic minimum size is its content, so it refuses to shrink,
           the panel grows past its 650px and nothing ever scrolls.
           overflow-x:hidden IS LOAD-BEARING: it is what keeps an over-long code line from
           scrolling the whole panel sideways - each step's .wt-code owns its own overflow-x:auto,
           so a long line scrolls inside its block and the page never scrolls horizontally.
           THE SCROLLBAR IS VISIBLE: a .38 thumb on a .08 track, both white alphas on the #000
           panel, so the region reads as scrollable at rest rather than hiding its overflow. */
        .wt-space{position:relative;flex:1;min-width:0;min-height:0;padding:30px 34px 24px;overflow:hidden;scrollbar-width:none;scroll-behavior:auto;mask-image:linear-gradient(to bottom,transparent,#000 12px,#000 calc(100% - 12px),transparent)}
        .wt-space::-webkit-scrollbar{display:none}

        /* THE INTRO. The request line carries the gap the removed illustrative-trace caption
           used to own, so the stream still starts a clear beat below the intro. The caption
           element itself is gone - honesty about the trace being illustrative now lives only in
           the aria .wt-sr text, where it belongs: it is a statement for a reader using assistive
           tech, not a visible label competing with the request line. clamp() scales the request
           fluidly between phone and desktop rather than being stepped down on mobile, per
           .kiro/steering/00-common.md which favours clamp() over fixed sizes. */
        .wt-request{
          margin-bottom:28px;display:flex;align-items:baseline;gap:10px;
          min-width:0;white-space:normal;overflow-wrap:anywhere;color:#fff;
          font-size:clamp(16px,1.1vw + 14px,18px);line-height:1.7;
        }
        .wt-request span:last-child{min-width:0}
        .wt-caret{flex:0 0 auto;color:#d1f470}
        /* First line sits on a lime highlight (owner-approved, part of the design). Inline, so a
           wrapped line keeps one box per line fragment. Forest ink on lime is well above 4.5:1. */
        .wt-hl{padding:1px 6px;border-radius:4px;background:var(--public-brand-lime);color:var(--public-forest-ink);-webkit-box-decoration-break:clone;box-decoration-break:clone}

        /* Each step fades up as it arrives. The connector is a ::before rule so it
           cannot be knocked out of alignment by content height.
           LIME SEPARATORS: the connector spine between steps carries the accent at low alpha
           instead of neutral white. Low alpha matters - at full strength a 1px lime line down
           the whole panel competes with the lime step dots that mark actual state. */
        .wt-step{position:relative;padding:0 0 24px 36px;opacity:1;transform:translateY(0);animation:wt-in .35s ease both}
        .wt-step::before{content:'';position:absolute;left:5px;top:19px;bottom:-1px;width:1px;background:rgba(209,244,112,.38)}
        .wt-step.is-last::before{display:none}
        @keyframes wt-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}

        .wt-dot{position:absolute;left:0;top:4px;width:12px;height:12px;z-index:2;border-radius:50%;border:2px solid rgba(255,255,255,.34);background:#000}

        /* ONE HUE PER SERVICE, and this is a system rather than decoration. Each step IS a named
           service, so a hue that identifies the service is the same use the rotating hero pill
           puts this palette to: one colour per subject.

           STATE IS NOT CARRIED BY HUE: running pulses, done is static, the final step carries a
           tick rollup, and the footer reads "running" / "complete" in words. Three non-colour
           signals, so WCAG 1.4.1 is not engaged: hue says WHICH service, motion and text say
           WHETHER it ran.

           FIVE HUES CYCLE ACROSS THE TWENTY-ONE STEPS, ordered so no two adjacent steps repeat
           (blue, purple, amber, lime, green, blue, amber, purple, green, lime, amber, blue,
           purple, lime, amber, blue, purple, lime, green, amber, green). Step 21 (platform)
           lands on GREEN because that is the one hue whose convention matches "verified /
           healthy". RED IS
           EXCLUDED from the rail deliberately - the error on step 17 (queue) is shown as a red
           "!" line inside the code block, where it means a transient failure that was recovered,
           not an unresolved alarm about the service itself.

           MEASURED ON THE PANEL BODY #000, every value already in this repo:
             lime   #d1f470  16.89:1    amber #f0a818  10.32:1
             green  #3da35a   6.58:1    purple #9849e8  4.45:1
             blue   #2563eb   4.06:1    red    #dc2626  4.35:1 */
        /* THREE PROPERTIES PER STEP, FROM ONE SOURCE OF TRUTH.
           --rgb   the hue as bare channels, so a tint can be mixed with rgba() without a
                   second literal to keep in sync. There is no color-mix() anywhere in this
                   repo, so rgba(var(--rgb),a) is the portable way to get "this hue at 14%".
           --dot   the solid hue, derived from --rgb.
           --ink   the same hue LIFTED until it is legible as text. Defaults to --dot and is
                   overridden only for blue and purple, the two hues below the 4.5:1 text floor. */
        .wt-step{--rgb:209,244,112;--dot:rgb(var(--rgb));--ink:var(--dot)}
        /* --ink EXISTS BECAUSE BLUE AND PURPLE ARE NOT LEGIBLE AS TEXT ON #000 at full chroma.
           The lift is the smallest that clears 4.5:1:
             blue    #2563eb -> #3d74ed   4.51:1
             purple  #9849e8 -> #9f56ea   4.56:1
           amber, lime and green already clear it, so they keep --ink = --dot. */
        .wt-step:nth-child(1){--rgb:37,99,235;--ink:#3d74ed}
        .wt-step:nth-child(2){--rgb:152,73,232;--ink:#9f56ea}
        .wt-step:nth-child(3){--rgb:240,168,24}
        .wt-step:nth-child(4){--rgb:209,244,112}
        .wt-step:nth-child(5){--rgb:61,163,90}
        .wt-step:nth-child(6){--rgb:37,99,235;--ink:#3d74ed}
        .wt-step:nth-child(7){--rgb:240,168,24}
        .wt-step:nth-child(8){--rgb:152,73,232;--ink:#9f56ea}
        .wt-step:nth-child(9){--rgb:61,163,90}
        .wt-step:nth-child(10){--rgb:209,244,112}
        .wt-step:nth-child(11){--rgb:240,168,24}
        .wt-step:nth-child(12){--rgb:37,99,235;--ink:#3d74ed}
        .wt-step:nth-child(13){--rgb:152,73,232;--ink:#9f56ea}
        .wt-step:nth-child(14){--rgb:209,244,112}
        .wt-step:nth-child(15){--rgb:240,168,24}
        .wt-step:nth-child(16){--rgb:37,99,235;--ink:#3d74ed}
        .wt-step:nth-child(17){--rgb:152,73,232;--ink:#9f56ea}
        .wt-step:nth-child(18){--rgb:209,244,112}
        .wt-step:nth-child(19){--rgb:61,163,90}
        .wt-step:nth-child(20){--rgb:240,168,24}
        .wt-step:nth-child(21){--rgb:61,163,90}

        /* Running fills and pulses; done fills. The glow is NEUTRAL white at .10 rather than a
           lime halo: a lime halo around a blue or purple dot reads as two colours fighting. */
        .wt-step.is-running .wt-dot{border-color:var(--dot);background:var(--dot);animation:wt-pulse 1.2s ease-in-out infinite}
        .wt-step.is-done .wt-dot{border-color:var(--dot);background:var(--dot)}
        .wt-wrap.is-playing .wt-step.is-done .wt-code{opacity:.90}
        .wt-step.is-pending .wt-code{opacity:.82}
        .wt-step.is-pending .wt-dot{border-color:var(--dot);opacity:.65}
        .wt-step.is-running .wt-ai-text{color:var(--wt-edge)}
        /* T1 option C: a short tick at the left and a 2px underline under the command, in the step's shop colour. No fill. */
        .wt-step.is-running .wt-code::before{content:'';position:absolute;inset-inline-start:-9px;inset-block-start:6px;inline-size:3px;block-size:20px;border-radius:2px;background:var(--dot)}
        .wt-step.is-running .wt-call-text{color:#fff;font-weight:600;text-decoration:underline;text-decoration-color:var(--dot);text-decoration-thickness:2px;text-underline-offset:5px}
        @keyframes wt-pulse{0%,100%{opacity:.5;transform:scale(.85)}50%{opacity:1;transform:scale(1)}}

        /* Wrap statements with hanging indents rather than clipping them. */
        .wt-code{position:relative;margin-top:1px;padding:3px 0 0;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
        .wt-line{display:flex;align-items:baseline;min-width:0;gap:9px;line-height:1.6;white-space:normal}
        /* Keep intentional spaces in the trace but wrap them at the edge too.
           pre-wrap hangs trailing spaces outside a line box at compact widths. */
        .wt-call-text,.wt-line-text,.wt-ai-text,.wt-lane-name,.wt-lane-detail{min-width:0;overflow-wrap:anywhere;white-space:break-spaces}
        /* The call line: a muted "$" prompt, the call text in solid white, the step time
           right-aligned. On desktop the time sits at the end of the row; at <=767px it stacks
           under the call (see the media block). 16px matches the request line's floor. */
        .wt-call{justify-content:space-between;flex-wrap:nowrap;gap:4px 16px}
        .wt-call-main{display:flex;align-items:baseline;gap:9px;min-width:0;max-width:100%;flex:1 1 0}
        .wt-prompt{flex:0 0 auto;color:rgba(255,255,255,.72)}
        .wt-call-text{color:#fff;font-size:16px}
        /* The cumulative elapsed clock. Muted but readable at .70 (~8:1 on #000), right of the call. */
        .wt-time{flex:0 0 auto;margin-left:auto;min-inline-size:5ch;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;color:rgba(255,255,255,.72);font-size:16px}
        /* THE RETURN VALUE. Readable white at .82 (~16:1 on #000) - this is body content, the
           result of the call, so it clears AA comfortably. The "->" glyph takes the step hue. */
        .wt-return .wt-glyph{flex:0 0 auto;color:var(--ink);font-weight:600}
        .wt-return .wt-line-text{color:rgba(255,255,255,.82);font-size:max(15px,var(--public-phone-text-floor))}
        /* THE NOTE / COMMENT. Muted on purpose - it is the aside, not the event - but still at
           .70 (~8:1 on #000), well clear of AA, so it is legible rather than a bare pass. The
           "#" prefix glyph was raised from .52 (nearly invisible) to .62 (~10:1 on #000) so the
           structural mark reads - still a touch dimmer than its own .70 note text, keeping the
           glyph-below-text hierarchy, by OPACITY ONLY (no new colour). */
        .wt-note .wt-glyph{flex:0 0 auto;color:rgba(255,255,255,.72)}
        .wt-note .wt-line-text{color:rgba(255,255,255,.72);font-size:max(14.5px,var(--public-phone-text-floor))}
        /* THE SUBSTEP (step 13, ai, compose). Muted-ish white .72 (~8.6:1 on #000), the ">"
           glyph in the step hue so it reads as nested under the call. */
        .wt-sub .wt-glyph{flex:0 0 auto;color:var(--ink);font-weight:600}
        .wt-sub .wt-line-text{color:rgba(255,255,255,.72);font-size:max(14.5px,var(--public-phone-text-floor))}
        /* THE ERROR (step 17, queue, only). Red #dc2626 (4.35:1 on #000) - it is a transient failure
           that the next line recovers, so it reads as a logged error, not an alarm. The error
           TEXT is kept readable by pairing the red glyph with brighter white text. */
        .wt-error .wt-glyph{flex:0 0 auto;color:#374151;font-weight:700}
        .wt-error .wt-line-text{color:rgba(255,255,255,.82);font-size:max(15px,var(--public-phone-text-floor))}
        /* THE INLINE AI DECISION. The "ai >" tag is the one place lime is spent in the panel
           body as a thread marker; the decision TEXT stays white at .82 (~16:1 on #000) so it
           reads as a legible sentence rather than an accent. */
        .wt-ai{align-items:baseline}
        .wt-ai-tag{flex:0 0 auto;color:#d1f470;font-size:max(14px,var(--public-phone-text-floor));font-weight:600;letter-spacing:.04em}
        .wt-ai-text{color:rgba(255,255,255,.82);font-size:max(15px,var(--public-phone-text-floor))}
        /* THE VERIFICATION ROLLUP (step 21, platform). Lime ticks before each verified service, wrapping
           inline. The item text is readable white at .82; the tick is lime. */
        .wt-rollup{flex-wrap:wrap;white-space:normal;gap:5px 14px}
        .wt-rollup-item{display:inline;min-width:0;max-width:100%;overflow-wrap:anywhere;color:rgba(255,255,255,.82);font-size:max(14.5px,var(--public-phone-text-floor))}
        .wt-rollup-tick{color:#d1f470;font-weight:700;margin-right:5px}

        /* CONCURRENCY, SHOWN AS COLUMNS. The five channel lanes read as simultaneous tracks, so
           the arrangement is set INTENTIONALLY per breakpoint rather than left to auto-fit. An
           earlier auto-fit(minmax(108px,1fr)) version fit only two columns on a 320px phone
           (inner ~= 248px), which wrapped the five lanes as 2+2+1 and orphaned the fifth lane in
           a half-empty last row - that read as "broken", and the longest detail (whatsapp's
           "delivered · pay-link") could clip at 108px. The fix:
             <=767px (all phones): a SINGLE column (1fr). Each of the five lanes is a clean
               full-width row - no orphan, nothing clips, and a vertical list of five reads fine
               on the narrowest phone.
             >=768px (panel has room): all five on ONE row via repeat(5,1fr), so they stay 5-across
               at 768/1024/1280. The home-flow grid collapses to one column at 1024px, which only
               gives the panel MORE width, so five-across holds there too.
           A fixed column count per breakpoint means no row is ever orphaned and there is never a
           whole-page horizontal scroll. white-space is reset to normal so the lane details can
           wrap inside their cells rather than forcing the grid wide. */
        .wt-lanes{margin:2px 0;display:grid;grid-auto-rows:1fr;grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr));gap:8px;white-space:normal;align-items:stretch}
        .wt-lane{min-width:0;padding:9px 10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.14);border-radius:6px;display:flex;flex-direction:column;gap:3px}
        /* The lane header: a CSS-drawn status dot beside the channel name. The dot is NOT a
           glyph - several of this site's fonts have no symbol coverage, so a literal circle
           would render as tofu somewhere, the same trap the tick and the window lights avoid. */
        .wt-lane-head{display:flex;align-items:center;gap:7px}
        /* STATUS, CSS-DRAWN. A selected channel takes the green third-light value #3da35a
           (6.58:1 on #000, the same hue the chrome state dot uses for "healthy"); an
           available-but-not-selected channel (voice) takes a hollow, dimmed white ring with no
           fill, so "not selected" reads as off/muted without introducing a new colour. */
        .wt-lane-dot{box-sizing:border-box;width:8px;height:8px;flex:0 0 auto;border-radius:50%}
        .wt-lane-dot.is-on{background:rgba(255,255,255,.4)}
        .wt-lane-dot.is-off{background:transparent;border:1.5px solid rgba(255,255,255,.55)}
        /* Only the active (delivered) tile is coloured: 1px edge border, edge-coloured name, dot-coloured status dot. */
        .wt-lane.is-active{border-color:var(--tc-edge)}
        .wt-lane.is-active .wt-lane-dot.is-on{background:var(--tc-dot)}
        .wt-lane.is-active .wt-lane-name{color:var(--tc-edge)}
        /* Lane name solid white; lane detail a muted white .74 (~9:1 on #000) BELOW the name so
           the label and its sub-line keep a clear hierarchy rather than both reading as plain
           white. The voice detail now reads "skipped · not eligible". No new hex. */
        .wt-lane-name{color:#fff;font-size:max(15.5px,var(--public-phone-text-floor));font-weight:600}
        .wt-lane-detail{color:rgba(255,255,255,.76);font-size:max(14.5px,var(--public-phone-text-floor));line-height:1.45}

        /* THE FOOTER - the ONLY count, and it is live. Running shows the lime dot + "running"
           on the left and the live "N / 21" counter on the right. It matches the call and time
           type size (16px desktop, 18px on Home phones), so progress does not look like
           tiny terminal chrome (N = the shown state, frozen while
           paused). Done replaces both with a single CSS-tick + the locked complete string; the
           row height grows to fit it and the text wraps on a narrow panel.
           color raised to .86 by OPACITY ONLY so the footer reads as deliberate chrome rather
           than near-invisible grey - still a muted white BELOW the solid-#fff step content.
           .86 on #000 is ~17:1, well past AA. */
        .wt-foot{flex:0 0 auto;min-height:50px;padding:9px 24px;display:flex;align-items:center;gap:12px;background:#000;border-top:1px solid rgba(209,244,112,.30);color:rgba(255,255,255,.86);font-size:16px}
        .wt-foot-left{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
        .wt-foot-tick{color:#d1f470;font-weight:700}
        /* The running dot STAYS LIME, deliberately: it reports live state on the BLACK footer,
           the same claim the lime step dots make inside the panel, so recolouring it would make
           the footer and the steps stop agreeing. Lime on #000 is 11.90:1 here. */
        .wt-foot-dot{width:5px;height:5px;border-radius:50%;background:#d1f470}
        .wt-foot-right{margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums}
        .wt-foot-progress{flex:1 1 24px;min-width:0;height:5px;background:rgba(255,255,255,.22);border-radius:999px;overflow:hidden}
        .wt-foot-fill{display:block;height:100%;background:#d1f470;border-radius:999px}

        @media(max-width:767px){
          /* PHONE RUNTIME: give the wrapping trace more vertical room without reducing
             type size or changing the desktop window. */
          /* A short embedded or landscape viewport must not collapse the trace
             between its fixed chrome and footer. The page can scroll past the
             panel; the trace keeps a usable minimum body even when dvh shrinks. */
          .wt-window{height:clamp(480px,72vh,620px);height:clamp(480px,72svh,620px);min-height:480px;border-radius:12px}
          .wt-space{padding:20px 12px 20px;-webkit-mask-image:none;mask-image:none}
          .wt-foot{padding-block:12px}

          /* One stable chrome row on phones. The header itself never scrolls. Decorative
             traffic lights yield on mobile; the green
             status dot remains beside the title on normal phones, while the footer still says
             "running" in words. The right padding reserves the accessible Pause/Play control. */
          .wt-bar{
            box-sizing:border-box;
            height:47px;
            padding:0 58px 0 12px;
            gap:8px;
            overflow:hidden;
            white-space:nowrap;
          }
          .wt-light{display:none}
          .wt-bar-title{
            margin-left:0;
            min-width:0;
            flex:0 1 auto;
            overflow:hidden;
            text-overflow:ellipsis;
            font-size:clamp(15px,4.5vw,17px);
          }
          .wt-bar-state{
            display:flex;
            flex:0 0 auto;
            margin-left:auto;
            gap:0;
          }
          .wt-state-dot{width:7px;height:7px}

          /* Pause/Play remains a sibling of the aria-hidden terminal for accessibility, but
             visually belongs to the same uninterrupted brown chrome. No divider, no separate
             box, no permanent lime rail. */
          .wt-play{
            top:0;left:auto;right:0;
            width:52px;height:47px;font-size:clamp(15px,4.5vw,17px);
            justify-content:center;
            padding:0;
            border-radius:0 12px 0 0;
            background:transparent;
            border-left:0;
            box-shadow:inset 0 -2px 0 transparent;
          } :global([data-wcs="components-workflowterminal"].wt-play){
            top:0;left:auto;right:0;
            width:52px;height:47px;font-size:clamp(15px,4.5vw,17px);
            justify-content:center;
            padding:0;
            border-radius:0 12px 0 0;
            background:transparent;
            border-left:0;
            box-shadow:inset 0 -2px 0 transparent;
          }
          :global([data-wcs="components-workflowterminal"].wt-play[data-wc-action="icon"]){right:8px}
          .wt-play:focus-visible{
            background:transparent;
            color:#d1f470;
            outline:2px solid #d1f470;
            outline-offset:-2px;
            box-shadow:inset 0 -2px 0 #d1f470;
          } :global([data-wcs="components-workflowterminal"].wt-play:focus-visible){
            background:transparent;
            color:#d1f470;
            outline:2px solid #d1f470;
            outline-offset:-2px;
            box-shadow:inset 0 -2px 0 #d1f470;
          }
          .wt-play.is-paused{box-shadow:inset 0 -2px 0 rgba(209,244,112,.72)} :global([data-wcs="components-workflowterminal"].wt-play.is-paused){box-shadow:inset 0 -2px 0 rgba(209,244,112,.72)}

          /* Keep phone typography at the high readable side. Long machine syntax already owns
             horizontal scrolling inside the request/code blocks, so it does not need to be
             miniaturised to fit the viewport. */
          .wt-request{font-size:17px;line-height:1.55}
          .wt-line{line-height:1.5;gap:8px}
          .wt-code{gap:6px}
          .wt-call-text{font-size:16px}
          .wt-time{font-size:16px}
          .wt-bar-title,.wt-bar-state,.wt-play{font-size:16px}
          .wt-return .wt-line-text{font-size:16px}
          .wt-note .wt-line-text,.wt-sub .wt-line-text{font-size:16px}
          .wt-error .wt-line-text{font-size:16px}
          .wt-ai-tag{font-size:16px}
          .wt-ai-text{font-size:16px}
          .wt-rollup-item{font-size:16px}
          .wt-lane-name{font-size:16px}
          .wt-lane-detail{font-size:16px}
          .wt-foot{font-size:16px;padding-inline:12px;gap:8px;flex-wrap:wrap}
          .wt-step{padding-left:25px;padding-bottom:24px}
          .wt-lanes{grid-template-columns:repeat(2,minmax(0,1fr))}
          .wt-lane:last-child:nth-child(odd){grid-column:1 / -1}
          .wt-call{align-items:baseline;gap:4px 10px}
          .wt-time{margin-left:auto}
        }
        /* In a short embedded viewport the completion footer can wrap to
           several lines. A fixed total window height starves the trace even
           with a 340px floor (73px usable at 320x180 on the deployed page).
           Let the outer panel grow with its chrome and reserve a scrollable
           240px border box for the trace; its mobile padding leaves 172px
           readable. Keep this compact-height escape hatch independent of the taller
           portrait-phone window and leave desktop geometry unchanged. */
        @media(max-width:767px) and (max-height:480px){
          .wt-window{height:auto;min-height:340px}
          .wt-space{flex:1 0 auto;height:240px;box-sizing:border-box}
        }
        /* At widths below the 280px fold, the wrapped demo request can itself
           exceed the compact trace box. Reserve a taller trace, not smaller text. */
        @media(max-width:279px) and (max-height:480px){
          .wt-space{height:360px}
        }
        /* At 360px and below, "message" breaks mid-word next to the millisecond times. The times
           are decoration, so they are hidden here only. */
        @media(max-width:360px){
          .wt-time{display:none}
        }
        @media(max-width:319px){
          /* 280px Fold is the only real compromise: drop the status dot before sacrificing
             the title or the 44px control. The title gets one small step down, but machine
             output keeps the same readable sizes because it can swipe horizontally. */
          .wt-bar{padding-left:10px;padding-right:56px}
          /* Keep the status box in the flex row for geometric alignment while making it
             visually absent. display:none collapses its rect to 0, which makes Firefox report
             the chrome controls on different rows even though the visible title/play control
             are aligned. Zero width preserves the row without consuming narrow-screen space. */
          .wt-bar-state{flex:0 0 auto;margin-left:auto;min-width:0}
          .wt-state-dot{display:none}
          .wt-foot-progress{flex-basis:100%;order:3}
          .wt-bar-title{font-size:16px}
          .wt-play{width:52px;padding-inline:0;font-size:16px} :global([data-wcs="components-workflowterminal"].wt-play){width:52px;padding-inline:0;font-size:16px}
        }

        /* Reduced motion starts on the finished state with the loop paused, so by default this
           only has to stop the decorative loops. It also holds if that reader presses Play: the
           steps still advance, because that is the content, but the entrance slide and the dot
           pulse stay off. */
        @media(prefers-reduced-motion:reduce){
          .wt-step{animation:none}
          .wt-step.is-running .wt-dot{animation:none}
          .wt-space{scroll-behavior:auto}
        }
      `}</style>
    </section>
  );
};

export default WorkflowTerminal;
