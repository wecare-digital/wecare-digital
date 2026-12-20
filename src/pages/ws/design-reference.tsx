/** Resolve staff access before mounting the provider-free WS reference. */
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
          ? <>
            <section aria-labelledby="ws-light-evidence-title" style={{background:"var(--surface)",color:"var(--text-primary)",border:"1px solid var(--border)",borderRadius:12,padding:16,marginBottom:16}}>
              <h2>Navigation and reading sizes</h2>
              <p>Use src/styles/tokens.css and its generated design-tokens.generated.ts mirror. Header uses <strong style={{fontSize:'var(--public-menu-row-size)'}}>Destination</strong> for a menu row and <span style={{fontSize:'var(--public-menu-description-size)'}}>Browse guides</span> for supporting text. Keep WsNotionTheme controls compact.</p>
              <p>Tab moves between controls. Enter follows a link. Space or Enter toggles a disclosure. Escape clears menu search first, then closes the menu and returns focus.</p>
              <h2 id="ws-light-evidence-title">Light-surface verification</h2>
              <p>White, neutral and tonal lime surfaces; forest green for text, icons and focus. Use semantic status colors, not dark filled panels.</p>
              <p>Production sample on 19 December 2026: 39 public page loads, 19,955 visible-sized elements checked, zero flagged large dark computed backgrounds. Coverage: 38 of 39 registered public paths plus Checkout; authenticated Orders excluded. First 13 checks followed Amplify build 1722 (ce69b661); extended checks occurred during the next rollout.</p>
              <p>Scope: sampled solid backgrounds only. Authenticated components, alternate states, gradients, images, contrast, viewport and assistive technology coverage remain pending.</p>
            </section>
            <DesignReference embedded />
          </>
          : <p role="alert">Access restricted to staff.</p>}
      </WsShell>
    </>
  );
}
