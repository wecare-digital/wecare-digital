/**
 * Tabs Component - WECARE.DIGITAL
 * Unified tabs with ARIA roles and keyboard navigation
 */

import React, { useRef, useCallback } from 'react';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
  accessibleLabel?: string;
  tabId?: string;
  panelId?: string;
  disabled?: boolean;
  /** Opt-in content and palette for the public control shelf only. */
  shelfContent?: React.ReactNode;
  shelfStyle?: React.CSSProperties;
}

interface TabsProps {
  items: TabItem[];
  activeTab: string;
  onChange: (tabId: string) => void;
  variant?: 'main' | 'sub' | 'band' | 'shelf';
  className?: string;
  ariaLabel?: string;
}

const Tabs: React.FC<TabsProps> = ({
  items,
  activeTab,
  onChange,
  variant = 'main',
  className = '',
  ariaLabel,
}) => {
  const tabsRef = useRef<HTMLDivElement>(null);
  const focusableTab = items.find(i => i.id === activeTab && !i.disabled)?.id ?? items.find(i => !i.disabled)?.id;

  const handleClick = (id: string, disabled?: boolean) => {
    if (disabled) return;
    onChange(id);
  };

  const handleKeyDown = useCallback((e: React.KeyboardEvent, index: number) => {
    const enabledItems = items.filter(i => !i.disabled);
    if (!enabledItems.length) return;
    const currentEnabledIndex = enabledItems.findIndex(i => i.id === items[index].id);
    const rtl = tabsRef.current ? getComputedStyle(tabsRef.current).direction === 'rtl' : false;
    let nextIndex = -1;

    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) {
      e.preventDefault();
      nextIndex = (currentEnabledIndex + 1) % enabledItems.length;
    } else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) {
      e.preventDefault();
      nextIndex = (currentEnabledIndex - 1 + enabledItems.length) % enabledItems.length;
    } else if (e.key === 'Home') {
      e.preventDefault();
      nextIndex = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      nextIndex = enabledItems.length - 1;
    }

    if (nextIndex >= 0) {
      const nextItem = enabledItems[nextIndex];
      onChange(nextItem.id);
      const btn = Array.from(tabsRef.current?.querySelectorAll<HTMLElement>('[data-tab-id]') ?? []).find(node => node.dataset.tabId === nextItem.id);
      btn?.focus(variant === 'shelf' ? { preventScroll: true } : undefined);
    }
  }, [items, onChange, variant]);

  return (
    <div
      ref={tabsRef}
      data-wc-tabs=""
      className={`${variant === 'shelf' ? 'public-control-tabs' : variant === 'band' ? 'tabs-band' : `tabs tabs-${variant}`} ${className}`}
      role="tablist"
      aria-orientation="horizontal"
      aria-label={ariaLabel}
    >
      {items.map((item, index) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          id={item.tabId}
          aria-label={item.accessibleLabel}
          aria-controls={item.panelId}
          aria-selected={activeTab === item.id}
          tabIndex={focusableTab === item.id ? 0 : -1}
          data-tab-id={item.id}
          data-public-ui=""
          className={`tab-btn ${activeTab === item.id ? 'active' : ''}`}
          style={variant === 'shelf' ? item.shelfStyle : undefined}
          onClick={() => handleClick(item.id, item.disabled)}
          onKeyDown={(e) => handleKeyDown(e, index)}
          disabled={item.disabled || false}
        >
          {variant === 'shelf' && item.shelfContent ? item.shelfContent : <>
            {item.icon}
            {item.icon ? <span>{item.label}</span> : item.label}
            {item.count !== undefined && <span className="tab-count">({item.count})</span>}
          </>}
        </button>
      ))}
    </div>
  );
};

export default Tabs;
