import React from 'react';
import SearchClearButton from './SearchClearButton';
import VoiceSearchMic from './VoiceSearchMic';

export function PublicSearchIcon() {
  return <svg className="public-search-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7" /><path d="m20 20-4.2-4.2" /></svg>;
}

/** A fragment deliberately keeps the actual input and clear control as DOM siblings.
 * Query, form, keyboard, provider and permission handling remain with their owners. */
export function PublicSearchAccessories( { query, onClear, onTranscript, ariaLabel, inline = false, previewVoice = false }: {
  query: string; onClear: () => void; onTranscript?: ( transcript: string ) => void; ariaLabel?: string; inline?: boolean; previewVoice?: boolean;
} ) {
  return <><SearchClearButton query={ query } onClear={ onClear } placement={ inline ? 'inline' : 'before-mic' } />
    { ( onTranscript || previewVoice ) && <VoiceSearchMic onTranscript={ onTranscript || ( () => {} ) } ariaLabel={ ariaLabel } previewOnly={ previewVoice } /> }</>;
}
