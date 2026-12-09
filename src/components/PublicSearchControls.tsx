import React from 'react';
import SearchClearButton from './SearchClearButton';
import VoiceSearchMic from './VoiceSearchMic';

/** A fragment deliberately keeps the actual input and clear control as DOM siblings.
 * Query, form, keyboard, provider and permission handling remain with their owners. */
export function PublicSearchAccessories( { query, onClear, onTranscript, ariaLabel, inline = false, previewVoice = false }: {
  query: string; onClear: () => void; onTranscript?: ( transcript: string ) => void; ariaLabel?: string; inline?: boolean; previewVoice?: boolean;
} ) {
  return <><SearchClearButton query={ query } onClear={ onClear } placement={ inline ? 'inline' : 'before-mic' } />
    { ( onTranscript || previewVoice ) && <VoiceSearchMic onTranscript={ onTranscript || ( () => {} ) } ariaLabel={ ariaLabel } previewOnly={ previewVoice } showUnsupportedState /> }</>;
}

/** Permanent visual label; existing input label or aria-label retains accessible naming. */
export function PublicSearchLabel( { children }: { children: React.ReactNode } ) {
  return <span data-public-field-label-row="" aria-hidden="true"><span data-public-field-label="">{ children }</span></span>;
}
