/** F009-only staff readback, not a launch control. */
import React, { useEffect, useState } from 'react';
import * as api from '../../../api/client';
import { CANONICAL_CONTRACTS } from '../../../lib/canonicalFlows';
import { wsFlightSubmissionPath } from '../../../lib/recordIdentity';
import Button from '../../ui/Button';

const capability = 'flight_search';
const labels = { paused: 'Paused', test_only: 'Restricted test only', public: 'Public' };
const reasonLabels: Record<string, string> = {
  allowed: 'All configured launch controls agree.',
  runtime_disabled: 'The Flight runtime switch is off.',
  registry_or_meta_not_ready: 'The registry, WABA or Meta status is not ready.',
  canonical_not_published: 'The deployed canonical Flow is not published.',
  delivery_not_configured: 'WhatsApp result delivery is not configured.',
  audience_not_configured: 'No approved rollout audience is configured.',
  test_sender_not_configured: 'The restricted test grant is missing.',
  flight_keyword_missing: 'The required flight keyword is absent.',
  registry_unreadable: 'The registry could not be read.',
  runtime_unreadable: 'The runtime settings could not be read.',
};

export default function FlightRoutingStatus () {
  const [status, setStatus] = useState<api.FlowLaunchStatus | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void api.getFlowLaunchStatus(capability).then(result => {
      if (cancelled) return;
      setStatus(result.ok ? result.data : null);
      setError(result.ok ? '' : result.failure.message || 'Flight routing status could not be read.');
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setStatus(null);
      setError('Flight routing status could not be read.');
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [reload]);
  const routing = status?.flightRouting;
  return <section aria-label="F009 Flight routing and keywords" style={{border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBottom: 12, overflowWrap: 'anywhere'}}>
    <div style={{display:'flex', gap:8, flexWrap:'wrap', justifyContent:'space-between', alignItems:'center'}}>
      <strong>F009 · Flight routing</strong>
      <Button variant="secondary" size="sm" type="button" disabled={loading} onClick={() => { setLoading(true); setReload(value => value + 1); }}>Refresh routing</Button>
    </div>
    {loading ? <p role="status">Reading deployed routing…</p> : error ? <p role="alert">{error}</p> : status && <>
      <p>Deployed Flow: {status.canonical.metaName} · {status.canonical.flowId}</p>
      <p>Meta status (last synchronized): {status.registry?.metaStatus || 'Unknown'} · Registry: {status.registry?.status || 'Unknown'}</p>
      {routing ? <>
        <p><b>Routing: {labels[routing.state] || 'Unknown'}</b> · {reasonLabels[routing.reason] || routing.reason}</p>
        <p>Delivery: {routing.delivery === 'whatsapp_results' ? 'WhatsApp results in the same chat' : 'Not configured'}</p>
        <p><b>Exact keyword matcher:</b> {routing.matchedKeywords.join(', ') || 'None'}</p>
        <p><b>Saved keyword settings:</b> {routing.configuredKeywords.join(', ') || 'None'}</p>
      </> : <p role="alert">The deployed backend does not report the Flight-specific audience and delivery controls yet. Do not infer active routing.</p>}
    </>}
    <p>Flow description → validate itinerary and travellers → sender-bound completion → one saved submission → linked Inbox response → WhatsApp fare results. Supported language normalization runs in the backend; unclear input falls back to manual entry.</p>
    <div style={{display:'flex', gap:12, flexWrap:'wrap'}}>
      <a href={wsFlightSubmissionPath('')}>Flight responses ({CANONICAL_CONTRACTS.flight_search.flowNumber})</a>
    </div>
  </section>;
}
