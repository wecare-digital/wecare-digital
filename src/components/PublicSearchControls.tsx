import React from 'react';
import SearchClearButton from './SearchClearButton';
import VoiceSearchMic from './VoiceSearchMic';

/** A fragment deliberately keeps the actual input and clear control as DOM siblings.
 * Query, form, keyboard, provider and permission handling remain with their owners. */
export function PublicSearchAccessories( { query, onClear, onTranscript, ariaLabel, inline = false, previewVoice = false }: {
  query: string; onClear: () => void; onTranscript?: ( transcript: string ) => void; ariaLabel?: string; inline?: boolean; previewVoice?: boolean;
} ) {
  return <><SearchClearButton query={ query } onClear={ onClear } placement={ inline ? 'inline' : 'before-mic' } />
    { ( onTranscript || previewVoice ) && <VoiceSearchMic onTranscript={ onTranscript || ( () => {} ) } ariaLabel={ ariaLabel } previewOnly={ previewVoice } /> }</>;
}
