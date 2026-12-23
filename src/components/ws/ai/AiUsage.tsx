import { useMemo } from 'react';
import StatusBadge from '../../ui/StatusBadge';
import Table, { type Column } from '../../ui/Table';
import { formatMicroUsd, normalizeBudget, normalizeUsage, type BudgetRow, type UsageModelRow } from '../../../lib/wsAiAccess';
import { ErrorNotice, useToolData } from './aiApi';
const usd = (n: number) => formatMicroUsd(n);
const BUDGET_TEXT: Record<BudgetRow['state'], string> = { ok: 'Within limit', near: 'Close to the limit', over: 'Limit reached', no_limit: 'No limit configured' };
/** Usage and budget panel: ws.ai_usage_summary and ws.ai_budget_status, each with its own loading and error state. */
export default function AiUsage() {
  const [usage, reloadUsage] = useToolData<unknown>('ws.ai_usage_summary', { limit: 500 });
  const [budget, reloadBudget] = useToolData<unknown>('ws.ai_budget_status');
  const u = useMemo(() => normalizeUsage(usage.state === 'ready' ? usage.data : null), [usage]);
  const b = useMemo(() => normalizeBudget(budget.state === 'ready' ? budget.data : null), [budget]);
  const usageCols: Column<UsageModelRow>[] = [
    { key: 'model', header: 'Model', rowHeader: true }, { key: 'calls', header: 'Calls' },
    { key: 'costMicroUsd', header: 'Cost', render: r => usd(r.costMicroUsd) },
  ];
  const budgetCols: Column<BudgetRow>[] = [
    { key: 'label', header: 'Period', rowHeader: true },
    { key: 'spentMicroUsd', header: 'Spent', render: r => usd(r.spentMicroUsd) },
    { key: 'limitMicroUsd', header: 'Limit', render: r => (r.limitMicroUsd === null ? 'None' : usd(r.limitMicroUsd)) },
    { key: 'percent', header: 'Used', render: r => (r.percent === null ? '' : `${r.percent}%`) },
    { key: 'state', header: 'State', render: r => <StatusBadge tone={r.state === 'over' ? 'failed' : r.state === 'near' ? 'pending' : r.state === 'ok' ? 'success' : 'neutral'}>{BUDGET_TEXT[r.state]}</StatusBadge> },
  ];
  return <div>
    <section aria-label="Budget">
      <h2>Budget</h2>
      {budget.state === 'loading' && <p role="status">Loading budget…</p>}
      {budget.state === 'error' && <ErrorNotice error={budget.error} retry={reloadBudget} />}
      {budget.state === 'ready' && <>
        <p>Spend against the limits the platform enforces. Amounts are estimates in US dollars.</p>
        <Table<BudgetRow> ariaLabel="AI budget" caption="AI budget" keyField="id" columns={budgetCols} data={b} emptyMessage="No budget data returned." />
      </>}
    </section>
    <section aria-label="Usage">
      <h2>Usage</h2>
      {usage.state === 'loading' && <p role="status">Loading usage…</p>}
      {usage.state === 'error' && <ErrorNotice error={usage.error} retry={reloadUsage} />}
      {usage.state === 'ready' && <>
        <p>{u.sampled} recent AI calls for {u.scope}, total {usd(u.totalCostMicroUsd)}. This is a sample, not a full ledger. A model without a configured price cannot be called.</p>
        <Table<UsageModelRow> ariaLabel="AI usage by model" caption="AI usage by model" keyField="model" columns={usageCols} data={u.rows} emptyMessage="No AI calls recorded yet." />
      </>}
    </section>
  </div>;
}
