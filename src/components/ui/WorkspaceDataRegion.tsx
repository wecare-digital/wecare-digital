/** Staff-only native table scroll rail. The table and its business callbacks remain owned by its caller. */
import React from 'react';

interface WorkspaceDataRegionProps {
  label: string;
  children: React.ReactNode;
}

export default function WorkspaceDataRegion({ label, children }: WorkspaceDataRegionProps) {
  return (
    <div
      data-workspace-data-region=""
      role="region"
      aria-label={label}
      tabIndex={0}
      style={{
        boxSizing: 'border-box',
        width: '100%',
        minWidth: 0,
        maxWidth: '100%',
        overflowX: 'auto',
        overscrollBehaviorInline: 'contain',
        outlineOffset: '-3px',
      }}
    >
      {children}
    </div>
  );
}
