/**
 * Legacy authenticated Workspace shell (not mounted by current /ws pages).
 *
 * Authentication stays in AuthShell/_app. This component owns authenticated chrome only:
 * Header -> Workspace actions -> operational content -> PublicShare -> Footer.
 * SupportWidget and FloatingAgent remain globally mounted once in _app.
 */
import React, { ReactNode, createContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Header from './Header';
import useOverlay from '../hooks/useOverlay';
import useMainContentShortcut from '../hooks/useMainContentShortcut';
import { ActionFeedbackSlot } from '../contexts/ActionFeedbackSlot';
import Footer from './Footer';
import PublicShare from './PublicShare';
import ErrorBoundary from './ErrorBoundary';
import SearchModal from './SearchModal';
import PushOptIn from './PushOptIn';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useUserRole, isPartnerAllowed } from '../hooks/useUserRole';
import { Breadcrumbs, KeyboardShortcuts, useKeyboardShortcutsModal } from './ui';
import Button from './ui/Button';

export const WorkspaceShellContext = createContext( false );

interface WorkspaceShellProps {
  children: ReactNode;
  user?: any;
  onSignOut?: () => void;
  showBreadcrumbs?: boolean;
}

const SearchGlyph = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>
  </svg>
);

const TasksGlyph = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.4 1.4L7 5.1M3.5 12l1.4 1.4L7 11.1M3.5 18l1.4 1.4L7 17.1"/>
  </svg>
);

const PersonGlyph = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <circle cx="12" cy="8" r="3.5"/><path d="M4.5 21c.8-4.1 3.3-6.2 7.5-6.2s6.7 2.1 7.5 6.2"/>
  </svg>
);

const HomeGlyph = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="m3 11 9-7 9 7"/><path d="M5.5 10v10h13V10"/><path d="M9.5 20v-6h5v6"/>
  </svg>
);

const WorkspaceShell: React.FC<WorkspaceShellProps> = ( { children, user, onSignOut, showBreadcrumbs = false } ) => {
  const router = useRouter();
  const { isPartner, loading: roleLoading } = useUserRole();
  const [ searchOpen, setSearchOpen ] = useState( false );
  const [ profileOpen, setProfileOpen ] = useState( false );
  const profileTrigger = useRef<HTMLButtonElement>( null );
  const profilePanel = useRef<HTMLElement>( null );
  const closeProfile = () => { setProfileOpen( false ); profileTrigger.current?.focus(); };
  const openSearch = () => { setProfileOpen( false ); setSearchOpen( true ); };
  const currentPath = router.pathname.replace( /\/+$/, '' );
  const shortcutsModal = useKeyboardShortcutsModal();

  useEffect( () => {
    if ( !roleLoading && isPartner && !isPartnerAllowed( router.pathname ) ) {
      void router.replace( '/ws/account/' );
    }
  }, [ roleLoading, isPartner, router ] );

  // Escape, route dismissal and focus return for the Profile menu come from the shared overlay
  // stack, so it no longer keeps its own document keydown listener. A Modal or Popover opened
  // above it receives Escape first.
  useOverlay( profileOpen, {
    kind: 'menu',
    element: () => profilePanel.current,
    onDismiss: () => setProfileOpen( false ),
    restoreFocusTo: () => profileTrigger.current,
    routeScope: 'any',
  } );
  useKeyboardShortcuts( [
    { key: 'k', ctrl: true, action: openSearch, description: 'Open search' },
    { key: '/', action: openSearch, description: 'Open search' },
  ] );

  useMainContentShortcut();
  const loginId = user?.signInDetails?.loginId || user?.email || '';
  const role = user?.role || 'Operator';

  return (
    <WorkspaceShellContext.Provider value={ true }>
      <div className="layout workspace-shell">
        <Header />

        <div className="workspace-action-band">
          <nav className="workspace-action-inner" aria-label="Workspace actions">
            <Link href="/ws" prefetch={ false } className="workspace-action"
              aria-current={ currentPath === '/ws' ? 'page' : undefined } aria-label="Workspace home">
              <HomeGlyph /><span>Workspace</span>
            </Link>
            <Button data-wcs="components-workspaceshell" variant="ghost" glyph={ false } className="workspace-action workspace-search"
              onClick={ openSearch } aria-label="Search workspace">
              <SearchGlyph /><span>Search</span><kbd>⌘K</kbd>
            </Button>
            <Link href="/ws/operations/task" prefetch={ false } className="workspace-action"
              aria-current={ currentPath === '/ws/operations/task' ? 'page' : undefined }>
              <TasksGlyph /><span>Tasks</span>
            </Link>
            <div className="workspace-profile-wrap">
              <Button data-wcs="components-workspaceshell" variant={ profileOpen ? 'primary' : 'ghost' } glyph={ false } ref={ profileTrigger } className={ `workspace-action ${profileOpen ? 'active' : ''}` }
                aria-label="Profile" aria-expanded={ profileOpen } aria-controls={ profileOpen ? 'workspace-profile-panel' : undefined }
                onClick={ () => setProfileOpen( value => !value ) }>
                <PersonGlyph /><span>Profile</span>
              </Button>
              { profileOpen && (
                <>
                  <Button data-wcs="components-workspaceshell" variant="bare" tabIndex={ -1 } className="profile-scrim" aria-label="Close profile"
                    onClick={ closeProfile } />
                  <section id="workspace-profile-panel" ref={ profilePanel } className="profile-menu" aria-label="Profile menu">
                    <div className="profile-identity" data-wc-no-translate="true">
                      <strong>{ role }</strong>
                      { loginId && <span>{ loginId }</span> }
                    </div>
                    <PushOptIn />
                    { onSignOut && (
                      <Button data-wcs="components-workspaceshell" variant="ghost" size="sm" className="profile-signout" onClick={ onSignOut }>
                        Sign out
                      </Button>
                    ) }
                  </section>
                </>
              ) }
            </div>
          </nav>
        </div>

        <main id="main-content" tabIndex={ -1 } className="main-content workspace-main" data-wc-no-translate="true">
          <div className="workspace-content-frame">
            { showBreadcrumbs && <Breadcrumbs /> }
            <div className="inner-content-container"><ActionFeedbackSlot />{ children }</div>
          </div>
        </main>

        <div className="workspace-public-share"><ErrorBoundary fallback={ null }><PublicShare /></ErrorBoundary></div>
        <Footer />

        <SearchModal isOpen={ searchOpen } onClose={ () => setSearchOpen( false ) } />
        <KeyboardShortcuts isOpen={ shortcutsModal.isOpen } onClose={ shortcutsModal.close } />

        <style jsx>{`
          .workspace-shell{
            display:block;
            min-height:100vh;
            min-height:100dvh;
            min-width:0;
            overflow-x:hidden;
            overflow-x:clip;
            background:var(--public-bg,#fff);
            color:var(--public-text,#111);
            font-family:var(--font-sans,Inter,system-ui,sans-serif);
          }
          .workspace-action-band{
            width:100%;
            padding-top:108px;
            background:#fff;
            border-bottom:1px solid var(--public-hairline,#e5e7eb);
            box-sizing:border-box;
          }
          .workspace-action-inner{
            width:min(100%,var(--public-content-max,1300px));
            min-width:0;
            margin:0 auto;
            padding:12px var(--public-page-gutter,24px);
            box-sizing:border-box;
            display:flex;
            align-items:center;
            justify-content:flex-end;
            gap:8px;
            flex-wrap:wrap;
          }
          .workspace-action{
            display:inline-flex;
            align-items:center;
            justify-content:center;
            gap:8px;
            min-width:0;
            min-height:44px;
            box-sizing:border-box;
            text-decoration:none;
            padding:9px 14px;
            border:1px solid var(--public-hairline,#e5e7eb);
            border-radius:12px;
            background:#fff;
            color:var(--public-brand-green,#1a1a1a);
            font:600 var(--public-menu-row-size)/1.2 var(--font-sans,Inter,system-ui,sans-serif);
            cursor:pointer;
            -webkit-tap-highlight-color:transparent;
          } :global([data-wcs="components-workspaceshell"].workspace-action){
            display:inline-flex;
            align-items:center;
            justify-content:center;
            gap:8px;
            min-width:0;
            min-height:44px;
            box-sizing:border-box;
            text-decoration:none;
            padding:9px 14px;
            border:1px solid var(--public-hairline,#e5e7eb);
            border-radius:12px;
            background:#fff;
            color:var(--public-brand-green,#1a1a1a);
            font:600 var(--public-menu-row-size)/1.2 var(--font-sans,Inter,system-ui,sans-serif);
            cursor:pointer;
            -webkit-tap-highlight-color:transparent;
          }
          .workspace-action[aria-current=page]{background:var(--public-brand-lime,#d1f470);border-color:var(--public-brand-green,#1a1a1a)} :global([data-wcs="components-workspaceshell"].workspace-action[aria-current=page]){background:var(--public-brand-lime,#d1f470);border-color:var(--public-brand-green,#1a1a1a)}
          .workspace-action:hover,.workspace-action.active{
            border-color:var(--public-brand-lime,#d1f470);
            background:#f8faf3;
          } :global([data-wcs="components-workspaceshell"].workspace-action:hover), :global([data-wcs="components-workspaceshell"].workspace-action.active){
            border-color:var(--public-brand-lime,#d1f470);
            background:#f8faf3;
          }
          .workspace-action:focus-visible,.profile-signout:focus-visible{
            outline:2px solid var(--public-brand-green,#1a1a1a);
            outline-offset:2px;
          } :global([data-wcs="components-workspaceshell"].workspace-action:focus-visible), :global([data-wcs="components-workspaceshell"].profile-signout:focus-visible){
            outline:2px solid var(--public-brand-green,#1a1a1a);
            outline-offset:2px;
          }
          .workspace-search{min-width:min(280px,32vw);justify-content:flex-start} :global([data-wcs="components-workspaceshell"].workspace-search){min-width:min(280px,32vw);justify-content:flex-start}
          .workspace-search kbd{
            margin-inline-start:auto;
            padding:2px 6px;
            border:1px solid var(--public-hairline,#e5e7eb);
            border-radius:6px;
            background:#f8faf9;
            color:var(--public-muted,#667085);
            font:inherit;
            font-size:11px;
          } :global([data-wcs="components-workspaceshell"].workspace-search) kbd{
            margin-inline-start:auto;
            padding:2px 6px;
            border:1px solid var(--public-hairline,#e5e7eb);
            border-radius:6px;
            background:#f8faf9;
            color:var(--public-muted,#667085);
            font:inherit;
            font-size:11px;
          }
          .workspace-profile-wrap{position:relative;display:inline-flex;min-width:0}
          .profile-scrim{position:fixed;inset:0;z-index:var(--z-menu-scrim,1190);border:0;background:transparent;cursor:default} :global([data-wcs="components-workspaceshell"].profile-scrim){position:fixed;inset:0;z-index:var(--z-menu-scrim,1190);border:0;background:transparent;cursor:default}
          .profile-menu{
            position:absolute;
            z-index:var(--z-menu,1200);
            top:calc(100% + 8px);
            inset-inline-end:0;
            width:min(300px,calc(100vw - 32px));
            max-height:min(70vh,520px);
            max-height:min(70dvh,520px);
            overflow:auto;
            overscroll-behavior:contain;
            border:1px solid var(--public-hairline,#e5e7eb);
            border-radius:16px;
            background:#fff;
            box-shadow:0 14px 38px rgba(0,0,0,.12);
          }
          .profile-identity{display:flex;flex-direction:column;gap:4px;padding:16px;min-width:0}
          .profile-identity strong{font-size:var(--public-menu-row-size);color:var(--public-text,#111);overflow-wrap:anywhere}
          .profile-identity span{font-size:var(--public-menu-description-size);color:var(--public-muted,#667085);overflow-wrap:anywhere}
          .profile-signout{
            width:100%;
            padding:12px 16px;
            border:0;
            border-top:1px solid var(--public-hairline,#e5e7eb);
            background:#fff;
            color:var(--public-text,#111);
            font:600 var(--public-menu-row-size)/1.3 var(--font-sans,Inter,system-ui,sans-serif);
            text-align:start;
            cursor:pointer;
          } :global([data-wcs="components-workspaceshell"].profile-signout){
            width:100%;
            padding:12px 16px;
            border:0;
            border-top:1px solid var(--public-hairline,#e5e7eb);
            background:#fff;
            color:var(--public-text,#111);
            font:600 var(--public-menu-row-size)/1.3 var(--font-sans,Inter,system-ui,sans-serif);
            text-align:start;
            cursor:pointer;
          }
          .profile-signout:hover{background:#f8faf3} :global([data-wcs="components-workspaceshell"].profile-signout:hover){background:#f8faf3}

          .workspace-main{
            width:100%;
            max-width:none;
            min-width:0;
            min-height:calc(100vh - 108px);
            min-height:calc(100dvh - 108px);
            margin:0;
            padding:0;
            overflow-x:hidden;
            overflow-x:clip;
            background:#fff;
            box-sizing:border-box;
          }
          .workspace-content-frame{
            width:min(100%,var(--public-content-max,1300px));
            min-width:0;
            margin:0 auto;
            padding:var(--public-section-gap,96px) var(--public-page-gutter,24px);
            box-sizing:border-box;
            overflow-x:hidden;
            overflow-x:clip;
          }
          .workspace-shell :global(.inner-content-container){
            width:100%;
            min-width:0;
            max-width:none;
            margin:0;
            padding:0;
            border:0;
            border-radius:0;
            overflow:visible;
            background:transparent;
            box-sizing:border-box;
          }
          .workspace-main :global(.page-shell),
          .workspace-main :global(.ps-content),
          .workspace-main :global(section),
          .workspace-main :global(article),
          .workspace-main :global(form),
          .workspace-main :global(.card),
          .workspace-main :global(.panel){
            min-width:0;
            max-width:100%;
            box-sizing:border-box;
          }
          .workspace-main :global(img),
          .workspace-main :global(video),
          .workspace-main :global(canvas){
            max-width:100%;
            height:auto;
          }
          .workspace-main :global(input),
          .workspace-main :global(select),
          .workspace-main :global(textarea){
            max-width:100%;
            box-sizing:border-box;
          }
          .workspace-public-share{
            width:min(100%,var(--public-content-max,1300px));
            min-width:0;
            margin:0 auto;
            padding:8px var(--public-page-gutter,24px) 48px;
            overflow-x:hidden;
            overflow-x:clip;
            box-sizing:border-box;
          }

          @media(max-width:767px){
            .workspace-action-band{padding-top:96px}
            .workspace-action-inner{
              padding:
                10px max(var(--public-mobile-page-gutter,16px),var(--safe-right,0px))
                10px max(var(--public-mobile-page-gutter,16px),var(--safe-left,0px));
              justify-content:flex-start;
              flex-wrap:nowrap;
              overflow-x:auto;
              overscroll-behavior-inline:contain;
              scrollbar-width:none;
              -webkit-overflow-scrolling:touch;
            }
            .workspace-action-inner::-webkit-scrollbar{display:none}
            .workspace-action{flex:0 0 auto} :global([data-wcs="components-workspaceshell"].workspace-action){flex:0 0 auto}
            .workspace-search{min-width:0} :global([data-wcs="components-workspaceshell"].workspace-search){min-width:0}
            .workspace-search kbd{display:none} :global([data-wcs="components-workspaceshell"].workspace-search) kbd{display:none}
            .workspace-content-frame{
              padding:
                var(--public-mobile-hero-top,48px)
                max(var(--public-mobile-page-gutter,16px),var(--safe-right,0px))
                calc(var(--public-mobile-section-gap,64px) + var(--safe-bottom,0px))
                max(var(--public-mobile-page-gutter,16px),var(--safe-left,0px));
            }
            .workspace-main{
              min-height:calc(100vh - 96px);
              min-height:calc(100dvh - 96px);
            }
            .workspace-public-share{
              padding-inline:
                max(var(--public-mobile-page-gutter,16px),var(--safe-left,0px))
                max(var(--public-mobile-page-gutter,16px),var(--safe-right,0px));
              padding-bottom:calc(40px + var(--safe-bottom,0px));
            }
            .profile-menu{
              position:fixed;
              top:auto;
              right:max(var(--public-mobile-page-gutter,16px),var(--safe-right,0px));
              bottom:max(16px,var(--safe-bottom,0px));
              left:max(var(--public-mobile-page-gutter,16px),var(--safe-left,0px));
              width:auto;
              max-height:min(70vh,520px);
              max-height:min(70dvh,520px);
            }
            .workspace-main :global(input:not([type="checkbox"]):not([type="radio"])),
            .workspace-main :global(select),
            .workspace-main :global(textarea){
              font-size:max(16px,1em);
            }
          }
          @media(max-width:399px){
            .workspace-action-inner{gap:6px}
            .workspace-action{padding:8px 10px} :global([data-wcs="components-workspaceshell"].workspace-action){padding:8px 10px}
          }
          @media(max-width:279px){
            .workspace-action-inner{flex-wrap:wrap;overflow-x:visible}
            .workspace-action{max-width:100%;white-space:normal} :global([data-wcs="components-workspaceshell"].workspace-action){max-width:100%;white-space:normal}
            .workspace-content-frame{
              padding-inline:
                max(8px,var(--safe-left,0px))
                max(8px,var(--safe-right,0px));
            }
          }
          @media(prefers-reduced-motion:reduce){
            .workspace-action,.profile-signout{transition:none} :global([data-wcs="components-workspaceshell"].workspace-action), :global([data-wcs="components-workspaceshell"].profile-signout){transition:none}
            .workspace-action-inner{scroll-behavior:auto}
          }
          @media(forced-colors:active){
            .workspace-action,.profile-menu,.profile-signout{border-color:CanvasText} :global([data-wcs="components-workspaceshell"].workspace-action), :global([data-wcs="components-workspaceshell"].profile-signout){border-color:CanvasText}
          }
        `}</style>
      </div>
    </WorkspaceShellContext.Provider>
  );
};

export default WorkspaceShell;
