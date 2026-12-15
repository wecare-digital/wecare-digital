/**
 * IconButton Component - WECARE.DIGITAL
 * Unified icon-only button with tooltip and accessibility
 * Used for: Refresh, Close, Settings, etc.
 */

import React from 'react';
import ActionGlyph from './ActionGlyph';
import { Icons } from './Button';

import { glyphs } from '../../lib/iconGlyphs';
export type IconButtonSize = 'sm' | 'md' | 'lg';

// Standard action icons use the same source as labelled Button actions.
const sharedIcon = (name: string): React.FC => {
  const SharedIcon: React.FC = () => {
    const Glyph = Icons[name];
    return Glyph ? <Glyph size={18} /> : null;
  };
  SharedIcon.displayName = `SharedIcon(${name})`;
  return SharedIcon;
};
const RefreshIcon = sharedIcon('refresh');
const CloseIcon = sharedIcon('close');

const SettingsIcon = () => (
  <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{glyphs.settings}</svg>
);

const AddIcon = sharedIcon('create');
const CopyIcon = sharedIcon('copy');
const DownloadIcon = sharedIcon('download');
const EditIcon = sharedIcon('edit');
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
  delete: sharedIcon('delete'),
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
      title={tooltip}
      {...props}
    >
      <ActionGlyph busy={loading}>{children ?? (IconComponent ? <IconComponent /> : null)}</ActionGlyph>
    </button>
  );
});
IconButton.displayName = 'IconButton';

export default IconButton;
