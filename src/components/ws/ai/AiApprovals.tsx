import { useState } from 'react';
import Button from '../../ui/Button';
import Table, { type Column } from '../../ui/Table';
import { useConfirm } from '../../../contexts/ConfirmContext';
import { approvalStatusLabel, isStepUpRequired, type ApprovalRow } from '../../../lib/wsAiAccess';
import { Status, postJson, useLoad } from './aiApi';
/** The arguments as plain text in a <pre>. React escapes it; never inject it as HTML. */
function ArgsView({ text }: { text?: string }) {
  return <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '12rem', overflow: 'auto', margin: 0 }}>{text || 'Not recorded for this request.'}</pre>;
}
/** Approval inbox. Mounted in Settings (administrators decide) and in the AI Workspace (requesters follow their own requests).
 *  The buttons are a convenience: the API re-checks role, MFA, the approver list and requester != approver on every decision. */
export default function AiApprovals() {
  const [res, reload] = useLoad<{ approvals: ApprovalRow[] }>('/ws-ai/approvals');
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const decide = async (row: ApprovalRow, decision: 'approve' | 'reject') => {
    if (decision === 'approve' && !(await confirm({
      title: 'Approve this request?',
      message: <div>
        <p>Approve {row.tool} for {row.requester}? Resources: {row.resources.join(', ') || 'none named'}. The approval covers exactly the arguments that were requested, once, until it expires.</p>
        <p>Arguments (sensitive values are masked):</p>
        <ArgsView text={row.argsView} />
      </div>,
    }))) return;
    setBusy(row.id); setMessage('');
    try {
      const r = await postJson('/ws-ai/approvals/decide', { approvalId: row.id, decision });
      setMessage(r.ok ? `Request ${decision === 'approve' ? 'approved' : 'rejected'}.`
        : isStepUpRequired(r.body.error) ? 'Your sign-in is too old to decide approvals. Sign out, sign in again (with your second factor), then retry.'
        : `${r.body.message || 'The decision was refused.'} (${r.body.error ?? r.status})`);
      reload();
    } catch { setMessage('Network error. The decision was not confirmed; reload to see the current state.'); }
    finally { setBusy(null); }
  };
  const columns: Column<ApprovalRow>[] = [
    { key: 'tool', header: 'Tool', rowHeader: true },
    { key: 'requester', header: 'Requested by', render: r => (r.mine ? `${r.requester} (you)` : r.requester) },
    { key: 'resources', header: 'Resources', render: r => r.resources.join(', ') || 'none named' },
    { key: 'argsView', header: 'Arguments', render: r => <ArgsView text={r.argsView} /> },
    { key: 'risk', header: 'Risk' },
    { key: 'status', header: 'Status', render: r => approvalStatusLabel(r.status) },
    { key: 'expiresAt', header: 'Expires', render: r => new Date(r.expiresAt * 1000).toLocaleString() },
    { key: 'id', header: 'Action', render: r => r.canDecide
      ? <span><Button size="sm" variant="primary" loading={busy === r.id} onClick={() => void decide(r, 'approve')}>Approve</Button>{' '}
          <Button size="sm" disabled={busy === r.id} onClick={() => void decide(r, 'reject')}>Reject</Button></span>
      : r.mine && r.status === 'pending' ? 'Waiting for another administrator' : '' },
  ];
  return <section aria-label="AI approvals">
    <p>State-changing AI Workspace tools never run on first request. Another administrator with MFA must approve the exact request, and the approval works once. Nobody can approve their own request, and an AI model cannot approve anything.</p>
    <Status load={res} retry={reload}>
      {message && <p role="status">{message}</p>}
      <Table<ApprovalRow> ariaLabel="Approval requests" caption="Approval requests" keyField="id" columns={columns}
        data={res.state === 'ready' ? res.data.approvals : []} emptyMessage="No approval requests." />
      <Button size="sm" onClick={reload}>Refresh</Button>
    </Status>
  </section>;
}
