/**
 * Reusable Modal Component
 * Focus trap, ARIA roles, keyboard navigation
 */

import React, { useEffect, useRef, useId } from 'react';
import { lockScroll, unlockScroll } from '../../lib/scrollLock';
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
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const publicAppearance = appearance === 'public';
  const modalRef = useRef<HTMLDivElement>(null);
  const pressStartedOnOverlay = useRef(false);
  const optionsRef = useRef({ onClose, closeOnEsc });
  useEffect(() => {
    optionsRef.current = { onClose, closeOnEsc };
  }, [onClose, closeOnEsc]);

  useEffect(() => {
    if (!isOpen || !modalRef.current) return;
    const panel = modalRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openModals.push(panel);
    lockScroll();

    const ownsEvent = (event: KeyboardEvent) => {
      if (event.defaultPrevented || openModals[openModals.length - 1] !== panel) return false;
      const target = event.target instanceof Element ? event.target : null;
      const dialog = target?.closest('[aria-modal="true"]');
      if (dialog && dialog !== panel) return false;
      // Portal-backed pickers own their dismissal. Their anchor may retain DOM focus.
      if (target?.closest('[data-ui-popover]')) return false;
      if (event.key === 'Escape' && target?.closest('[aria-expanded="true"]') && document.querySelector('[data-ui-popover]')) return false;
      return true;
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!ownsEvent(event)) return;
      if (event.key === 'Escape' && optionsRef.current.closeOnEsc && !event.isComposing) {
        event.preventDefault();
        optionsRef.current.onClose();
        return;
      }
      trapDialogTab(event, panel);
    };
    document.addEventListener('keydown', handleKeyDown);
    // A callback identity change must never re-run this effect and steal focus.
    const timer = window.setTimeout(() => {
      if (openModals[openModals.length - 1] !== panel) return;
      const active = document.activeElement;
      const activeDialog = active instanceof Element ? active.closest('[aria-modal="true"]') : null;
      // A parent Modal is in this stack: moving into the newly opened child is
      // correct. A separate confirmation/other dialog above us must keep focus.
      if (activeDialog && activeDialog !== panel && !openModals.includes(activeDialog as HTMLDivElement)) return;
      if (!panel.contains(active)) (dialogTabStops(panel)[0] ?? panel).focus({ preventScroll: true });
    }, 50);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', handleKeyDown);
      const index = openModals.indexOf(panel);
      const wasTop = index === openModals.length - 1;
      if (index >= 0) openModals.splice(index, 1);
      unlockScroll();
      if (wasTop && previous?.isConnected) previous.focus({ preventScroll: true });
    };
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
          {showCloseButton && (publicAppearance ? <IconButton appearance="public" variant="ghost" icon="close" ariaLabel="Close modal" className="ui-modal-close" onClick={onClose} /> : <button type="button" className="ui-modal-close" onClick={onClose} style={closeButtonStyle} aria-label="Close modal">×</button>)}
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
              max(12px,env(safe-area-inset-top,0px))
              max(12px,env(safe-area-inset-right,0px))
              max(12px,env(safe-area-inset-bottom,0px))
              max(12px,env(safe-area-inset-left,0px)) !important;
          }
          .ui-modal-panel{
            max-width:100% !important;
            max-height:calc(100dvh - 24px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px)) !important;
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
  background: 'rgba(0,0,0,0.5)', display: 'flex',
  alignItems: 'center', justifyContent: 'center', zIndex: 1000,
  padding: '20px',
};

const modalStyle: React.CSSProperties = {
  background: '#fff', borderRadius: '16px', width: '100%',
  maxHeight: '90dvh', overflow: 'hidden', display: 'flex',
  flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
  padding: '16px 20px', borderBottom: '1px solid #e5e7eb',
};

const closeButtonStyle: React.CSSProperties = {
  background: 'none', border: 'none', fontSize: '24px',
  cursor: 'pointer', color: '#6b7280', padding: 0,
  width: '44px', height: '44px', minWidth: '44px', minHeight: '44px',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  lineHeight: 1,
};

const footerJustify = { end: 'flex-end', start: 'flex-start', between: 'space-between', stretch: 'stretch' } as const;

const bodyStyle: React.CSSProperties = {
  padding: '20px', flex: 1, overflowY: 'auto',
};

const footerStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'flex-end', gap: '12px',
  padding: '16px 20px', borderTop: '1px solid #e5e7eb',
};

export default Modal;
