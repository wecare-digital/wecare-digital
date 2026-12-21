import Link from 'next/link';
import PageShell from '../public/PageShell';
import RotatingHero from '../RotatingHero';
import { homeHeroWords } from '../../lib/publicHeroRotation';

const services = {
  'pnr-status': { title: 'PNR Status', description: 'Check reservation and waitlist information for an Indian Railways PNR.', details: 'A 10-digit PNR from your ticket.' },
  'live-train-status': { title: 'Live Train Status', description: 'Check a train\'s current running status and estimated arrival.', details: 'Train number or name and journey date.' },
  'seat-availability': { title: 'Seat Availability', description: 'Check available berths by route, travel date and class.', details: 'Origin, destination, journey date, class and quota.' },
  'trains-between-stations': { title: 'Trains Between Stations', description: 'Find trains serving a selected origin and destination.', details: 'Origin and destination stations and travel date.' },
  'train-schedule': { title: 'Train Schedule', description: 'Review a train\'s planned stops and timetable.', details: 'Train number or name.' },
  'train-fare': { title: 'Train Fare', description: 'Check indicative train fares for a selected route and class.', details: 'Train, origin, destination, class and quota.' },
  'live-station-status': { title: 'Live Station Status', description: 'Review expected train arrivals and departures at a station.', details: 'Station name or code and time window.' },
  'coach-position': { title: 'Coach Position', description: 'Check available coach sequence and position information.', details: 'Train number and journey date.' },
} as const;

type RailService = keyof typeof services;

/** Public service destinations only. No live API, passenger data collection or checkout. */
export default function RailServicePage({ service }: { service: RailService }) {
  const { title, description, details } = services[service];
  return <PageShell title={title} description={description + ' Live enquiries are not yet available.'}
    canonical={'/elsewhere/rail/' + service + '/'}>
    <RotatingHero compact mobileFoundation badgeLabel="Elsewhere · Rail" frame={title}
      decorativeRotation ariaLabel={title} words={homeHeroWords(['Rail', 'Travel', 'Routes', 'Trains'])}
      sub={description}>
      <section data-rail-service={service} style={{ maxWidth: 660, width: '100%', minWidth: 0, paddingBlock: '16px 48px', lineHeight: 1.55, overflowWrap: 'anywhere' }}>
        <h2>Live enquiry not yet available</h2>
        <p>This service is awaiting its railway data integration. No live results are retrieved, and no personal details or payment are collected on this page.</p>
        <h3>What you will need</h3>
        <p>{details}</p>
        <Link href="/elsewhere/rail/">Explore Journey Planner</Link>
      </section>
    </RotatingHero>
  </PageShell>;
}
