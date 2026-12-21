import { scheduleRequest } from '../../../lib/scheduleRequest';
import WorkspaceSearchField from '../../../components/ui/WorkspaceSearchField';
/**
 * WhatsApp Scripts — Content library for all automated messages.
 * Configured form routes and supported responses are listed here
 * for content review, improvement, and consistency management.
 *
 * Sources: SystemConfigTable configs, hardcoded defaults in Lambda, flow trigger messages.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import MaybeLayout from '../../../components/MaybeLayout';
import { approvedFlowAssets } from '../../../lib/whatsappFlowAssets';

import Button from '../../ui/Button';
interface Props { signOut?: () => void; user?: any; embedded?: boolean; }

interface ScriptItem {
  id: string;
  category: string;
  trigger: string;
  messageType: string;
  content: string;
  phone: string;
  editable: boolean;
  configKey?: string;
}

const CATEGORIES = ['All', 'Welcome', 'Menu', 'CTA', 'Flow Trigger', 'Pay', 'CTA Link', 'System'];

const ScriptsPageBody: React.FC<Props> = () => {
  const { toast, feedback } = useInlineNotice();
  const [scripts, setScripts] = useState<ScriptItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');

  const loadScripts = useCallback(async () => {
    setLoading(true);
    const items: ScriptItem[] = [];

    // Flow trigger messages — load from SystemConfig with fallback defaults
    const flight = approvedFlowAssets.find(asset => asset.number === 1 && asset.status === 'PUBLISHED');
    const defaultFlowTriggers: Record<string, { keywords: string[]; message: { body: string; flowCta: string }; flowId: string }> = flight ? {
      flight_search: { keywords: ['flight'], message: { body: 'Search flights.', flowCta: 'Search Flights' }, flowId: flight.flowId },
    } : {};

    // Load overrides from SystemConfig
    const flowTriggers = { ...defaultFlowTriggers };
    try {
      const triggersResult = await api.getSystemConfigResult('flow_triggers_config');
      if (!triggersResult.ok) toast.error(`Saved trigger overrides are unavailable (${triggersResult.failure.message}). Showing built-in defaults only.`);
      const configTriggers = triggersResult.ok ? triggersResult.data.config : null;
      if (configTriggers && typeof configTriggers === 'object') {
        for (const [key, val] of Object.entries(configTriggers as Record<string, any>)) {
          if (val?.message?.body && flowTriggers[key]) {
            flowTriggers[key].message.body = val.message.body;
            flowTriggers[key].message.flowCta = val.message.flowCta || flowTriggers[key].message.flowCta;
          }
          if (val?.keywords && flowTriggers[key]) flowTriggers[key].keywords = val.keywords;
        }
      }
    } catch { /* use defaults */ }

    for (const [key, ft] of Object.entries(flowTriggers)) {
      items.push({
        id: `flow_${key}`,
        category: 'Flow Trigger',
        trigger: `Keywords: ${ft.keywords.slice(0, 4).join(', ')}`,
        messageType: 'Flow trigger',
        content: `Body: ${ft.message.body}\nCTA: ${ft.message.flowCta}\nFlow ID: ${ft.flowId}`,
        phone: 'Published Flight only; draft Flows are not activated',
        editable: true,
        configKey: 'flow_triggers_config',
      });
    }

    // System messages
    items.push(
      { id: 'sys_reaction', category: 'System', trigger: 'Every inbound message (except reactions)', messageType: 'Reaction', content: '👍 Auto-reaction + read receipt', phone: 'Both', editable: false },
    );

    setScripts(items);
    setLoading(false);
  },[toast]);

  useEffect(() => scheduleRequest( () => { loadScripts(); } ), [loadScripts]);

  const filtered = scripts.filter(s => {
    if (filter !== 'All' && s.category !== filter) return false;
    if (search) {
      const q = search.toLowerCase();
      return s.content.toLowerCase().includes(q) || s.trigger.toLowerCase().includes(q) || s.id.toLowerCase().includes(q);
    }
    return true;
  });

  const catColor: Record<string, string> = {
    Welcome: 'var(--lime)', Menu: '#bfdbfe', CTA: '#ddd6fe', 'Flow Trigger': '#fde68a', Pay: '#bbf7d0', 'CTA Link': '#e0e7ff', System: '#f3f4f6',
  };

  return (
    <div style={{ padding: '12px 0' }}>
      { feedback }
      <div style={{ marginBottom: 12 }}>
        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', margin: '0 0 8px' }}>
          Every automated message the bot sends. Use this to review content, check consistency, and improve copy.
        </p>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {CATEGORIES.map(c => (
            <Button variant={ filter === c ? 'primary' : 'secondary' } size="sm" key={c} onClick={() => setFilter(c)}>{c}</Button>
          ))}
          <WorkspaceSearchField label="Search scripts" value={search} onChange={setSearch} style={{marginInlineStart:"auto",width:"min(100%, 280px)"}} />
          <span style={{ fontSize: 'var(--text-xs)', color: '#9ca3af' }}>{filtered.length} scripts</span>
        </div>
      </div>

      {loading && <p style={{ color: '#9ca3af', fontSize: 'var(--text-xs)' }}>Loading...</p>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {filtered.map(s => (
          <div key={s.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, background: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ padding: '2px 6px', borderRadius: 3, fontSize: 'var(--text-xs)', fontWeight: 600, background: catColor[s.category] || '#f3f4f6' }}>{s.category}</span>
                <span style={{ fontSize: 'var(--text-xs)', color: '#9ca3af' }}>{s.messageType}</span>
              </div>
              <span style={{ fontSize: 'var(--text-xs)', color: '#9ca3af', fontFamily: 'monospace' }}>{s.id}</span>
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginBottom: 4 }}>Trigger: {s.trigger}</div>
            <pre style={{ fontSize: 'var(--text-xs)', color: 'var(--accent)', margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', lineHeight: 1.5 }}>{s.content}</pre>
            <div style={{ fontSize: 'var(--text-xs)', color: '#9ca3af', marginTop: 4 }}>Phone: {s.phone}</div>
          </div>
        ))}
      </div>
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
const ScriptsPage: React.FC<Props> = ( props ) => (
  <MaybeLayout embedded={ props.embedded } user={ ( props as AnyShellProps ).user }
    onSignOut={ ( props as AnyShellProps ).signOut }>
    <ScriptsPageBody { ...props } />
  </MaybeLayout>
);

export default ScriptsPage;
