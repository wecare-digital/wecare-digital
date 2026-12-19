/** Embedded operational panels inherit the authenticated WS shell. */
import React, { ReactNode } from 'react';

interface LayoutProps {
  children: ReactNode;
  user?: any;
  onSignOut?: () => void;
  showBreadcrumbs?: boolean;
}

export default function Layout({ children }: LayoutProps) {
  return <>{children}</>;
}
