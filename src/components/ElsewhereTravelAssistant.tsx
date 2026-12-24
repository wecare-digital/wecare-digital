import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import VoiceSearchMic from './VoiceSearchMic';
import FlightSearch from './FlightSearch';
import { PLAN_TRIP_ANCHOR } from './flight/PlanTripCard';
import PublicControlShelf from './public/PublicControlShelf';
import { ACTIVITY_MODES, DEFAULT_ACTIVITY_MODE, PUBLIC_CONTROL_SELECTION_EVENT, readActivityMode } from '../lib/publicControlRoutes';
import IconButton from './ui/IconButton';
import ReferenceId from './flight/ReferenceId';
import { API_BASE } from '../config/constants';
import { customerSearchAccess } from '../lib/customerSearchAccess';
import { searchReference } from '../lib/searchReference';
import { useRouter } from 'next/router';
import Button from './ui/Button';
import { publicActionText } from '../lib/publicActionNotices';
import { symbol, type MaterialSymbol } from '../config/materialSymbols';

type TravelMode = 'flights' | 'hotels' | 'activities' | 'rail' | 'car' | 'bus';

interface TravelResult {
  id: string;
  sourceLabel: string;
  /** Optional backend/provider identifier or raw display name from a live bridge response. */
  provider?: string;
  title: string;
  description: string;
  meta: string[];
  price: string;
  websiteUrl?: string;
  whatsappUrl?: string;
  providerRef?: string;
  offerId?: string;
  quoteExpiresAt?: string;
  cancellationSummary?: string;
  availability?: string;
  checkoutReady?: boolean;
}

interface TravelResponse {
  source?: 'api' | 'mcp';
  summary?: string;
  results: TravelResult[];
}

interface ModeConfig {
  label: string;
  /** A ligature in the shipped icon-font subset; see config/materialSymbols.ts. */
  icon: MaterialSymbol;
  placeholder: string;
  understanding: string;
  chips: string[];
}

const MODES: Record<TravelMode, ModeConfig> = {
  flights: {
    label: 'Flights',
    icon: 'flight',
    placeholder: 'e.g. Kolkata to Delhi next Friday, return Sunday evening. 2 adults, cabin baggage only, prefer morning departure.',
    understanding: 'I’ll compare departure windows, stops, baggage, fare rules and arrival time against the trip you described.',
    chips: [ 'Morning · nonstop', 'Cheapest flexible fare', '2 travellers · weekend', 'Cabin bag only' ],
  },
  hotels: {
    label: 'Hotels',
    icon: 'hotel',
    placeholder: 'e.g. 3 nights in South Goa for a couple. Quiet, near the beach, breakfast included, under ₹7,000/night.',
    understanding: 'I’ll weigh neighbourhood, room type, cancellation terms, breakfast and transfer friction — not just star rating.',
    chips: [ 'Quiet beach stay', 'Family room · breakfast', 'Near station · 1 night', 'Free cancellation' ],
  },
  activities: {
    label: 'Activities',
    icon: 'local_activity',
    placeholder: 'e.g. Two adults in Jaipur on Saturday. We like food and architecture, want something relaxed, and need to be back by 8 PM. Budget ₹3,000 each.',
    understanding: 'I’ll rank experiences by travel time, opening hours, pace, budget and how well they fit the rest of the day.',
    chips: [ 'Food + culture · 4 hours', 'Family-friendly · afternoon', 'Low walking · evening', 'Under ₹3,000 · relaxed' ],
  },
  rail: {
    label: 'Rail',
    icon: 'train',
    placeholder: 'e.g. Delhi to Jaipur Tuesday morning. 2 people. Prefer chair car and arrive before lunch.',
    understanding: 'I’ll prioritise arrival time, class, station, journey duration and whether the train fits the day on either side.',
    chips: [ 'Arrive before noon', 'Chair car', 'Lowest change risk', 'Window seat preferred' ],
  },
  car: {
    label: 'Transfer',
    icon: 'directions_car',
    placeholder: 'e.g. Jaipur airport to Amer Fort tomorrow at 10 AM. 3 people, luggage, prefer a clean AC car with an English-speaking driver.',
    understanding: 'I’ll compare vehicle type, pickup convenience, included distance or time, cancellation terms and the total fare.',
    chips: [ 'Airport pickup · AC', 'Driver for 8 hours', 'SUV · 4 travellers', 'One-way · lowest fare' ],
  },
  bus: {
    label: 'Bus',
    icon: 'directions_bus',
    placeholder: 'e.g. Bangalore to Mysore tomorrow evening. 1 person, AC seat, pickup near Indiranagar after 6 PM.',
    understanding: 'I’ll rank boarding-point convenience, seat type, arrival time, operator rules and total price.',
    chips: [ 'AC sleeper', 'Near my pickup', 'Arrive before midnight', 'Lowest fare' ],
  },
};

const CONTROL_COPY: Record<typeof ACTIVITY_MODES[number], {contextLabel: string; description: string; keywords: string[]}> = {
  flights: {contextLabel: 'Transport', description: 'Compare flights', keywords: ['airfare', 'plane', 'air tickets', 'baggage']},
  hotels: {contextLabel: 'Accommodation', description: 'Find a stay', keywords: ['room', 'accommodation', 'resort', 'breakfast']},
  activities: {contextLabel: 'Experiences', description: 'Find experiences', keywords: ['tours', 'attractions', 'things to do', 'culture']},
  car: {contextLabel: 'Transport', description: 'Arrange a transfer', keywords: ['airport pickup', 'taxi', 'cab', 'driver', 'car']},
};
const createTravelTabs = () => ACTIVITY_MODES.map(id => ({
  id, label: MODES[id].label, ...CONTROL_COPY[id],
  tabId: 'elsewhere-travel-tab-' + id, panelId: 'elsewhere-travel-panel',
  icon: <span className="pcs-material" aria-hidden="true">{symbol(MODES[id].icon)}</span>,
}));

function safeHttpsUrl( value: unknown ): string {
  if ( typeof value !== 'string' || !value.trim() ) return '';
  try {
    const parsed = new URL( value );
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function quoteIsFresh( value?: string ): boolean {
  if ( !value ) return false;
  const timestamp = Date.parse( value );
  return Number.isFinite( timestamp ) && timestamp > Date.now();
}

function hasRupeePrice( value: string ): boolean {
  return /₹|\bINR\b|\bRs\.?\b/i.test( value );
}

function rupeeAmount( value: string ): string {
  return value
    .replace( /₹/g, '' )
    .replace( /\bINR\b\s*/gi, '' )
    .replace( /\bRs\.?\b\s*/gi, '' )
    .trim();
}


function normaliseResponse( payload: Partial<TravelResponse> ): TravelResponse {
  const rows = Array.isArray( payload.results ) ? payload.results : [];
  const results = rows.slice( 0, 8 ).map( ( result, index ) => ( {
    id: String( result.id || 'result-' + String( index + 1 ) ),
    sourceLabel: String( result.sourceLabel || result.provider || 'WECARE.DIGITAL' ),
    title: String( result.title || 'Travel option' ),
    description: String( result.description || '' ),
    meta: Array.isArray( result.meta ) ? result.meta.slice( 0, 4 ).map( String ) : [],
    price: String( result.price || '' ),
    websiteUrl: safeHttpsUrl( result.websiteUrl ),
    whatsappUrl: safeHttpsUrl( result.whatsappUrl ),
    providerRef: typeof result.providerRef === 'string' ? result.providerRef.trim() : '',
    offerId: typeof result.offerId === 'string' ? result.offerId.trim() : '',
    quoteExpiresAt: typeof result.quoteExpiresAt === 'string' ? result.quoteExpiresAt.trim() : '',
    cancellationSummary: typeof result.cancellationSummary === 'string' ? result.cancellationSummary.trim() : '',
    availability: typeof result.availability === 'string' ? result.availability.trim() : '',
    checkoutReady: result.checkoutReady === true,
  } ) );
  if ( !results.length ) throw new Error( 'No usable provider results' );
  return {
    source: payload.source || 'api',
    summary: typeof payload.summary === 'string' ? payload.summary.trim() : undefined,
    results,
  };
}

async function searchTravel( mode: TravelMode, query: string, preferences: string[], signal: AbortSignal ): Promise<TravelResponse> {
  if ( typeof window !== 'undefined' ) {
    const travelWindow = window as typeof window & {
      ElsewhereTravelBridge?: {
        search: ( request: { mode: TravelMode; query: string; preferences: string[]; signal: AbortSignal } ) => Promise<TravelResponse>;
      };
    };
    if ( travelWindow.ElsewhereTravelBridge?.search ) {
      const response = await travelWindow.ElsewhereTravelBridge.search( { mode, query, preferences, signal } );
      return normaliseResponse( { ...response, source: 'mcp' } );
    }
  }

  const endpoint = process.env.NEXT_PUBLIC_ELSEWHERE_SEARCH_ENDPOINT || '';
  if ( endpoint ) {
    const response = await fetch( endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      signal,
      body: JSON.stringify( { mode, query, preferences } ),
    } );
    if ( !response.ok ) throw new Error( 'Provider search failed (' + String( response.status ) + ')' );
    const payload = await response.json() as TravelResponse;
    return normaliseResponse( { ...payload, source: 'api' } );
  }

  throw new Error( 'Live travel search is unavailable. No provider is configured.' );
}

/**
 * Asks the server for a UUID and a ledger row for one answer. Only the topic and up to three result
 * titles are sent. The typed prompt, provider links and tokens in the answer are never sent.
 */
async function recordAnswer( topic: TravelMode, results: TravelResult[], accessToken: string, signal: AbortSignal ): Promise<string> {
  const titles = results.slice( 0, 3 ).map( result => result.title.replace( /[\u0000-\u001f\u007f]/g, ' ' ).trim().slice( 0, 120 ) );
  const response = await fetch( `${ API_BASE }/travel/activities/search`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ accessToken }`, 'X-Wecare-Client': 'activities' },
    body: JSON.stringify( { mode: 'assistant', topic, titles } ),
  } );
  if ( !response.ok ) throw new Error( 'Could not record the answer (' + String( response.status ) + ')' );
  const id = searchReference( ( await response.json() as { activitySearchId?: unknown } ).activitySearchId );
  if ( !id ) throw new Error( 'No answer reference was issued' );
  return id;
}
const ElsewhereTravelAssistant: React.FC = () => {
  const router = useRouter();
  const [ answerId, setAnswerId ] = useState( '' );
  const [ mode, setMode ] = useState<TravelMode>( DEFAULT_ACTIVITY_MODE );
  const [ query, setQuery ] = useState( '' );
  const [ preferences, setPreferences ] = useState<string[]>( [] );
  const [ results, setResults ] = useState<TravelResult[]>( [] );
  const [ responseSummary, setResponseSummary ] = useState( '' );
  const [ responseSource, setResponseSource ] = useState<TravelResponse['source'] | null>( null );
  const [ status, setStatus ] = useState<'idle' | 'loading' | 'ready' | 'error'>( 'idle' );
  const [ continuationNote, setContinuationNote ] = useState( '' );
  const abortRef = useRef<AbortController | null>( null );
  const travelTabs = useMemo(() => createTravelTabs(), []);
  const config = MODES[ mode ];
  const canSubmit = query.trim().length > 0 || preferences.length > 0;

  const changeMode = useCallback( ( next: TravelMode ) => {
    abortRef.current?.abort();
    setMode( next );
    setQuery( '' );
    setPreferences( [] );
    setResults( [] );
    setResponseSummary( '' );
    setResponseSource( null );
    setAnswerId( '' );
    setStatus( 'idle' );
    setContinuationNote( '' );
  }, [] );

  useEffect(() => {
    const sync = () => {
      const next = readActivityMode(window.location.search);
      if (next !== mode) changeMode(next);
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [mode, changeMode]);

  const selectMode = (id: string) => {
    const next = ACTIVITY_MODES.find(item => item === id);
    if (!next || next === mode) return;
    const url = new URL(window.location.href);
    if (next === DEFAULT_ACTIVITY_MODE) url.searchParams.delete('mode');
    else url.searchParams.set('mode', next);
    window.history.pushState(window.history.state, '', url);
    window.dispatchEvent(new Event(PUBLIC_CONTROL_SELECTION_EVENT));
    changeMode(next);
  };

  const selectedPreferenceText = useMemo( () => preferences.join( ', ' ), [ preferences ] );

  const togglePreference = ( value: string ) => {
    setPreferences( current => (
      current.includes( value ) ? current.filter( item => item !== value ) : [ ...current, value ]
    ) );
    setContinuationNote( '' );
  };

  const submit = async () => {
    const typed = query.trim();
    if ( !typed && !preferences.length ) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus( 'loading' );
    setResults( [] );
    setResponseSummary( '' );
    setResponseSource( null );
    setAnswerId( '' );
    setContinuationNote( '' );
    try {
      // Same gate as the Activities finder: signed-in customers with complete details only.
      const access = await customerSearchAccess();
      if ( controller.signal.aborted ) return;
      if ( access.kind === 'auth' ) {
        setStatus( 'idle' );
        void router.push( '/auth/?return=' + encodeURIComponent( window.location.pathname ) ).catch( () => setStatus( 'error' ) );
        return;
      }
      if ( access.kind !== 'ready' ) { setStatus( 'error' ); return; }
      const response = await searchTravel(
        mode,
        typed || 'Preferences: ' + selectedPreferenceText,
        [ ...preferences ],
        controller.signal,
      );
      const shown = response.results.slice( 0, 3 );
      const id = await recordAnswer( mode, shown, access.accessToken, controller.signal );
      setAnswerId( id );
      setResults( shown );
      setResponseSummary( response.summary || 'Verified options from the connected travel provider.' );
      setResponseSource( response.source || 'api' );
      setStatus( 'ready' );
    } catch ( error ) {
      if ( error instanceof DOMException && error.name === 'AbortError' ) return;
      setStatus( 'error' );
    } finally {
      if ( abortRef.current === controller ) abortRef.current = null;
    }
  };

  const appendVoice = ( transcript: string ) => {
    setQuery( current => current.trim() ? current.trim() + ' ' + transcript : transcript );
  };

  const checkoutAvailable = ( result: TravelResult ) => {
    if ( responseSource !== 'api' && responseSource !== 'mcp' ) return false;
    const providerIdentity = Boolean( result.providerRef || result.offerId );
    const providerFacts = Boolean( result.price && result.availability && result.cancellationSummary );
    if ( !result.checkoutReady || !providerIdentity || !providerFacts || !quoteIsFresh( result.quoteExpiresAt ) ) return false;
    return Boolean( safeHttpsUrl( result.websiteUrl || result.whatsappUrl ) );
  };

  const continueWith = ( result: TravelResult ) => {
    const safeTarget = safeHttpsUrl( result.websiteUrl || result.whatsappUrl );
    if ( !checkoutAvailable( result ) || !safeTarget ) {
      setContinuationNote( 'Provider confirmation required before checkout.' );
      return;
    }
    window.location.assign( safeTarget );
  };

  const userSummary = [
    query.trim(),
    preferences.length ? 'Preferences: ' + selectedPreferenceText : '',
  ].filter( Boolean ).join( ' · ' );

  return (
    <section className="eta-shell public-unboxed-layout" data-public-task-frame={ status === 'loading' ? 'checking' : 'idle' } aria-label="Elsewhere travel assistant">
      <h2 className="eta-sr-only">Plan travel with Elsewhere</h2>

      <PublicControlShelf items={travelTabs} activeTab={mode} onChange={selectMode} searchLabel="Search travel services" placeholder="Find a service" ariaLabel="Travel services" />

      <div
        id="elsewhere-travel-panel"
        className="eta-panel"
        role="tabpanel"
        aria-labelledby={ 'elsewhere-travel-tab-' + mode }
      >
        { mode === 'flights' ? <FlightSearch allowLinkedSearch={ false } planningHref={ `/elsewhere/flight/#${ PLAN_TRIP_ANCHOR }` } /> : <>
        <div className="eta-response-view" aria-label="Travel responses" role="log" aria-live="polite" aria-relevant="additions text">
          <div className="eta-conversation">
          { status === 'idle' && (
            <p className="eta-line"><strong>Guide</strong> Tell me where you’re going, when, who is travelling and what matters most.</p>
          ) }

          { status !== 'idle' && userSummary && (
            <p className="eta-line"><strong>You</strong> { userSummary }</p>
          ) }

          { status === 'loading' && (
            <>
              <p className="eta-line"><strong>Guide</strong> { config.understanding }</p>
              <div className="eta-loading" role="status">
                <span className="eta-loading-line" aria-hidden="true" />
                <span>{ publicActionText( 'processing' ) }</span>
              </div>
            </>
          ) }

          { status === 'error' && (
            <p className="eta-line"><strong>Guide</strong> { publicActionText( 'blocked' ) }</p>
          ) }

          { status === 'ready' && (
            <>
              <p className="eta-line eta-response-intro"><strong>Guide</strong> { responseSummary || 'Verified options from the connected travel provider.' }</p>
              <ReferenceId label="Answer ID" value={ answerId } />
              <div className="eta-results">
                { results.map( ( result, index ) => (
                  <article className={ 'eta-result eta-result-' + mode } key={ result.id }>
                    <div className="eta-result-main">
                      <div className="eta-result-top">
                        <span className="eta-rank">{ index + 1 }</span>
                        <h3>{ result.title }</h3>
                        { index === 0 && <span className="eta-best">Best match</span> }
                        { result.sourceLabel !== 'WECARE.DIGITAL' && <span className="eta-provider">{ result.sourceLabel }</span> }
                      </div>
                      <p className="eta-desc">{ result.description }</p>
                      <div className="eta-meta">
                        { result.meta.map( item => <span key={ item }>{ item }</span> ) }
                        { result.availability && <span>{ result.availability }</span> }
                        { result.cancellationSummary && <span>{ result.cancellationSummary }</span> }
                      </div>
                    </div>
                    <div className="eta-result-side">
                      <div className="eta-price" aria-label={ result.price }>
                        { hasRupeePrice( result.price ) && (
                          <span className="eta-price-icon eta-material" aria-hidden="true">{ symbol( 'currency_rupee' ) }</span>
                        ) }
                        <span>{ hasRupeePrice( result.price ) ? rupeeAmount( result.price ) : result.price }</span>
                      </div>
                      { checkoutAvailable( result ) && (
                        <Button
                          type="button"
                          variant="secondary"
                          className="eta-action"
                          ariaLabel={ `Checkout ${result.title} for ${result.price}` }
                          title={ `Checkout · ${result.price}` }
                          onClick={ () => continueWith( result ) }
                        >Checkout</Button>
                      ) }
                    </div>
                  </article>
                ) ) }
              </div>
            </>
          ) }
          </div>
        </div>

        <div className="eta-composer">
          <label className="eta-field public-outlined-field" data-public-integrated-field="">
            <span>Ask about travel</span>
            <textarea data-public-form-field="" data-public-ui="" data-public-neutral-placeholder=""
              value={ query }
              onChange={ event => {
                setQuery( event.target.value );
                setContinuationNote( '' );
              } }
              onKeyDown={ event => {
                if ( ( event.metaKey || event.ctrlKey ) && event.key === 'Enter' && canSubmit && status !== 'loading' ) void submit();
              } }
              aria-label="Ask about travel"
              spellCheck={ false }
              data-gramm="false"
              data-gramm_editor="false"
              data-enable-grammarly="false"
              placeholder={ config.placeholder }
            />
          </label>
          <div className="eta-composer-foot">
            <span className="eta-hint">Describe your trip naturally</span>
            <div className="eta-tools">
              <span className="eta-keyhint">⌘ / Ctrl + Enter</span>
              { query.trim() && (
                <IconButton icon="close" variant="ghost" appearance="public" ariaLabel="Clear message" tooltip="Clear message" onClick={ () => setQuery( '' ) } />
              ) }
              <span className="eta-mic-slot"><VoiceSearchMic onTranscript={ appendVoice } ariaLabel="Search by voice" showUnsupportedState /></span>
              <IconButton icon="send" appearance="public" ariaLabel="Send" tooltip="Send" loading={ status === 'loading' } disabled={ !canSubmit } onClick={ () => { void submit(); } } />
            </div>
          </div>
        </div>

        <div className="eta-chips" data-public-choice-group="pills" role="group" aria-label={ config.label + ' preferences' }>
          { config.chips.map( chip => {
            const active = preferences.includes( chip );
            return (
              <Button variant="bare"
                key={ chip }
                data-public-choice="pill"
                aria-pressed={ active }
                onClick={ () => togglePreference( chip ) }
              >
                { active && <span aria-hidden="true">✓</span> }
                { chip }
              </Button>
            );
          } ) }
        </div>

        { continuationNote && <p className="eta-continuation" role="status">{ continuationNote }</p> }
        </> }
      </div>

      <style jsx>{`
        .eta-shell{
          width:min(var(--public-travel-measure),100%);margin:0 auto;min-width:0;
          color:var(--public-text);font-family:var(--font-sans);
        }
        .eta-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
        .eta-panel{min-width:0;padding:0;margin-block-start:var(--public-card-padding)}
        .eta-response-view{
          min-height:180px;max-height:460px;max-height:min(48dvh,460px);overflow-y:auto;overflow-x:hidden;
          padding-block:2px 8px;padding-inline:0 4px;overscroll-behavior-y:contain;scrollbar-gutter:stable;scrollbar-width:thin;
          -webkit-overflow-scrolling:touch;touch-action:pan-y;
        }
        .eta-conversation{display:flex;flex-direction:column;gap:16px;min-width:0}
        .eta-line{
          margin:0;color:var(--public-body);font-size:var(--public-body-size);font-weight:var(--public-body-weight);
          line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);overflow-wrap:anywhere;
        }
        .eta-line strong{display:inline-block;min-width:58px;color:var(--public-heading);font-size:max(15px,var(--public-phone-text-floor));font-weight:600;line-height:1.3;letter-spacing:-.1px}
        .eta-results{display:flex;flex-direction:column;gap:10px;margin-top:2px}
        .eta-result{
          min-width:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(230px,auto);gap:18px;align-items:start;
          padding:var(--public-card-padding);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);background:var(--public-card-surface);
          touch-action:pan-y;-webkit-tap-highlight-color:transparent;
        }
        .eta-result:first-child{border-color:var(--public-card-hairline)}
        .eta-result-main{min-width:0}
        .eta-result-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}
        .eta-result h3{
          margin:0;color:var(--public-heading);font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);
          line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);overflow-wrap:anywhere;
        }
        .eta-rank{
          width:32px;height:32px;flex:0 0 32px;display:grid;place-items:center;border-radius:999px;
          background:var(--public-lime-tint);color:var(--public-brand-green);font-size:max(15px,var(--public-phone-text-floor));font-weight:700;line-height:1;
        }
        .eta-provider,.eta-best{font-size:max(12px,var(--public-phone-text-floor));font-weight:700;line-height:1.2;letter-spacing:.01em}
        .eta-provider{color:var(--public-muted)}
        .eta-best{color:var(--public-brand-green)}
        .eta-desc{
          margin:8px 0 0;color:var(--public-body);font-size:var(--public-body-size);font-weight:var(--public-body-weight);
          line-height:1.45;letter-spacing:var(--public-body-tracking);overflow-wrap:anywhere;
        }
        .eta-meta{display:flex;flex-wrap:wrap;gap:0;margin-top:10px;color:var(--public-muted);font-size:max(14px,var(--public-phone-text-floor));font-weight:500;line-height:1.4}
        .eta-meta span{display:inline;padding:0;background:none;color:inherit;font:inherit}
        .eta-meta span:not(:last-child)::after{content:' · ';white-space:pre;color:var(--public-muted)}
        .eta-result-side{display:flex;flex-direction:column;align-items:flex-end;gap:9px;text-align:end}
        .eta-price{
          display:inline-flex;align-items:center;justify-content:flex-end;gap:1px;color:var(--public-heading);
          font-size:var(--public-data-size);font-weight:700;line-height:1.25;letter-spacing:-.2px;white-space:nowrap;font-variant-numeric:tabular-nums;
        }
        .eta-price-icon{
          width:18px;height:18px;display:inline-grid;place-items:center;font-size:18px;font-weight:600;
          color:var(--public-brand-green);
        }
        .eta-checkout{display:flex;flex-direction:column;align-items:flex-end;gap:5px}
        .eta-checkout-label{
          color:var(--public-muted);font-size:max(13px,var(--public-phone-text-floor));font-weight:600;line-height:1.3;letter-spacing:-.05px;
        }
        .eta-actions{
          display:flex;flex-direction:column;align-items:flex-end;gap:8px;width:auto;max-width:100%;margin-inline-start:auto;
        }
        .eta-action{
          display:inline-flex;align-items:center;gap:8px;width:max-content;max-width:100%;min-height:var(--tap-min);box-sizing:border-box;
          /* Shared Submit Request labelled-action theme. */
        }
        .eta-action-icon{
          width:17px;height:17px;flex:0 0 17px;fill:none;stroke:currentColor;stroke-width:1.8;
          stroke-linecap:round;stroke-linejoin:round;opacity:.86;
        }
        .eta-action-icon-whatsapp{opacity:.9}
        .eta-live-note,.eta-continuation{margin:0;color:var(--public-muted);font-size:max(13px,var(--public-phone-text-floor));font-weight:500;line-height:1.45}
        .eta-composer{
          margin-top:var(--space-6);padding:0;border:0;background:transparent;
          cursor:text;touch-action:manipulation;-webkit-tap-highlight-color:transparent;
          transition:box-shadow .15s ease,background-color .15s ease;
        }
        .eta-field{position:relative;box-shadow:none}
        .eta-composer:focus-within .eta-field{box-shadow:none}
        .eta-field textarea{display:block;max-width:100%;overflow-wrap:anywhere}
        .eta-field textarea::placeholder{color:var(--public-muted)}
        .eta-composer-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:12px}
        .eta-hint{color:var(--public-muted);font-size:max(15px,var(--public-phone-text-floor));font-weight:400;line-height:1.35;letter-spacing:var(--public-body-tracking)}
        .eta-tools{display:flex;align-items:center;gap:2px;margin-inline-start:auto}
        .eta-keyhint{margin-inline-end:4px;color:var(--public-muted);font-size:max(12px,var(--public-phone-text-floor))}
        .eta-material{font-family:'Material Symbols Rounded';font-size:21px;font-weight:500;line-height:1;font-variation-settings:'FILL' 0,'wght' 500,'GRAD' 0,'opsz' 24}
        .eta-mic-slot{position:relative;display:block;width:46px;height:46px;flex:0 0 46px}
        .eta-mic-slot :global(.voice-search-mic){
          border-radius:var(--public-search-mic-radius);touch-action:manipulation;-webkit-tap-highlight-color:transparent;
        }
        .eta-chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:16px}
        .eta-loading{display:flex;align-items:center;gap:10px;margin-top:6px;color:var(--public-muted);font-size:max(13px,var(--public-phone-text-floor));font-weight:600;line-height:1.4}
        .eta-loading-line{position:relative;width:34px;height:3px;flex:0 0 34px;overflow:hidden;border-radius:999px;background:var(--public-lime-tint)}
        .eta-loading-line::after{content:'';position:absolute;inset:0 auto 0 0;width:45%;border-radius:inherit;background:var(--public-brand-lime);animation:eta-loading 1.15s ease-in-out infinite}
        @keyframes eta-loading{0%{transform:translateX(-120%)}50%{transform:translateX(70%)}100%{transform:translateX(240%)}}
        .eta-action:focus-visible{
          outline:3px solid var(--public-brand-green);outline-offset:3px;
        }
        @media(hover:none) and (pointer:coarse){
          .eta-mic-slot :global(.voice-search-mic:active){background:var(--public-lime-tint)}
          .eta-action:active{
            filter:saturate(1.04);
          }
        }
        @media(max-width:720px){
          .eta-panel{margin-block-start:var(--public-card-padding-mobile)}
          /* Phones use the page itself as the vertical scroller, like Home. A capped
             response pane made result cards disappear under the composer and forced a
             second scroll gesture inside the card. Let the conversation take its
             natural height; the desktop/tablet response rail stays capped above. */
          .eta-response-view{min-height:0;max-height:none;overflow:visible;overscroll-behavior-y:auto;scrollbar-gutter:auto;padding-inline-end:0}
          .eta-line{font-size:var(--public-body-size)}
          .eta-field textarea{font-size:var(--public-mobile-form-font-size)}
          .eta-composer-foot{flex-wrap:wrap}.eta-hint{flex:1 1 100%}.eta-tools{width:100%;justify-content:flex-end}
          .eta-result{grid-template-columns:1fr;padding:var(--public-card-padding-mobile)}.eta-result h3{font-size:var(--public-mobile-card-size)}.eta-desc{font-size:var(--public-body-size)}.eta-result-side{align-items:flex-start;text-align:start}.eta-checkout{align-items:flex-start}.eta-actions{align-items:flex-start;margin-inline-start:0}
        }
        @media(max-width:380px){
          .eta-keyhint{display:none}
          .eta-result{padding-inline:var(--public-mobile-page-gutter)}
          .eta-actions{gap:6px}
        }
        @media(prefers-reduced-motion:reduce){
          .eta-result,.eta-action,.eta-composer{transition:none}
          .eta-action:hover{transform:none;box-shadow:none}
          .eta-loading-line::after{width:100%;transform:none;animation:none}
        }
        @media(prefers-reduced-motion:reduce) and (hover:none) and (pointer:coarse){
        }
        @media(horizontal-viewport-segments:2){
          .eta-shell{max-width:calc(env(viewport-segment-width 0 0) - (2 * var(--public-mobile-page-gutter)));margin-inline-start:max(var(--public-mobile-page-gutter),env(viewport-segment-left 0 0));margin-inline-end:auto}
          :global([dir='rtl']) .eta-shell{margin-inline-start:auto;margin-inline-end:max(var(--public-mobile-page-gutter),env(viewport-segment-left 1 0))}
        }
      `}</style>
    </section>
  );
};

export default ElsewhereTravelAssistant;
