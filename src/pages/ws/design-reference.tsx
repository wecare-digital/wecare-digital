/**
 * Canonical WS reference. Reuse the existing provider-free gallery; never nest the
 * legacy WorkspaceShell here. Staff role resolution must finish before mounting it.
 */
import React from 'react';
import dynamic from 'next/dynamic';
import SEO from '../../components/SEO';
import WsShell from '../../components/ws/WsShell';
import { useUserRole } from '../../hooks/useUserRole';

const DesignReference = dynamic(() => import('../../components/workspace/platform/DesignReference'), { ssr: false });

export default function WsDesignReference({ signOut, user }: { signOut?: () => void; user?: unknown }) {
  const { role, loading } = useUserRole();
  const permitted = role === 'Admin' || role === 'Operator' || role === 'Viewer';
  return (
    <>
      <SEO title="Design Reference" description="WECARE.DIGITAL staff design reference." noindex />
      <WsShell active="settings" user={user} signOut={signOut}>
        {loading ? <p role="status">Checking access…</p> : permitted
          ? <DesignReference embedded />
          : <p role="alert">Access restricted to staff.</p>}
      </WsShell>
    </>
  );
}
