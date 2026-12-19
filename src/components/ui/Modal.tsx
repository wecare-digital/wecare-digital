/**
 * Reusable Modal Component
 * Focus trap, ARIA roles, keyboard navigation
 */

import React, { useEffect, useRef, useId } from 'react';
import useOverlay from '../../hooks/useOverlay';
import { isOverlayElement, isTopOverlay } from '../../lib/overlayStack';
import IconButton from './IconButton';
import { ActionFeedbackSlot } from '../../contexts/ActionFeedbackSlot';
import { dialogTabStops, trapDialogTab } from '../../lib/dialogKeyboard';

// Open dialogs own focus in stack order; closing a child must not unlock its parent.
const openModals: HTMLDivElement[] = [];

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  closeOnOverlay?: boolean;
  closeOnEsc?: boolean;
  showCloseButton?: boolean;
  appearance?: 'workspace' | 'public';
  /** 'confirm' and 'danger' mark a short confirmation dialog; 'danger' flags a destructive action. */
  variant?: 'default' | 'confirm' | 'danger';
  /** Supporting text announced with the title (aria-describedby). */
  description?: React.ReactNode;
  /** Footer action alignment. 'end' is logical, so it flips under RTL. */
  footerAlign?: 'end' | 'start' | 'between' | 'stretch';
  /** Close when the pathname changes (query-only updates keep it open). Default true. */
  dismissOnRoute?: boolean;
  /** Element (ref or CSS selector inside the panel) that takes focus on open instead of the first tab stop. */
  initialFocus?: React.RefObject<HTMLElement | null> | string;
}

const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  closeOnOverlay = true,
  closeOnEsc = true,
  showCloseButton = true,
  appearance = 'workspace',
  variant = 'default',
  description,
  footerAlign = 'end',
  dismissOnRoute = true,
  initialFocus,
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const publicAppearance = appearance === 'public';
  const modalRef = useRef<HTMLDivElement>(null);
  const pressStartedOnOverlay = useRef(false);
  // Escape, Tab trapping, scroll lock, focus restoration and route dismissal come from the
  // shared overlay stack (src/lib/overlayStack.ts), so a Popover or Profile menu above this
  // dialog receives Escape first and a closing child never unlocks its parent.
  useOverlay(isOpen, {
    kind: 'modal',
    element: () => modalRef.current,
    onDismiss: () => onClose(),
    closeOnEscape: () => closeOnEsc,
    routeScope: dismissOnRoute ? 'path' : 'never',
  });
  useEffect(() => {
    if (!isOpen || !modalRef.current) return;
    const panel = modalRef.current;
    // A callback identity change must never re-run this effect and steal focus.
    const timer = window.setTimeout(() => {
      if (!isTopOverlay(panel)) return;
      const active = document.activeElement;
      const activeDialog = active instanceof Element ? active.closest('[aria-modal="true"]') : null;
      // A parent Modal is in this stack: moving into the newly opened child is
      // correct. A separate confirmation/other dialog above us must keep focus.
      if (activeDialog && activeDialog !== panel && !isOverlayElement(activeDialog)) return;
      const preferred = typeof initialFocus === 'string' ? panel.querySelector<HTMLElement>(initialFocus) : initialFocus?.current;
      if (!panel.contains(active)) (preferred && panel.contains(preferred) ? preferred : dialogTabStops(panel)[0] ?? panel).focus({ preventScroll: true });
    }, 50);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialFocus is read once on open; a new identity must not steal focus
  }, [isOpen]);
  if (!isOpen) return null;

  const sizeStyles = { sm: '400px', md: '500px', lg: '700px', xl: '900px' };

  return (
    <div
      className="ui-modal-overlay"
      style={overlayStyle}
      // Close only when the press started on the backdrop, so a text selection dragged out of
      // the panel does not close the dialog.
      onMouseDown={e => { pressStartedOnOverlay.current = e.target === e.currentTarget; }}
      onClick={e => {
        if (closeOnOverlay && pressStartedOnOverlay.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        data-dialog-variant={variant === 'default' ? undefined : variant}
        tabIndex={-1}
        data-workspace-dialog={publicAppearance ? undefined : ''}
        data-public-overlay-panel={publicAppearance ? "dialog" : undefined}
        className="ui-modal-panel"
        style={{ ...modalStyle, ...(publicAppearance ? { background: undefined, borderRadius: undefined, boxShadow: undefined } : {}), maxWidth: sizeStyles[size] }}
        onClick={e => e.stopPropagation()}
      >
        <div data-workspace-dialog-header={publicAppearance ? undefined : ''} style={headerStyle}>
          <h2 id={titleId} className="ui-modal-title" style={publicAppearance ? undefined : { margin: 0, fontSize: '18px', fontWeight: 600 }}>{title}</h2>
          {showCloseButton && <IconButton appearance={appearance} variant="ghost" icon="close" ariaLabel="Close modal" className="ui-modal-close" onClick={onClose} />}
        </div>
        <div data-workspace-dialog-body={publicAppearance ? undefined : ''} style={bodyStyle}>
          {description && <p id={descriptionId} className="ui-modal-description" style={{ margin: '0 0 12px' }}>{description}</p>}
          {children}
        </div>
        <ActionFeedbackSlot kind="dialog" />
        {footer && <div className="ui-modal-footer" data-workspace-dialog-footer={publicAppearance ? undefined : ''} data-footer-align={footerAlign} style={{ ...footerStyle, justifyContent: footerJustify[footerAlign] }}>{footer}</div>}
      </div>
      <style jsx global>{`
        @media(max-width:768px){
          .ui-modal-overlay{
            align-items:flex-end !important;
            padding:
              max(12px,var(--safe-top,0px))
              max(12px,var(--safe-right,0px))
              max(12px,var(--safe-bottom,0px))
              max(12px,var(--safe-left,0px)) !important;
          }
          .ui-modal-panel{
            max-width:100% !important;
            max-height:calc(100dvh - 24px - var(--safe-top,0px) - var(--safe-bottom,0px)) !important;
            border-radius:16px 16px 0 0 !important;
          }
          .ui-modal-footer{
            flex-wrap:wrap;
          }
          .ui-modal-footer > button,
          .ui-modal-footer > .btn{
            flex:1 1 140px;
          }
        }
        @media(max-width:360px){
          .ui-modal-overlay{padding-inline:8px !important}
          .ui-modal-footer{gap:8px !important;padding-inline:14px !important}
          .ui-modal-footer > button,
          .ui-modal-footer > .btn{flex-basis:100%}
        }
      `}</style>
    </div>
  );
};

const overlayStyle: React.CSSProperties = {
  position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
  background: 'var(--ui-light-scrim)', display: 'flex',
  alignItems: 'center', justifyContent: 'center', zIndex: 'var(--z-modal-backdrop)',
  padding: '20px',
};

const modalStyle: React.CSSProperties = {
  background: 'var(--bg)', borderRadius: 'var(--radius-2xl)', width: '100%',
  maxHeight: '90dvh', overflow: 'hidden', display: 'flex',
  flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
  padding: '16px 20px', borderBottom: '1px solid var(--border)',
};

const footerJustify = { end: 'flex-end', start: 'flex-start', between: 'space-between', stretch: 'stretch' } as const;

const bodyStyle: React.CSSProperties = {
  padding: '20px', flex: 1, overflowY: 'auto',
};

const footerStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'flex-end', gap: '12px',
  padding: '16px 20px', borderTop: '1px solid var(--border)',
};

export default Modal;
