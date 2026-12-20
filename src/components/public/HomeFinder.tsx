import Link from 'next/link';
import React, { useRef, useState } from 'react';
import { getMenuSearchLinks } from '../Header';
import { PublicSearchAccessories, PublicSearchLabel } from '../PublicSearchControls';
import { rankMenuNavigation } from '../../lib/navigationSearch';
import { PUBLIC_SHELF_CARD_PALETTE } from '../../lib/publicHeroRotation';
import styles from './HomeFinder.module.css';

const featured = [
  { label: 'Visa', href: '/elsewhere/visa/', detail: '250 destinations', icon: 'M6 2h11a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM8 18h7M7.5 10h8m-4-4c-2 2-2 6 0 8 2-2 2-6 0-8ZM15.5 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z' },
  { label: 'Flight', href: '/elsewhere/flight/', detail: 'Compare fares', icon: 'M21 3c-1-1-3-.5-4 1l-4 4-9-2-2 2 8 4-4 5H3l-1 1 4 2 2 3 1-1v-4l4-4 4 8 2-2-2-10 4-4q1-2 0-3Z' },
  { label: 'Nano Climate', href: '/atmos/nano-climate/', detail: 'Weather and air quality', icon: 'M6 13a5 5 0 1 1 9-4M10 1v2M2 5l2 1m14-1-1 1M1 10h2m5 11a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.7 1A3.5 3.5 0 0 1 19 21Z' },
  { label: 'Shop', href: '/shop/', detail: 'Browse products', icon: 'M4 7h16l1 14H3L4 7Zm4 2V6a4 4 0 0 1 8 0v3m-8 3a4 4 0 0 0 8 0' },
];

export default function HomeFinder( { children }: { children: React.ReactNode } ) {
  const [query, setQuery] = useState( '' );
  const input = useRef<HTMLInputElement>( null );
  const term = query.trim();
  // Orders and signed-in actions must retain the menu's own selection and access handlers.
  const matches = term ? rankMenuNavigation( getMenuSearchLinks(), term ).filter(
    link => /^\/(?!\/)/.test( link.href ) && !/^\/(?:orders|auth|ws|account)(?:[/?#]|$)/.test( link.href ) && link.href !== '/',
  ) : [];
  const change = ( value: string ) => setQuery( value.slice( 0, 120 ) );
  const clear = () => change( '' );
  return (
    <div className={styles.finder} data-home-reference="services">
      <div className={styles.intro}>
        {children}
        <div role="search" aria-label="Find a service" className={styles.search}>
          <div data-public-search-field="standard">
            <PublicSearchLabel>Find a service</PublicSearchLabel>
            <input ref={input} id="home-service-search" aria-label="Find a service" type="search" maxLength={120}
              autoComplete="off" placeholder="Search products and services" value={query} aria-controls="home-services"
              onChange={e => change( e.currentTarget.value )}
              onKeyDown={e => {
                if ( e.nativeEvent.isComposing ) return;
                if ( e.key === 'Escape' && query ) { e.preventDefault(); clear(); }
                if ( (e.key === 'Enter' || e.key === 'ArrowDown') && matches.length ) {
                  e.preventDefault();
                  document.querySelector<HTMLAnchorElement>( '#home-services a' )?.focus();
                }
              }} />
            <PublicSearchAccessories query={query} onClear={clear} onTranscript={change} />
          </div>
        </div>
      </div>
      <section className={styles.services} id="home-services" aria-label="Services"
        onKeyDown={e => {
          if ( e.key === 'Escape' && term ) { clear(); input.current?.focus(); }
        }}>
        <div role="status" aria-atomic="true" className={styles.status}>
          {term && (matches.length ? matches.length + (matches.length === 1 ? ' result' : ' results') : 'No matches. Try a shorter name or choose a service below.')}
        </div>
        {matches.length ? <ul className={styles.results}>
          {matches.map( link => <li key={link.href + link.label}>
            <Link prefetch={false} href={link.href}>{link.label}<span aria-hidden="true">→</span></Link>
          </li> )}
        </ul> : <div className={styles.cards}>
          {featured.map( ( item, index ) => {
            const tone = PUBLIC_SHELF_CARD_PALETTE[index];
            return <Link prefetch={false} key={item.href} href={item.href} className={styles.card}
              style={{ '--fill': tone.fill, '--edge': tone.accent } as React.CSSProperties}>
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={item.icon}/></svg>
              <strong>{item.label}</strong>
              <span>{item.detail}</span>
              <span className={styles.open}>Open <span aria-hidden="true">→</span></span>
            </Link>;
          } )}
        </div>}
      </section>
    </div>
  );
}
