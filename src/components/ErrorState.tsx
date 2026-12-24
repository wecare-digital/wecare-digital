/**
 * Reusable error state component for pages that fail to load data.
 * Prevents blank pages by always showing a message + retry button.
 */
import React from 'react';

import Button from './ui/Button';
import type { DataState } from '../lib/dataState';
import { glyphs } from '../lib/iconGlyphs';
interface ErrorStateProps {
  message?: string;
  detail?: string;
  onRetry?: () => void;
  /** Which unified data state this error represents. A failure is never 'empty'. */
  state?: Extract<DataState, 'unavailable' | 'access-restricted'>;
}

const ErrorState: React.FC<ErrorStateProps> = ({
  message = 'Something went wrong',
  detail,
  onRetry,
  state = 'unavailable',
}) => (
  <div data-data-state={state} style={{
    textAlign: 'center',
    padding: '48px 24px',
    maxWidth: 400,
    margin: '0 auto',
  }}>
    <div style={{ marginBottom: 12 }}><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#1a1a1a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.warning}</svg></div>
    <p style={{ fontSize: 16, fontWeight: 600, color: '#374151', margin: '0 0 8px' }}>{message}</p>
    {detail && <p style={{ fontSize: 'max(13px,var(--public-phone-text-floor))', color: '#6b7280', margin: '0 0 16px' }}>{detail}</p>}
    {onRetry && (
      <Button variant="secondary" size="sm"
        onClick={onRetry}>
        Retry
      </Button>
    )}
  </div>
);

export default ErrorState;
