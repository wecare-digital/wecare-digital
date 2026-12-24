import { useEffect, useState } from 'react';
import { authFetch } from '../../../api/client';
import { API_BASE } from '../../../config/constants';
import { useUserRole } from '../../../hooks/useUserRole';
import Button from '../../ui/Button';
import DataCoverageNotice from '../../ui/DataCoverageNotice';
import StatusBadge from '../../ui/StatusBadge';
import Table, { type Column } from '../../ui/Table';
import WorkspaceMetricGrid from '../../ui/WorkspaceMetricGrid';
import {
  DASHBOARD_RANGES, canViewBusinessDashboard, dashboardUnavailableMessage, formatCount, formatInr, formatPercent, formatUsd,
  formatWhen, isQuiet, statusLabel, statusTone, type BusinessDashboard, type DashboardCheck, type DashboardTemplate, type SpendFigure,
} from '../../../lib/wsBusinessDashboard';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: BusinessDashboard };

function spendDetail(s: SpendFigure | null, fallback: string): string {
  if (!s || s.spent === null) return fallback;
  const limit = s.limit ? ` of ${formatUsd(s.limit)} (${s.usedPct ?? 0}%)` : ' (no limit configured)';
  return `${formatUsd(s.spent)}${limit}`;
}

/** Business dashboard on /ws Home. Read-only. Every figure carries the API's own coverage notes. */
export default function BusinessDashboardSection() {
  const { role, loading: roleLoading } = useUserRole();
  const [days, setDays] = useState(7);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const allowed = canViewBusinessDashboard(role, roleLoading);

  useEffect(() => {
    if (!allowed) return;
    const ctl = new AbortController();
    (async () => {
      try {
        const res = await authFetch(`${API_BASE}/wa-business/ops-dashboard?days=${days}`, { signal: ctl.signal, cache: 'no-store' });
        if (!res.ok) { setLoad({ state: 'error', message: dashboardUnavailableMessage(res.status) }); return; }
        setLoad({ state: 'ready', data: (await res.json()) as BusinessDashboard });
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setLoad({ state: 'error', message: 'Network error. Check your connection and retry.' });
      }
    })();
    return () => ctl.abort();
  }, [allowed, days, attempt]);

  if (roleLoading) return <p role="status">Checking access…</p>;
  if (!allowed) {
    return <section aria-labelledby="biz-title"><h2 id="biz-title">Business dashboard</h2>
      <DataCoverageNotice message="Business metrics are available to staff accounts only." /></section>;
  }
  const d = load.state === 'ready' ? load.data : null;
  const templateColumns: Column<DashboardTemplate>[] = [
    { key: 'name', header: 'Template', rowHeader: true, dataLabel: true },
    { key: 'sent', header: 'Sent', align: 'end', dataLabel: true, render: t => formatCount(t.sent) },
    { key: 'deliveryRate', header: 'Delivered', align: 'end', dataLabel: true, render: t => formatPercent(t.deliveryRate) },
    { key: 'readRate', header: 'Read', align: 'end', dataLabel: true, render: t => formatPercent(t.readRate) },
    { key: 'failed', header: 'Failed', align: 'end', dataLabel: true, render: t => formatCount(t.failed) },
  ];
  const healthColumns: Column<DashboardCheck>[] = [
    { key: 'label', header: 'Check', rowHeader: true, dataLabel: true },
    { key: 'status', header: 'Status', dataLabel: true, render: c => <StatusBadge tone={statusTone(c.status)}>{statusLabel(c.status)}</StatusBadge> },
    { key: 'summary', header: 'Detail', dataLabel: true },
  ];

  return (
    <section className="biz" aria-labelledby="biz-title" aria-busy={load.state === 'loading'}>
      <h2 id="biz-title" className="biz-title">Business dashboard</h2>
      <div role="group" aria-label="Date range" className="biz-range">
        {DASHBOARD_RANGES.map(r => (
          <Button key={r.days} size="sm" glyph={false} variant={days === r.days ? 'primary' : 'secondary'} aria-pressed={days === r.days}
            disabled={load.state === 'loading'} onClick={() => { setLoad({ state: 'loading' }); setDays(r.days); }}>{r.label}</Button>
        ))}
      </div>
      {load.state === 'loading' && <p role="status">Loading business metrics…</p>}
      {load.state === 'error' && (
        <div role="alert"><p>{load.message}</p><Button size="sm" onClick={() => { setLoad({ state: 'loading' }); setAttempt(n => n + 1); }}>Retry</Button></div>
      )}
      {d && (
        <>
          {isQuiet(d) && <DataCoverageNotice label="No activity" message="No payments or WhatsApp messages were recorded in this period." />}
          <h3 className="biz-sub">Revenue</h3>
          <WorkspaceMetricGrid ariaLabel="Revenue" metrics={[
            { label: 'Captured revenue', value: formatInr(d.revenue.grossPaise), detail: `${formatCount(d.revenue.capturedCount)} captured payments` },
            { label: 'Refunds', value: formatInr(d.revenue.refundPaise), detail: `${formatCount(d.revenue.refundCount)} refunds (from webhooks)` },
            { label: 'Net revenue', value: formatInr(d.revenue.netPaise) },
            { label: 'Orders', value: formatCount(d.revenue.ordersCount), detail: 'Created after a captured payment' },
            { label: 'Average order value', value: formatInr(d.revenue.aovPaise) },
            { label: 'Payment success rate', value: formatPercent(d.revenue.successRate), detail: `${formatCount(d.revenue.paidAttempts)} paid of ${formatCount(d.revenue.attempts)} attempts` },
          ]} />
          <h3 className="biz-sub">WhatsApp</h3>
          <WorkspaceMetricGrid ariaLabel="WhatsApp" metrics={[
            { label: 'Conversations', value: formatCount(d.whatsapp.conversations), detail: `${formatCount(d.whatsapp.inbound)} received` },
            { label: 'Messages sent', value: formatCount(d.whatsapp.outbound) },
            { label: 'Delivery rate', value: formatPercent(d.whatsapp.deliveryRate), detail: `${formatCount(d.whatsapp.failed)} failed` },
            { label: 'Read rate', value: formatPercent(d.whatsapp.readRate), detail: 'Lower bound: needs read receipts on' },
          ]} />
          <Table<DashboardTemplate> ariaLabel="Template performance" caption="Template performance" keyField="name" columns={templateColumns}
            data={d.whatsapp.templates} emptyMessage="No template messages were sent in this period." />
          <h3 className="biz-sub">Spend</h3>
          <WorkspaceMetricGrid ariaLabel="Spend" metrics={[
            { label: 'AI spend today', value: d.spend.ai?.spent == null ? '—' : formatUsd(d.spend.ai.spent), detail: spendDetail(d.spend.ai, 'Not available until the monitor has run') },
            { label: 'Cloud spend this month', value: d.spend.cloud?.spent == null ? '—' : formatUsd(d.spend.cloud.spent), detail: spendDetail(d.spend.cloud, 'Not available until the monitor has run') },
          ]} />
          <h3 className="biz-sub">Provider and platform health</h3>
          {d.providerHealth.available
            ? <p className="biz-meta">Last checked {formatWhen(d.providerHealth.checkedAt)}{d.providerHealth.stale ? '. This is older than expected, so the monitor may not be running.' : '.'}</p>
            : <DataCoverageNotice label="No health data" message="The monitor has not recorded a run yet." />}
          <Table<DashboardCheck> ariaLabel="Provider and platform health" caption="Provider and platform health" keyField="id" columns={healthColumns}
            data={d.providerHealth.checks} emptyMessage="No checks recorded." />
          <h3 className="biz-sub">Data quality</h3>
          {d.coverage.missing.length > 0 && <DataCoverageNotice label="Missing" message={`Could not read: ${d.coverage.missing.join(', ')}. Figures that depend on them show a dash.`} />}
          {d.coverage.truncated.length > 0 && <DataCoverageNotice label="Partial" message={`Read limit reached for: ${d.coverage.truncated.join(', ')}. Figures are lower bounds.`} />}
          <ul className="biz-notes">{d.coverage.notes.map(n => <li key={n}>{n}</li>)}</ul>
          <p className="biz-meta">Generated {formatWhen(d.generatedAt)}.</p>
        </>
      )}
      <style jsx>{`
        .biz{ margin-top:32px; min-width:0; }
        .biz-title{ margin:0 0 12px; font-size:20px; letter-spacing:-0.3px; }
        .biz-sub{ margin:24px 0 8px; font-size:15px; }
        .biz-range{ display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px; }
        .biz-meta{ margin:4px 0 12px; font-size:13px; color:var(--text-muted,#6b7280); }
        .biz-notes{ margin:8px 0; padding-inline-start:18px; font-size:13px; color:var(--text-muted,#6b7280); }
      `}</style>
    </section>
  );
}
