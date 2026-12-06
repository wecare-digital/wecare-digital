// Keep the selected mode first and rotate through the shared live capabilities.
export function nanoClimateHeroWords( mode: 'air' | 'weather' ) {
  const capabilityWords = {
    air: { word: 'Air', tint: '#e0f7c8', dot: '#3da35a' },
    weather: { word: 'Weather', tint: '#dbeafe', dot: '#2563eb' },
    forecast: { word: 'Forecast', tint: '#ede9fe', dot: '#9849e8' },
    conditions: { word: 'Conditions', tint: '#e0f7c8', dot: '#3da35a' },
    history: { word: 'History', tint: '#fef9c3', dot: '#ca8a04' },
    daylight: { word: 'Daylight', tint: '#fef9c3', dot: '#ca8a04' },
  };
  return [
    capabilityWords[mode],
    capabilityWords.forecast,
    capabilityWords.conditions,
    capabilityWords.history,
    capabilityWords.daylight,
  ];
}
