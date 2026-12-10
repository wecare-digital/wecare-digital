/**
 * IconButton Component - WECARE.DIGITAL
 * Unified icon-only button with tooltip and accessibility
 * Used for: Refresh, Close, Settings, etc.
 */

import React from 'react';
import ActionGlyph from './ActionGlyph';

export type IconButtonSize = 'sm' | 'md' | 'lg';

// Icon components
const RefreshIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 9a8 8 0 1 0 1 8M19 3v6h-6" />
  </svg>
);

const CloseIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const SettingsIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const AddIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const CopyIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
  </svg>
);
const DownloadIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />
  </svg>
);
const EditIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" />
  </svg>
);
const SwapIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4m4 4H7" />
  </svg>
);
const SendIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
);
const icons: Record<string, React.FC> = {
  swap: SwapIcon,
  send: SendIcon,
  refresh: RefreshIcon,
  close: CloseIcon,
  settings: SettingsIcon,
  add: AddIcon,
  copy: CopyIcon,
  download: DownloadIcon,
  edit: EditIcon,
  delete: () => <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M9 3h6M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>,
};

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Optional when children supply a custom glyph (decorative; the aria-label names the action). */
  icon?: 'swap' | 'send' | 'refresh' | 'close' | 'settings' | 'add' | 'copy' | 'download' | 'edit' | 'delete';
  ariaLabel: string;
  tooltip?: string;
  size?: IconButtonSize;
  loading?: boolean;
  variant?: 'default' | 'ghost' | 'danger';
  appearance?: 'workspace' | 'public';
}

const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(({
  icon,
  ariaLabel,
  tooltip,
  size = 'md',
  loading = false,
  disabled = false,
  variant = 'default',
  appearance = 'workspace',
  className = '',
  onClick,
  children,
  ...props
}, ref) => {
  const IconComponent = icon ? icons[icon] : null;
  // A busy action stays focusable (aria-disabled + aria-busy) so keyboard and
  // screen-reader users keep their place; clicks and form submits are swallowed.
  const isDisabled = disabled;
  const busyBlocked = loading && !disabled;
  const handleClick: React.MouseEventHandler<HTMLButtonElement> = event => {
    if (busyBlocked) { event.preventDefault(); return; }
    onClick?.(event);
  };

  return (
    <button
      ref={ref}
      type="button"
      className={`icon-btn icon-btn-${size} icon-btn-${variant} ${loading ? 'icon-btn-loading' : ''} ${className}`}
      disabled={isDisabled}
      aria-disabled={busyBlocked || undefined}
      onClick={handleClick}
      aria-label={ariaLabel}
      data-wc-action="icon"
      data-wc-action-size={size}
      data-wc-icon-tone={variant === 'ghost' ? 'quiet' : variant === 'danger' ? 'danger' : undefined}
      data-public-ui=""
      aria-busy={loading || undefined}
      data-public-icon-action={appearance === 'public' ? (variant === 'ghost' ? 'quiet' : 'surface') : undefined}
      title={tooltip || ariaLabel}
      {...props}
    >
      <ActionGlyph busy={loading}>{children ?? (IconComponent ? <IconComponent /> : null)}</ActionGlyph>
    </button>
  );
});
IconButton.displayName = 'IconButton';

export default IconButton;
