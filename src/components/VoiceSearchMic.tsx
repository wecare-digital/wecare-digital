import { scheduleRequest } from '../lib/scheduleRequest';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { voiceSearchFailureMessage } from '../lib/publicVoiceSearch';
import IconButton from './ui/IconButton';

// Google Material Symbols Outlined, settings_voice, 24px (Apache-2.0).
const VOICE_SEARCH_MIC_PATH = 'M320 0q-17 0-28.5-11.5T280-40q0-17 11.5-28.5T320-80q17 0 28.5 11.5T360-40q0 17-11.5 28.5T320 0Zm160 0q-17 0-28.5-11.5T440-40q0-17 11.5-28.5T480-80q17 0 28.5 11.5T520-40q0 17-11.5 28.5T480 0Zm160 0q-17 0-28.5-11.5T600-40q0-17 11.5-28.5T640-80q17 0 28.5 11.5T680-40q0 17-11.5 28.5T640 0ZM480-400q-50 0-85-35t-35-85v-240q0-50 35-85t85-35q50 0 85 35t35 85v240q0 50-35 85t-85 35Zm0-240Zm-40 520v-124q-104-14-172-92.5T200-520h80q0 83 58.5 141.5T480-320q83 0 141.5-58.5T680-520h80q0 105-68 183.5T520-244v124h-80Zm40-360q17 0 28.5-11.5T520-520v-240q0-17-11.5-28.5T480-800q-17 0-28.5 11.5T440-760v240q0 17 11.5 28.5T480-480Z';

interface VoiceRecognitionEventLike {
  results?: ArrayLike<ArrayLike<{ transcript?: string }>>;
}
interface VoiceRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop?: () => void;
  abort?: () => void;
  onstart: ( () => void ) | null;
  onend: ( () => void ) | null;
  onerror: ( ( event: { error?: string } ) => void ) | null;
  onresult: ( ( event: VoiceRecognitionEventLike ) => void ) | null;
}
type VoiceRecognitionConstructor = new () => VoiceRecognitionLike;

const VOICE_LOCALE_BY_BASE: Record<string, string> = {
  en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN',
  mr: 'mr-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', pa: 'pa-IN', ur: 'ur-IN',
};

function pageVoiceLocale (): string {
  if ( typeof document === 'undefined' ) return 'en-IN';
  const lang = ( document.documentElement.lang || navigator.language || 'en' ).trim();
  const base = lang.toLowerCase().split( /[-_]/ )[ 0 ];
  return VOICE_LOCALE_BY_BASE[ base ] || lang || 'en-IN';
}

interface VoiceSearchMicProps {
  onTranscript: ( transcript: string ) => void;
  ariaLabel?: string;
  /** Keep a disabled mic visible when the browser has no SpeechRecognition implementation. */
  showUnsupportedState?: boolean;
  /** Gallery-only disabled specimen: never construct or start speech recognition. */
  previewOnly?: boolean;
}

const VoiceSearchMic: React.FC<VoiceSearchMicProps> = ( {
  onTranscript,
  ariaLabel = 'Search by voice',
  showUnsupportedState = false,
  previewOnly = false,
} ) => {
  const [ supportChecked, setSupportChecked ] = useState( false );
  const [ supported, setSupported ] = useState( false );
  const [ listening, setListening ] = useState( false );
  const [ starting, setStarting ] = useState( false );
  const [ feedback, setFeedback ] = useState( '' );
  const statusId = useId();
  // SpeechRecognition.start is asynchronous: lock immediately, before onstart.
  const activeRef = useRef( false );
  const cancelledRef = useRef( false );
  const resultRef = useRef( false );
  const recognitionRef = useRef<VoiceRecognitionLike | null>( null );
  const transcriptHandlerRef = useRef( onTranscript );

  useEffect( () => {
    transcriptHandlerRef.current = onTranscript;
  }, [ onTranscript ] );

  useEffect( () => scheduleRequest( () => {
    if ( previewOnly ) { setSupported( false ); setSupportChecked( true ); return; }
    if ( typeof window === 'undefined' ) return;
    const speechWindow = window as typeof window & {
      SpeechRecognition?: VoiceRecognitionConstructor;
      webkitSpeechRecognition?: VoiceRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if ( !Recognition ) {
      setSupportChecked( true );
      return;
    }

    let recognition: VoiceRecognitionLike;
    try {
      recognition = new Recognition();
    } catch {
      // Some embedded browsers expose the constructor but cannot instantiate it.
      setSupportChecked( true );
      return;
    }
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      if ( cancelledRef.current ) return;
      setStarting( false );
      setListening( true );
    };
    recognition.onend = () => {
      if ( activeRef.current && !cancelledRef.current && !resultRef.current ) {
        setFeedback( previous => previous || voiceSearchFailureMessage( 'no-speech' ) );
      }
      activeRef.current = false;
      setStarting( false );
      setListening( false );
    };
    recognition.onerror = event => {
      activeRef.current = false;
      setStarting( false );
      setListening( false );
      if ( !cancelledRef.current && event.error !== 'aborted' ) {
        setFeedback( voiceSearchFailureMessage( event.error ) );
      }
    };
    recognition.onresult = event => {
      if ( cancelledRef.current ) return;
      const transcript = String( event.results?.[ 0 ]?.[ 0 ]?.transcript || '' ).trim();
      if ( transcript ) {
        resultRef.current = true;
        setFeedback( '' );
        transcriptHandlerRef.current( transcript );
      } else {
        setFeedback( voiceSearchFailureMessage( 'nomatch' ) );
      }
    };
    recognitionRef.current = recognition;
    setSupported( true );
    setSupportChecked( true );

    return () => {
      recognition.onstart = null;
      recognition.onend = null;
      recognition.onerror = null;
      recognition.onresult = null;
      activeRef.current = false;
      try { recognition.abort?.(); } catch { /* already ended */ }
      if ( recognitionRef.current === recognition ) recognitionRef.current = null;
    };
  } ), [ previewOnly ] );

  const toggle = useCallback( () => {
    const recognition = recognitionRef.current;
    if ( previewOnly || !recognition ) return;
    if ( activeRef.current ) {
      // A second tap cancels even while permission/start is pending.
      cancelledRef.current = true;
      try {
        if ( recognition.abort ) recognition.abort();
        else if ( recognition.stop ) recognition.stop();
        else activeRef.current = false;
      } catch {
        activeRef.current = false;
      }
      setStarting( false );
      setListening( false );
      return;
    }
    activeRef.current = true;
    cancelledRef.current = false;
    resultRef.current = false;
    setFeedback( '' );
    setStarting( true );
    try {
      recognition.lang = pageVoiceLocale();
      recognition.start();
    } catch ( error ) {
      activeRef.current = false;
      setStarting( false );
      setListening( false );
      setFeedback( voiceSearchFailureMessage( error instanceof Error ? error.name : undefined ) );
    }
  }, [ previewOnly ] );

  if ( !supportChecked && !previewOnly && !showUnsupportedState ) return null;
  if ( !supported && !showUnsupportedState && !previewOnly ) return null;

  const unavailable = previewOnly || !supported;
  const controlLabel = previewOnly ? 'Voice search (preview only)' : unavailable
    ? 'Voice search unavailable in this browser'
    : listening || starting ? `Stop ${ariaLabel.toLowerCase()}` : ariaLabel;

  return (
    <>
      <IconButton data-wcs="components-voicesearchmic" variant="default" size="sm"
        className={ `voice-search-mic ${listening || starting ? 'is-listening' : ''} ${unavailable ? 'is-unavailable' : ''}${feedback ? ' has-feedback' : ''}`.trim() }
        ariaLabel={ controlLabel }
        title={ previewOnly ? controlLabel : unavailable ? 'Voice search unavailable. Type your search instead.' : controlLabel }
        aria-pressed={ !unavailable ? listening || starting : undefined }
        aria-describedby={ feedback ? statusId : undefined }
        data-voice-search-mic="true"
        disabled={ unavailable }
        onClick={ !unavailable ? toggle : undefined }
      >
        <svg viewBox="0 -960 960 960" aria-hidden="true">
          { listening || starting
            ? <rect className="voice-search-mic-glyph" x="280" y="-680" width="400" height="400" rx="24" />
            : <path className="voice-search-mic-glyph" d={ VOICE_SEARCH_MIC_PATH } /> }
        </svg>
      </IconButton>
      <span id={ statusId } className={ `voice-search-status${feedback ? ' is-visible' : listening || starting ? ' is-active' : ''}` } role="status" aria-live="polite" aria-atomic="true">
        { feedback || ( starting ? 'Starting voice search' : listening ? 'Listening…' : '' ) }
        { !feedback && ( starting || listening ) && <span className="voice-search-waves" aria-hidden="true"><i /><i /><i /></span> }
      </span>
      <style jsx>{`
        .voice-search-mic{
          position:absolute;inset-inline-end:-2px;bottom:0;top:auto;z-index:2;
          display:inline-grid;place-items:center;width:46px;height:46px;min-width:46px;min-height:46px;padding:3px;
          border:0;border-radius:var(--public-search-mic-radius);background:var(--public-brand-lime);background-clip:content-box;color:var(--public-forest-ink);
          transform:none;cursor:pointer;
          transition:border-radius .22s var(--ease-out),transform .22s var(--ease-out);
        } :global([data-wcs="components-voicesearchmic"].voice-search-mic){
          position:absolute;inset-inline-end:-2px;bottom:0;top:auto;z-index:2;
          display:inline-grid;place-items:center;width:46px;height:46px;min-width:46px;min-height:46px;padding:3px;
          border:0;border-radius:var(--public-search-mic-radius);background:var(--public-brand-lime);background-clip:content-box;color:var(--public-forest-ink);
          transform:none;cursor:pointer;
          transition:border-radius .22s var(--ease-out),transform .22s var(--ease-out);
        }
        /* The shared search field uses normal-flow controls; legacy fields
           retain their existing positioning. Only actual failures occupy a row. */
        .voice-search-mic.has-feedback{top:0;bottom:auto} :global([data-wcs="components-voicesearchmic"].voice-search-mic.has-feedback){top:0;bottom:auto}
        .voice-search-status{position:absolute;inline-size:1px;block-size:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .voice-search-status.is-visible{position:static;display:block;flex:0 0 100%;inline-size:100%;block-size:auto;margin:4px 0 0;padding:6px 2px;clip:auto;overflow:visible;white-space:normal;overflow-wrap:anywhere;box-sizing:border-box;color:var(--public-brand-green);font:600 var(--public-supporting-size)/1.4 var(--font-sans)}
        .voice-search-waves{display:none}
        .voice-search-mic svg{width:24px;height:24px;display:block;overflow:visible} :global([data-wcs="components-voicesearchmic"].voice-search-mic) svg{width:24px;height:24px;display:block;overflow:visible}
        .voice-search-mic-glyph{fill:currentColor}
        rect.voice-search-mic-glyph{fill:none;stroke:currentColor;stroke-width:80}
        @media (hover:hover) and (pointer:fine){.voice-search-mic:not(:disabled):not(.is-unavailable):hover{background:var(--public-brand-lime);color:var(--public-forest-ink)} :global([data-wcs="components-voicesearchmic"].voice-search-mic:not(:disabled):not(.is-unavailable):hover){background:var(--public-brand-lime);color:var(--public-forest-ink)}}
        .voice-search-mic:not(:disabled):active svg{transform:scale(.94)} :global([data-wcs="components-voicesearchmic"].voice-search-mic:not(:disabled):active) svg{transform:scale(.94)}
        .voice-search-mic:focus-visible{outline:2px solid var(--public-text,#1a1a1a);outline-offset:2px} :global([data-wcs="components-voicesearchmic"].voice-search-mic:focus-visible){outline:2px solid var(--public-text,#1a1a1a);outline-offset:2px}
        .voice-search-mic.is-unavailable{color:#8a9288;opacity:.72;cursor:not-allowed} :global([data-wcs="components-voicesearchmic"].voice-search-mic.is-unavailable){color:#8a9288;opacity:.72;cursor:not-allowed}
        .voice-search-mic.is-listening{color:var(--public-forest-ink);animation:voice-search-shape 1.6s ease-in-out infinite} :global([data-wcs="components-voicesearchmic"].voice-search-mic.is-listening){color:var(--public-forest-ink);animation:voice-search-shape 1.6s ease-in-out infinite}
        @keyframes voice-search-shape{0%,100%{border-radius:var(--public-search-mic-radius)}50%{border-radius:18px}}
        @media(prefers-reduced-motion:reduce){.voice-search-mic{transition:none} :global([data-wcs="components-voicesearchmic"].voice-search-mic){transition:none}.voice-search-mic.is-listening{animation:none} :global([data-wcs="components-voicesearchmic"].voice-search-mic.is-listening){animation:none}}
      `}</style>
    </>
  );
};

export default VoiceSearchMic;
