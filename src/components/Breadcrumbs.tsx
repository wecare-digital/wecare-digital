import React from 'react';
import Link from 'next/link';
import styles from './Breadcrumbs.module.css';

export interface Crumb {
  label: string;
  href?: string;
}

/** Existing public pages stay trail-free unless they opt in with a mobile back label. */
const Breadcrumbs: React.FC<{ items: Crumb[]; backLabel?: string }> = ({items,backLabel}) => {
  const parent = items[items.length - 2]?.href;
  if (!backLabel || !parent) return null;
  return <nav aria-label="Breadcrumb" className={styles.trail}>
    <Link href={parent} className={styles.back}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
      {backLabel}
    </Link>
    <ol role="list">{items.map(({label,href},index)=>
      <li key={href||label}>
        {index>0 && <span aria-hidden="true">/</span>}
        {href && index<items.length-1 ? <Link href={href}>{label}</Link> : <span aria-current="page">{label}</span>}
      </li>)}</ol>
  </nav>;
};

export default Breadcrumbs;
