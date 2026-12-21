/** Archived keyword routing and supported manual Subscribe copy. */
import React, { useEffect, useState } from 'react';
import * as api from '../../../api/client';
import MaybeLayout from '../../../components/MaybeLayout';
import SubscribeSettings from './subscribe-settings';
import FlightRoutingStatus from './flight-routing-status';
import Button from '../../ui/Button';

interface Props { signOut?: () => void; user?: any; embedded?: boolean; }

const AutoResponsePageBody: React.FC<Props> = () => {
  const [tab, setTab] = useState<'triggers' | 'subscribe'>('triggers');
  const [triggers, setTriggers] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    void api.getSystemConfigResult('flow_triggers_config').then(result => {
      if (cancelled) return;
      if (!result.ok) setError(result.failure.message || 'Historical settings could not be read.');
      else setTriggers(result.data.config || {});
      setLoading(false);
    }).catch(() => {
      if (!cancelled) {
        setError('Historical settings could not be read.');
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, []);
  return (
    <div>
      <div role="group" aria-label="WhatsApp settings" style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <Button variant="secondary" glyph={ false } aria-pressed={tab === 'triggers'} onClick={() => setTab('triggers')}>Historical keyword mappings</Button>
        <Button variant="secondary" glyph={ false } aria-pressed={tab === 'subscribe'} onClick={() => setTab('subscribe')}>Subscribe</Button>
      </div>
      {tab === 'subscribe' ? <SubscribeSettings /> : (
        <section aria-label="Historical keyword mappings">
          <FlightRoutingStatus />
          <h3>Historical keyword mappings (read-only)</h3>
          <p>Other saved mappings are historical records, not active controls. Flight is shown separately because its runtime has its own restricted rollout controls.</p>
          {loading ? <p role="status">Loading saved mappings…</p> : error ? <p role="alert">{error}</p> :
            Object.keys(triggers).length === 0 ? <p>No saved mappings.</p> :
            Object.entries(triggers).filter(([key]) => key !== 'flight_search').map(([key, value]) => {
              const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
              const keywords = Array.isArray(row.keywords) ? row.keywords.filter((k): k is string => typeof k === 'string').join(', ') : '';
              return <div key={key} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBottom: 8 }}>
                <strong>{key}</strong>
                <p>Saved keywords: {keywords || 'None'}</p>
                <p>Saved Flow ID: {typeof row.flowId === 'string' ? row.flowId : 'None'}</p>
              </div>;
            })}
        </section>
      )}
    </div>
  );
};

/** Shell-only view of the props: not all six pages declare these. */
type AnyShellProps = { user?: unknown; signOut?: () => void };


/**
 * Standalone shell. This page renders no chrome of its own - it was written as an
 * embedded tab body - so as a live route it had no sidebar, no breadcrumb and no
 * back link, and the sidebar was the only way out. MaybeLayout renders children
 * bare when `embedded`, so every hub that embeds it is unaffected.
 */
const AutoResponsePage: React.FC<Props> = ( props ) => (
  <MaybeLayout embedded={ props.embedded } user={ ( props as AnyShellProps ).user }
    onSignOut={ ( props as AnyShellProps ).signOut }>
    <AutoResponsePageBody { ...props } />
  </MaybeLayout>
);

export default AutoResponsePage;
