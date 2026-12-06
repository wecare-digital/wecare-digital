/**
 * PageShell Component - WECARE.DIGITAL
 * Wraps inner pages with section header + scrollable tab bar.
 * Sits between Layout's breadcrumbs and page content.
 * Does NOT break existing pages — just wraps them.
 */

import React, { useId, useState } from 'react';
import { workspaceTabTarget } from '../lib/workspaceTabNavigation';

export interface ShellTab {
  id: string;
  label: string;
  icon?: string;
  divider?: boolean; // Show a visual separator before this tab
}

interface PageShellProps {
  title: string;
  subtitle?: string;
  tabs: ShellTab[];
  defaultTab?: string;
  activeTab?: string;
  actions?: React.ReactNode;
  /** Optional page-owned navigation below the heading; existing tab bars are unchanged. */
  navigation?: React.ReactNode;
  children: (activeTab: string) => React.ReactNode;
  className?: string;
  onTabChange?: (tabId: string) => void;
  /** Hide the title/tab chrome when this shell is embedded inside a canonical workspace shell. */
  showChrome?: boolean;
}

const PageShell: React.FC<PageShellProps> = ({
  title,
  subtitle,
  tabs,
  defaultTab,
  activeTab: controlledTab,
  actions,
  navigation,
  children,
  className = '',
  onTabChange,
  showChrome = true,
}) => {
  const [internalTab, setActiveTab] = useState(defaultTab || tabs[0]?.id || '');
  const activeTab = controlledTab ?? internalTab;
  const id = useId();
  const panelId = id + '-panel';
  const tabId = (index: number) => id + '-tab-' + index;
  const selectedIndex = tabs.findIndex(tab => tab.id === activeTab);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const focusedIndex = tabs.findIndex(tab => tab.id === focusedId);
  const entryIndex = focusedIndex >= 0 ? focusedIndex : Math.max(0, selectedIndex);
  const hasTabs = showChrome && tabs.length > 0;

  // Manual activation: browsing tabs must not mount a different operational
  // panel or start its requests. Enter/Space use the existing button callback.
  const handleTabKey = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const list = event.currentTarget.closest('[role="tablist"]');
    if (!list) return;
    const next = workspaceTabTarget(event.key, index, tabs.length, getComputedStyle(list).direction === 'rtl');
    if (next === null) return;
    event.preventDefault();
    list.querySelectorAll<HTMLButtonElement>('button[role="tab"]')[next]?.focus();
  };

  const handleTabClick = (tabId: string) => {
    setActiveTab(tabId);
    onTabChange?.(tabId);
  };

  return (
    <div className={`page-shell ${className}`}>
      { showChrome && (
        <>
          <div className="ps-header">
            <div className="ps-header-left">
              <span className="ps-eyebrow">Workspace</span>
              <h1 className="ps-title">{title}</h1>
              {subtitle && <p className="ps-subtitle">{subtitle}</p>}
            </div>
            {actions && <div className="ps-header-actions">{actions}</div>}
          </div>

          {navigation && <div className="ps-navigation">{navigation}</div>}

          {hasTabs && <div className="ps-tabs-wrapper">
            <div className="ps-tabs" role="tablist" aria-label={title + ' sections'} aria-orientation="horizontal"
              onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusedId(null); }}>
              {tabs.map((tab, index) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={tabId(index)}
                  aria-label={tab.label}
                  title={tab.icon ? tab.label : undefined}
                  aria-selected={activeTab === tab.id}
                  aria-controls={panelId}
                  tabIndex={entryIndex === index ? 0 : -1}
                  onFocus={() => setFocusedId(tab.id)}
                  onKeyDown={event => handleTabKey(event, index)}
                  className={`ps-tab ${activeTab === tab.id ? 'active' : ''}${tab.divider ? ' ps-tab-after-divider' : ''}`}
                  onClick={() => handleTabClick(tab.id)}
                >
                  {tab.icon && <span className="ps-tab-icon" aria-hidden="true" title={tab.label}>{tab.icon}</span>}
                  {!tab.icon && tab.label}
                </button>
              ))}
            </div>
          </div>}

          {(tabs.length > 0 || navigation) && <div className="ps-separator" />}
        </>
      ) }

      {/* Keep one stable content mount; the selected tab labels this shared
          panel. Embedded/empty shells are ordinary content, not orphan panels. */}
      <div className="ps-content"
        id={hasTabs ? panelId : undefined}
        role={hasTabs ? "tabpanel" : undefined}
        aria-labelledby={hasTabs && selectedIndex >= 0 ? tabId(selectedIndex) : undefined}
        aria-label={hasTabs && selectedIndex < 0 ? title : undefined}
        tabIndex={hasTabs ? 0 : undefined}>
        {children(activeTab)}
      </div>
    </div>
  );
};

export default PageShell;
