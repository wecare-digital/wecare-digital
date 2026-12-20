/** Canonical WS Inbox. The existing rich editor is mounted only on explicit
 * staff selection; the lightweight Inbox and its exact CRM links remain intact. */
import React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/router';
import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import InboxView from '../../../components/ws/inbox/InboxView';
import { useUserRole } from '../../../hooks/useUserRole';
import { canUseFullWsEditor, shouldShowFullWsEditor } from '../../../lib/wsInboxEditorMode';

import {shouldShowWsTasks} from '../../../lib/wsTaskView';
const Tasks = dynamic(() => import('../../../panels/workspace/task'), {ssr:false});
const FullInbox = dynamic(() => import('../../../panels/workspace/engage/inbox'), { ssr: false });

interface PageProps { signOut?: () => void; user?: any; }

const WsInbox: React.FC<PageProps> = ({ signOut, user }) => {
  const router = useRouter();
  const { role, loading } = useUserRole();
  const canUseEditor = canUseFullWsEditor(role, loading);
  // A rich-editor session starts with a deliberate recipient selection. Exact
  // contact links never silently fall back to a different editor or recipient.
  const showTasks = shouldShowWsTasks(role, loading, router.isReady, router.query);
  const showEditor = shouldShowFullWsEditor(role, loading, router.isReady, router.query);

  return (
    <>
      <SEO title="Inbox" description="WECARE workspace inbox." noindex />
      <WsShell active="inbox" user={user} signOut={signOut}>
        {canUseEditor && <nav aria-label="Inbox mode" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBlockEnd: 16 }}>
          <Link href="/ws/inbox" aria-current={!showEditor && !showTasks ? 'page' : undefined}>Conversations</Link>
          <Link href="/ws/inbox?editor=full" aria-current={showEditor ? 'page' : undefined}>Full message editor</Link>
          <Link href="/ws/inbox?view=tasks" aria-current={showTasks ? 'page' : undefined}>Tasks</Link>
        </nav>}
        {showTasks ? <Tasks wsMode /> : showEditor ? <FullInbox user={user} embedded channel="whatsapp" /> : <InboxView />}
      </WsShell>
    </>
  );
};

export default WsInbox;
