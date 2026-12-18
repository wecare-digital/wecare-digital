import React from 'react';
import { PublicProgressSlider } from './PublicProgress';

/** Native keyboard and touch accessible time slider. */
export default function NanoClimateTimeSlider( { index, count, onSelect, valueText }: {
  index: number; count: number; onSelect: ( index: number ) => void; valueText: string;
} ) {
  const max = Math.max( 0, count - 1 );
  const value = Math.max( 0, Math.min( max, index ) );
  return <div className="vl-time-stepper">
    <PublicProgressSlider min={ 0 } max={ max } value={ value } disabled={ count < 2 } onChange={ onSelect } aria-label="Choose a time" valueText={ valueText } />
    <style jsx>{`.vl-time-stepper{display:flex;align-items:center;min-width:0;margin-top:12px;width:100%}`}</style>
  </div>;
}
