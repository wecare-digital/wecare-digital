/** Pure helpers for the /ws Home business dashboard. The API (GET /wa-business/ops-dashboard) is the real gate. */
export type DashboardRole = 'Admin' | 'Operator' | 'Viewer';
export const DASHBOARD_RANGES = [
  { days: 1, label: 'Last 24 hours' },
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
] as const;
export type CheckStatus = 'ok' | 'warn' | 'critical' | 'unknown';

export interface DashboardTemplate { name: string; sent: number; delivered: number; read: number; failed: number; deliveryRate: number | null; readRate: number | null }
export interface DashboardCheck { id: string; label: string; status: CheckStatus; summary: string; since: number | null }
export interface SpendFigure { spent: number | null; limit: number | null; usedPct: number | null; unit: string; forecast: number | null }
export interface BusinessDashboard {
  generatedAt: number;
  range: { days: number; start: number; end: number };
  revenue: {
    capturedCount: number | null; grossPaise: number | null; refundCount: number | null; refundPaise: number | null; netPaise: number | null;
    aovPaise: number | null; ordersCount: number | null; attempts: number | null; paidAttempts: number | null; notPaidAttempts: number | null; successRate: number | null;
  };
  whatsapp: {
    conversations: number | null; inbound: number | null; outbound: number | null; delivered: number | null; read: number | null; failed: number | null;
    deliveryRate: number | null; readRate: number | null; templates: DashboardTemplate[];
  };
  providerHealth: { available: boolean; checkedAt: number | null; stale: boolean | null; checks: DashboardCheck[] };
  spend: { ai: SpendFigure | null; cloud: SpendFigure | null };
  coverage: { truncated: string[]; missing: string[]; notes: string[] };
}

/** UI hint only. Partner, unknown and loading never see the section; the server refuses them too. */
export function canViewBusinessDashboard(role: string, loading: boolean): role is DashboardRole {
  return !loading && (role === 'Admin' || role === 'Operator' || role === 'Viewer');
}

export function resolveRangeDays(raw: unknown): number {
  const n = Number(raw);
  return DASHBOARD_RANGES.some(r => r.days === n) ? n : 7;
}

/** Whole rupees with Indian digit grouping and two decimals. Missing data is a dash, never zero. */
export function formatInr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return '—';
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.trunc(abs / 100).toString();
  const cents = (abs % 100).toString().padStart(2, '0');
  let grouped = rupees;
  if (rupees.length > 3) {
    const tail = rupees.slice(-3);
    const head = rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${head},${tail}`;
  }
  return `${sign}₹${grouped}.${cents}`;
}

export function formatPercent(rate: number | null | undefined): string {
  return rate === null || rate === undefined || !Number.isFinite(rate) ? '—' : `${Math.round(rate * 1000) / 10}%`;
}

export function formatCount(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toLocaleString('en-IN');
}

export function formatUsd(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? '—' : `$${n.toFixed(2)}`;
}

export function statusLabel(status: string): string {
  return ({ ok: 'OK', warn: 'Needs attention', critical: 'Critical', unknown: 'Not verified' } as Record<string, string>)[status] ?? 'Not verified';
}

export function statusTone(status: string): 'success' | 'pending' | 'critical' | 'neutral' {
  return status === 'ok' ? 'success' : status === 'warn' ? 'pending' : status === 'critical' ? 'critical' : 'neutral';
}

export function dashboardUnavailableMessage(status: number): string {
  if (status === 401) return 'Your session has expired. Sign in again.';
  if (status === 403) return 'Business metrics are available to staff accounts only.';
  if (status === 404) return 'The business dashboard API is not deployed in this environment yet.';
  return 'The dashboard could not be loaded. Try again in a moment.';
}

/** True when nothing happened in the window, so the page can say so instead of showing a wall of zeros. */
export function isQuiet(d: BusinessDashboard): boolean {
  return !d.revenue.capturedCount && !d.revenue.attempts && !d.whatsapp.outbound && !d.whatsapp.inbound;
}

export function formatWhen(epochSeconds: number | null | undefined): string {
  return epochSeconds ? new Date(epochSeconds * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'never';
}
