/**
 * Error Boundary Component
 * Catches JavaScript errors in child components and displays fallback UI
 * Shows error code in production for support reference
 */

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { glyphs } from '../lib/iconGlyphs';
import Button from './ui/Button';

interface Props {
  children: ReactNode;
  /** Rendered instead of the error card. `null` hides the failed part and keeps the page. */
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  errorCode: string;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null, errorCode: '' };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    const errorCode = `ERR-${Date.now().toString(36).toUpperCase()}`;
    return { hasError: true, error, errorCode };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  handleReload = () => { window.location.reload(); };

  /**
   * HOME, NOT THE STAFF DASHBOARD. Corrected 2026-10-01.
   *
   * This target used to be the staff dashboard route inside the authenticated workspace
   * tree, with the button below labelled "Dashboard". The old path is deliberately NOT
   * spelled out here: a small component mounted on every public page has no legitimate use
   * for the token - not in a target, and not in a comment that a later edit could copy back
   * into one.
   *
   * It was wrong because of where this component is mounted: `src/pages/_app.tsx` renders
   * `<ErrorBoundary>` inside its `if ( isPublic )` branch, so a CUSTOMER who hits a render
   * error on any public page — cart, checkout, shop, a blog post — was offered a button
   * into the internal Cognito staff login. The escape hatch from a broken public page took
   * them somewhere they cannot sign in to and did not ask for.
   *
   * A full document load rather than a router navigation, deliberately: the React tree has
   * already failed by the time this renders, so the router's own state is the least
   * trustworthy thing available. `src/pages/404.tsx` records the same reasoning for its
   * anchor. The target is a literal `/`, so no path, query or fragment is forwarded.
   */
  handleGoHome = () => { window.location.assign( window.location.origin ); };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) return this.props.fallback;

      return (
        <div style={styles.container}>
          <div style={styles.card}>
            <div style={styles.icon}>
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#1a1a1a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.warning}</svg>
            </div>
            <h2 style={styles.title}>Something went wrong</h2>
            <p style={styles.message}>
              An unexpected error occurred. Please try refreshing the page.
            </p>
            <p style={styles.errorCode}>
              Reference: {this.state.errorCode}
            </p>
            {process.env.NODE_ENV === 'development' && this.state.error && (
              <details style={styles.details}>
                <summary style={styles.summary}>Error Details</summary>
                <pre style={styles.errorText}>
                  {this.state.error.toString()}
                  {this.state.errorInfo?.componentStack}
                </pre>
              </details>
            )}
            <div style={styles.buttons}>
              <Button variant="primary" onClick={this.handleReload}>Refresh</Button>
              <Button variant="secondary" onClick={this.handleGoHome}>Home</Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const styles: Record<string, React.CSSProperties> = {
  container: { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', backgroundColor: '#f5f5f5', padding: '20px' },
  card: { backgroundColor: '#fff', borderRadius: '16px', padding: '40px', maxWidth: '500px', width: '100%', textAlign: 'center', boxShadow: '0 4px 20px rgba(0,0,0,0.1)' },
  icon: { marginBottom: '16px' },
  title: { fontSize: '24px', fontWeight: 600, color: '#1a1a1a', margin: '0 0 12px 0' },
  message: { fontSize: 'max(14px,var(--public-phone-text-floor))', color: '#666', margin: '0 0 8px 0', lineHeight: 1.5 },
  errorCode: { fontSize: 'max(12px,var(--public-phone-text-floor))', color: '#9ca3af', margin: '0 0 24px 0', fontFamily: 'monospace' },
  details: { textAlign: 'left', marginBottom: '24px', backgroundColor: '#f9f9f9', borderRadius: '8px', padding: '12px' },
  summary: { cursor: 'pointer', fontWeight: 500, color: '#333' },
  errorText: { fontSize: 'max(12px,var(--public-phone-text-floor))', color: '#c00', overflow: 'auto', maxHeight: '200px', marginTop: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  buttons: { display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' },
};

export default ErrorBoundary;
