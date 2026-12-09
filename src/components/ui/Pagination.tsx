/**
 * Controlled pagination for staff data views. No implicit page loads or form submits.
 */
import React from 'react';
import { workspacePagination } from '../../lib/workspaceDataNavigation';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  showInfo?: boolean;
  ariaLabel?: string;
}

const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  showInfo = true,
  ariaLabel = 'Pagination',
}) => {
  const model = workspacePagination(currentPage, totalPages);
  const btnStyle = (disabled: boolean): React.CSSProperties => ({
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    width: '44px', height: '44px', minWidth: '44px', minHeight: '44px',
    background: 'var(--public-control-surface)', border: '1px solid var(--public-hairline)',
    borderRadius: 'var(--public-control-radius)', fontSize: 'var(--public-meta-size)',
    color: 'var(--public-text)', cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
  });
  const button = (label: string, direction: "first" | "previous" | "next" | "last", target: number | null) => (
    <button type="button" data-workspace-page-action="" data-wc-action="icon" data-wc-icon-tone="quiet" aria-label={label}
      onClick={() => { if (target !== null) onPageChange(target); }}
      disabled={target === null} style={btnStyle(target === null)}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" data-wc-page-direction="">
        <path d={direction === 'first' ? 'M5 5v14M17 6l-6 6 6 6' : direction === 'previous' ? 'M15 6l-6 6 6 6' : direction === 'next' ? 'M9 6l6 6-6 6' : 'M19 5v14M7 6l6 6-6 6'} />
      </svg>
    </button>
  );
  return (
    <nav data-workspace-pagination="" aria-label={ariaLabel}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
      {button('First page', 'first', model.first)}
      {button('Previous page', 'previous', model.previous)}
      {showInfo && <span data-workspace-page-info="" role="status" aria-live="polite" aria-atomic="true"
        style={{ fontSize: 'var(--public-meta-size)', color: 'var(--public-text)', fontWeight: 500 }}>
        {model.page === null ? 'Page unavailable' : 'Page ' + model.page + ' of ' + model.pages}
      </span>}
      {button('Next page', 'next', model.next)}
      {button('Last page', 'last', model.last)}
      <style jsx global>{`[data-wc-page-direction]:dir(rtl){transform:scaleX(-1)}`}</style>
    </nav>
  );
};

export default Pagination;
