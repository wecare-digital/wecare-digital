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
  const icon = (paths: string[]) => (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
      {paths.map(d => <path key={d} d={d} />)}
    </svg>
  );
  const button = (label: string, glyph: React.ReactNode, target: number | null) => (
    <button type="button" data-workspace-page-action="" aria-label={label}
      onClick={() => { if (target !== null) onPageChange(target); }}
      disabled={target === null} style={btnStyle(target === null)}>
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
  return (
    <nav data-workspace-pagination="" aria-label={ariaLabel}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
      {button('First page', icon(['m11 17-5-5 5-5', 'm18 17-5-5 5-5']), model.first)}
      {button('Previous page', icon(['m15 18-6-6 6-6']), model.previous)}
      {showInfo && <span data-workspace-page-info="" role="status" aria-live="polite" aria-atomic="true"
        style={{ fontSize: 'var(--public-meta-size)', color: 'var(--public-text)', fontWeight: 500 }}>
        {model.page === null ? 'Page unavailable' : 'Page ' + model.page + ' of ' + model.pages}
      </span>}
      {button('Next page', icon(['m9 18 6-6-6-6']), model.next)}
      {button('Last page', icon(['m13 17 5-5-5-5', 'm6 17 5-5-5-5']), model.last)}
    </nav>
  );
};

export default Pagination;
