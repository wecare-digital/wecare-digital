import React from 'react';
import Button from './ui/Button';
import ActionLink from './ui/ActionLink';

/** Compatibility adapter for old callers. Ordinary actions have one V6 implementation.
 * The optional historic context label is never rendered or used as an accessible name.
 */
interface PillButtonProps {
  label?: string;
  action: string;
  as?: 'button' | 'a';
  type?: 'button' | 'submit';
  href?: string;
  onClick?: (event: React.MouseEvent) => void;
  disabled?: boolean;
  busy?: boolean;
  block?: boolean;
  describedBy?: string;
}

const PillButton: React.FC<PillButtonProps> = ({
  action, as = 'button', type = 'button', href,
  onClick, disabled, busy, block, describedBy,
}) => {
  const style = block ? { width: '100%' } : undefined;
  if (as === 'a') {
    return <ActionLink variant="primary" href={href} onClick={onClick}
      style={style} aria-describedby={describedBy}>{action}</ActionLink>;
  }
  return <Button variant="primary" type={type} onClick={onClick}
    disabled={disabled} loading={busy} style={style} aria-describedby={describedBy}>{action}</Button>;
};

export default PillButton;
