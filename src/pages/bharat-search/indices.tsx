import React from 'react';
import BharatSearchPage from '../../components/public/BharatSearchPage';
import { bharatPage } from '../../lib/bharatSearch';

const page = bharatPage('indices');
export default function Page() {
  return <BharatSearchPage page={page} />;
}
