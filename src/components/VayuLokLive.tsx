import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PublicProgressIndicator } from './PublicProgress';
import Button from './ui/Button';
import Image from 'next/image';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import SearchableLocationField from './ui/SearchableLocationField';
import VayuLokWeatherTimeline from './VayuLokWeatherTimeline';
import VayuLokAirTimeline from './VayuLokAirTimeline';
import VayuLokForecastRail from './VayuLokForecastRail';
import { ReferenceControlRow, ReferencePeriods, ReferenceTimelineStyles } from './VayuLokReferenceTimeline';
import VayuLokReferenceDaily from './VayuLokReferenceDaily';
import VayuLokPollutantInfo from './VayuLokPollutantInfo';
import VayuLokHealthGuidance from './VayuLokHealthGuidance';
import VayuLokAttribution from './VayuLokAttribution';
import { OMIT_GOOGLE_ATTRIBUTION } from '../lib/googleAttributionPresentation';
import VayuLokMapLayerControl from './VayuLokMapLayerControl';
import { climateMapPhase, mapScriptAction, transitionMapLifecycle, type MapLifecycle } from './VayuLokMapLifecycle';
import VayuLokLocationActions from './VayuLokLocationActions';
import VayuLokCompare, { type ComparisonReading } from './VayuLokCompare';
import { humidityPercent, windCompass, uvIndicator, climateUnit, formatClimateMeasure, CLIMATE_UNITS_KEY, historicalAirChange, historicalWeatherChange, currentAirDial, currentTemperatureRange, dailyRowsForLocation, type ClimateUnits } from './VayuLokPresentation';
import { climateLocationResult, parseClimateShareHash } from './VayuLokLocationLinks';
import IconButton from './ui/IconButton';
import PublicSearchDropdown, { PublicLimeArrow } from './PublicSearchDropdown';
import { fetchVayuLokReading, type WeatherForecastHours } from './VayuLokReadingClient';
import { localCityResults, localCityTimeZone } from './VayuLokLocalCities';
import {
  VayuLokCompactPill,
  VayuLokFreshnessStamp,
  VayuLokUiStyles,
} from './VayuLokUiPrimitives';
import { API_BASE } from '../config/constants';
import { publicActionText } from '../lib/publicActionNotices';

/**
 * Nano Climate LIVE content, appended BELOW the rotating-word hero on /vayulok/.
 *
 * Existing Nano Climate visual system, backed by the server-side Weather/Air
 * gateway. The restricted browser key is used for Maps JavaScript, Places,
 * Geocoding, Time Zone and the existing opt-in map tiles, not web-service readings.
 * Keyless builds retain the local map fallback and make no reading requests.
 * Every reading request is abortable and scoped to the committed location.
 *
 * MAP VISUALS. The keyed map paints Google's continuous AQI/PM2.5 heatmap tiles and the
 * documented Google US/EU precipitation tiles in Weather mode. Outside precipitation coverage,
 * the lightweight local atmospheric treatment supplies day/night sky and cloud/rain context from
 * the selected place's Google Weather values. The former Source Cooperative / NOAA GFS particle
 * layer was removed because it added a separate public-data transport, Zarr decoding and a
 * continuous canvas animation to the public page. Nano Climate no longer mounts any non-Google map
 * data layer or deck.gl overlay.
 *
 * SELF-STYLING via styled-jsx with a vl-live- scope. styled-jsx only attaches its scoping
 * class to markup it can statically see, so every element stays INLINE in this component's
 * return tree. No bare html/body/* selectors; the mock's data-vl-preview-only block and
 * .vl-preview-shell are PREVIEW-ONLY and are NOT ported.
 */

// Shared types, pure helpers, and constant tables for this component were extracted
// VERBATIM into the co-located sibling modules below as a pure structural refactor
// (no behaviour change). The component still owns all stateful logic, effects and markup.
import type {
  AirPoint,
  AirState,
  CurrencySide,
  FxRateState,
  LocationTimeState,
  PlaceState,
  RouteResultState,
  SearchResult,
  UtilityPlaceSlot,
  VayuLokExternalLocation,
  VayuLokLiveProps,
  WeatherAlertRow,
  WeatherDay,
  WeatherHour,
  WeatherPeriodDetail,
  WeatherState,
  WorldTimeDestination,
} from './VayuLokLive.types';
import {
  AQI_HEATMAP_TILE_BASE,
  airHeatmapLayers,
  type AirHeatmapType,
  DEFAULT_LOCATION_TIME,
  DEFAULT_PLACE,
  DEFAULT_WORLD_TIME_DESTINATION,
  weatherPrecipitationMapType,
  FALLBACK_CURRENCY_CODES,
  FX_API_BASE,
  FX_RATE_TTL_MS,
  INDIA_OVERVIEW_BOUNDS,
  LOCATION_MARKER_ICON,
  MAP_STYLES,
  MAPS_KEY,
  MATERIAL_SYMBOL_PATHS,
  PENDING_LOCATION_TIME,
  PM25_HEATMAP_MAP_TYPE,
  ROUTE_REQUEST_ENABLED,
  SEARCH_DEBOUNCE_MS,
  UNAVAILABLE_LOCATION_TIME,
  WEATHER_ALERT_REGION_CODES,
  WEATHER_MAP_TILE_BASE,
  WORLD_SEARCH_DEBOUNCE_MS,
  WORLD_SEARCH_MIN_CHARS,
  airPointFromApi,
  airQualityCategoryLabel,
  airStateFromApiData,
  reportedAirColor,
  formatTimelinePointLabel,
  formatTimelineDayLabel,
  formatTimelineHourLabel,
  formatCompactTimelinePointLabel,
  formatReferenceDate,
  weatherHoursOnDay,
  weatherHoursForDay,
  weatherForecastDayLabel,
  dailyForecastTemperatureRanges,
  aqiCategory,
  clamp,
  coordinatePlace,
  directDistanceKm,
  dominantPollutantLabel,
  formatHistoryPointLabel,
  formatLocationClock,
  formatLocationDate,
  formatPollutantValue,
  moonPhaseLabel,
  n,
  pruneReadingCache,
  apiTimestamp,
  relativeAgeLabel,
  routeDistanceLabel,
  routeDurationLabel,
  severityFromCategory,
  timeZoneShortLabel,
  unitTermLabel,
  weatherHourFromApi,
  weatherStateFromApiData,
  worldDateTimeInput,
  worldTimeDifference,
  worldTimeOffsetLabel,
  worldDayDifferenceLabel,
  windDirection,
  windUnitLabel,
} from './VayuLokLive.helpers';

// Re-export the public type surface unchanged so existing import sites keep resolving.
export type { VayuLokExternalLocation };


/** Presentation only: keep reported AQI categories and scales distinct. */
function readingTone( reading: { aqi: number; word: string; indexCode?: string } ): string {
  if ( reading.indexCode === 'ind_cpcb' && reading.aqi > 400 ) return 'severe';
  return severityFromCategory( reading.word ) || ( reading.indexCode === 'ind_cpcb' ? aqiCategory( reading.aqi ).sev : 'unknown' );
}
function utcOffsetLabel( minutes: number | null ): string {
  if ( minutes === null ) return '';
  const abs = Math.abs( minutes );
  return `UTC${minutes < 0 ? '−' : '+'}${String( Math.floor( abs / 60 ) ).padStart( 2, '0' )}:${String( abs % 60 ).padStart( 2, '0' )}`;
}

// Decorative line icons for the existing current-weather fields. No icon font
// or additional dependency; values and availability remain provider-driven.
const WEATHER_METRIC_ICON_PATHS: Record<string, string> = {
  'Feels like': 'M9 14.8V5a3 3 0 0 1 6 0v9.8a5 5 0 1 1-6 0ZM12 9v8m0 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  Humidity: 'M12 3C10 7 5 11 5 15a7 7 0 0 0 14 0c0-4-5-8-7-12ZM8 15a4 4 0 0 0 4 4',
  Wind: 'M3 8h13a3 3 0 1 0-3-3M2 12h19a2 2 0 1 1-2 2M4 16h9a3 3 0 1 1-3 3',
  Visibility: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  'Day range': 'M6 4v16m-4-4 4 4 4-4M18 20V4m-4 4 4-4 4 4',
  'Rain chance': 'M6 14a4 4 0 1 1 0-8 6 6 0 0 1 11 2 3 3 0 1 1 1 6H6ZM8 17l-1 3m6-3-1 3m6-3-1 3',
  'Precipitation chance': 'M6 14a4 4 0 1 1 0-8 6 6 0 0 1 11 2 3 3 0 1 1 1 6H6ZM8 17l-1 3m6-3-1 3m6-3-1 3',
  'Thunderstorm chance': 'M6 14a4 4 0 1 1 0-8 6 6 0 0 1 11 2 3 3 0 1 1 1 6H6M13 13l-4 5h4l-2 4',
  'Sea-level pressure': 'M4 19a9 9 0 1 1 16 0H4ZM12 15l4-5M5 12h2m5-6v2m5 4h2',
  'UV index': 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  Pressure: 'M4 19a9 9 0 1 1 16 0H4ZM12 15l4-5M5 12h2m5-6v2m5 4h2',
  'Cloud cover': 'M6 18a4 4 0 1 1 0-8 6 6 0 0 1 11-2 5 5 0 1 1 1 10Z',
};

// Retain the legacy layout only as an explicit rollback option.
const LEGACY_MAP_ENABLED = process.env.NEXT_PUBLIC_NANO_CLIMATE_LEGACY_MAP === 'true';
const VayuLokLive: React.FC<VayuLokLiveProps> = ( { mode: suppliedMode, onModeChange, externalLocation = null, onClimateClockChange, hero, heroClock } ) => {
  const mode = suppliedMode ?? 'air';
  const controlledMode = suppliedMode !== undefined && Boolean( onModeChange );
  // Load the owner-selected local destination immediately so the map and live panels
  // are useful on first paint; search/recent-place selection replaces this destination.
  const [ place, setPlace ] = useState<PlaceState>( DEFAULT_PLACE );
  const [ hasSelection, setHasSelection ] = useState( true );
  const [ localDetailTab, setLocalDetailTab ] = useState<'air' | 'weather'>( mode );
  const detailTab = controlledMode ? mode : localDetailTab;
  const selectDetailTab = useCallback( ( next: 'air' | 'weather' ) => {
    if ( !controlledMode ) setLocalDetailTab( next );
    onModeChange?.( next );
  }, [ controlledMode, onModeChange ] );
  // Nano Climate's weather/AQI map is below the hero. Defer paid Google calls until
  // the visitor is approaching this real map, not on every landing-page view.
  const [ mapViewRequested, setMapViewRequested ] = useState( false );
  // Readings and the map canvas have independent demand. On mobile, the map is below the hero and current reading.
  const [ mapCanvasRequested, setMapCanvasRequested ] = useState( false );
  // A precipitation selection is explicit for this location only. A new search
  // starts at the standard map, even when the new location supports tiles.
  const weatherLayerLocation = place.lat + ':' + place.lng + ':' + ( place.regionCode || '' );
  const [ precipitationLocation, setPrecipitationLocation ] = useState( '' );
  const weatherMapLayer = precipitationLocation === weatherLayerLocation ? 'precipitation' : 'base';
  const [ streetViewVisible, setStreetViewVisible ] = useState( false );
  const [ streetViewNotice, setStreetViewNotice ] = useState( '' );
  const [ mapLifecycle, setMapLifecycle ] = useState<MapLifecycle>( 'loading' );
  const mapVisible = mapLifecycle === 'painting' || mapLifecycle === 'ready';
  const mapReady = mapLifecycle === 'ready';
  const mapFailed = mapLifecycle === 'failed';
  const mapAttemptRef = useRef( 0 );
  const [ searchStatus, setSearchStatus ] = useState<'idle' | 'searching' | 'no-results' | 'unavailable'>( 'idle' );

  const [ air, setAir ] = useState<AirState | null>( null );
  const [ weather, setWeather ] = useState<WeatherState | null>( null );
  const [ weatherHourly, setWeatherHourly ] = useState<WeatherHour[]>( [] );
  const [ weatherHistory, setWeatherHistory ] = useState<WeatherHour[]>( [] );
  // Daily data is valid only for the request location, even during rapid selection.
  const weatherDailyLocation = `${place.lat.toFixed( 4 )},${place.lng.toFixed( 4 )}:${place.regionCode || ''}`;
  const [ weatherDailyResult, setWeatherDailyResult ] = useState<{ key: string; rows: WeatherDay[] } | null>( null );
  const weatherDaily = useMemo( () => dailyRowsForLocation( weatherDailyResult, weatherDailyLocation ), [ weatherDailyResult, weatherDailyLocation ] );
  const [ weatherAlerts, setWeatherAlerts ] = useState<WeatherAlertRow[]>( [] );
  const [ weatherAlertStatus, setWeatherAlertStatus ] = useState<'idle' | 'loading' | 'active' | 'none' | 'unsupported' | 'error'>( 'idle' );
  const [ airForecast, setAirForecast ] = useState<AirPoint[]>( [] );
  const [ airForecastHours, setAirForecastHours ] = useState<24 | 48 | 96>( 24 );
  const [ airForecastInspectIdx, setAirForecastInspectIdx ] = useState( 0 );
  // Keep independent selections through tab switches and temporary loading states.
  const [ airForecastMetric, setAirForecastMetric ] = useState( 'aqi' );
  const [ airHistoryMetric, setAirHistoryMetric ] = useState( 'aqi' );
  const [ weatherForecastMetric, setWeatherForecastMetric ] = useState( 'temp' );
  const [ weatherHistoryMetric, setWeatherHistoryMetric ] = useState( 'temp' );
  // Weather tab UI state: hourly range + inspected hour, inspected day, and the history metric.
  const [ weatherHours, setWeatherHours ] = useState<WeatherForecastHours>( 24 );
  const [ weatherForecastPeriod, setWeatherForecastPeriod ] = useState<0 | WeatherForecastHours>( 0 );
  const [ selectedDayTime, setSelectedDayTime ] = useState<number | null>( null );
  const [ climateUnits, setClimateUnits ] = useState<ClimateUnits>( 'metric' );
  useEffect( () => {
    try { if ( window.localStorage.getItem( CLIMATE_UNITS_KEY ) === 'imperial' ) setClimateUnits( 'imperial' ); } catch { /* storage unavailable */ }
  }, [] );
  const chooseUnits = ( units: ClimateUnits ) => {
    setClimateUnits( units );
    try { window.localStorage.setItem( CLIMATE_UNITS_KEY, units ); } catch { /* session only */ }
  };
  const measure = ( value: number | undefined, unit: string, difference = false, withUnit = true ) => formatClimateMeasure( value, unit, climateUnits, difference, withUnit );
  const temperatureUnit = climateUnit( '°C', climateUnits );
  const sharedHashRef = useRef( '' );
  const [ sharedLocationNotice, setSharedLocationNotice ] = useState( '' );
  const [ weatherForecastLoading, setWeatherForecastLoading ] = useState( false );
  const [ extendedWeatherAvailable, setExtendedWeatherAvailable ] = useState( false );
  const [ weatherForecastIncomplete, setWeatherForecastIncomplete ] = useState( false );
  const [ weatherHistoryLoading, setWeatherHistoryLoading ] = useState( false );
  const [ forecastRetry, setForecastRetry ] = useState( 0 );
  const [ historyRetry, setHistoryRetry ] = useState( 0 );
  const [ weatherHistoryRetry, setWeatherHistoryRetry ] = useState( 0 );
  const shortWeatherCoverage = [ 'JP', 'KR' ].includes( String( place.regionCode || '' ).toUpperCase() );
  const weatherRequestHours = ( shortWeatherCoverage && weatherHours > 72 ? 72 : weatherHours ) as WeatherForecastHours;
  const [ weatherHourInspectIdx, setWeatherHourInspectIdx ] = useState<number | null>( 0 );
  const [ weatherHistoryInspectIdx, setWeatherHistoryInspectIdx ] = useState<number | null>( null );
  // Explicit Air-forecast state machine so the section can show loading skeletons, the real
  // strip, an honest "no rows" empty state, or a concise error - instead of silently rendering
  // nothing when the forecast:lookup request fails. 'idle' is the pre-selection resting state.
  const [ airForecastStatus, setAirForecastStatus ] = useState<'idle' | 'loading' | 'success' | 'empty' | 'error'>( 'idle' );
  const [ airHistory, setAirHistory ] = useState<AirPoint[]>( [] );
  // Start with 24h history for a lighter first load; 7d remains available on demand.
  // The 30-day range is explicit opt-in, bounded by the existing eight-page guard.
  const [ historyRange, setHistoryRange ] = useState<24 | 168 | 720>( 24 );
  const [ airHistoryRequested, setAirHistoryRequested ] = useState( false );
  const [ weatherHistoryRequested, setWeatherHistoryRequested ] = useState( false );
  const [ historyLoading, setHistoryLoading ] = useState( false );
  const [ historyIncomplete, setHistoryIncomplete ] = useState( false );
  const [ dataLoading, setDataLoading ] = useState( false );
  const [ airRateLimited, setAirRateLimited ] = useState( false );
  const [ weatherRateLimited, setWeatherRateLimited ] = useState( false );
  const airCanLoadExtended = detailTab !== 'air' || Boolean( air );
  const historyPanelAvailable = detailTab === 'air' ? Boolean( air ) : Boolean( weather );
  const [ refreshNonce, setRefreshNonce ] = useState( 0 );
  const [ weatherHistoryFetchedAt, setWeatherHistoryFetchedAt ] = useState<number | null>( null );
  const [ mapCandidate, setMapCandidate ] = useState<PlaceState | null>( null );
  const [ addressDescriptor, setAddressDescriptor ] = useState( '' );
  const [ locationTime, setLocationTime ] = useState<LocationTimeState>( DEFAULT_LOCATION_TIME );
  // Static export and the first browser render must agree. Advance to the real clock immediately
  // after hydration; live time continues to refresh every 30 seconds.
  const [ clockNow, setClockNow ] = useState<number | null>( null );

  // Search combobox state.
  const [ query, setQuery ] = useState( '' );
  const [ results, setResults ] = useState<SearchResult[]>( [] );
  const [ open, setOpen ] = useState( false );
  const [ active, setActive ] = useState( -1 );

  // Both utilities remain mounted below either climate mode; currency loading is deferred.
  const [ currencyReady, setCurrencyReady ] = useState( false );
  const [ healthPersonaId, setHealthPersonaId ] = useState( 'general' );
  const [ utilityQueries, setUtilityQueries ] = useState<Record<UtilityPlaceSlot, string>>( {
    'world-from': '', 'world-to': '', 'route-from': '', 'route-to': '',
  } );
  const [ utilityResults, setUtilityResults ] = useState<SearchResult[]>( [] );
  const [ utilityOpenSlot, setUtilityOpenSlot ] = useState<UtilityPlaceSlot | null>( null );
  const [ utilityActive, setUtilityActive ] = useState( -1 );
  const [ utilitySearchStatus, setUtilitySearchStatus ] = useState<'idle' | 'searching' | 'no-results' | 'unavailable'>( 'idle' );
  const [ worldSource, setWorldSource ] = useState<WorldTimeDestination | null>( null );
  const [ worldDestination, setWorldDestination ] = useState<WorldTimeDestination>( DEFAULT_WORLD_TIME_DESTINATION );
  const [ routeFrom, setRouteFrom ] = useState<PlaceState | null>( null );
  const [ routeTo, setRouteTo ] = useState<PlaceState | null>( null );
  const [ routeResult, setRouteResult ] = useState<RouteResultState | null>( null );
  const [ routeLoading, setRouteLoading ] = useState( false );
  const [ routeError, setRouteError ] = useState( false );

  const [ fxAmount, setFxAmount ] = useState( '1' );
  const [ fxBase, setFxBase ] = useState( 'USD' );
  const [ fxQuote, setFxQuote ] = useState( 'INR' );
  // Currency choices come from the rate provider when the converter approaches the viewport.
  // The compact fallback list is provider-safe and keeps the control usable if that catalogue
  // request is temporarily unavailable. No browser-wide Intl catalogue is exposed.
  const [ currencyCodes, setCurrencyCodes ] = useState<string[]>( FALLBACK_CURRENCY_CODES );
  const currencyCodeSet = useMemo( () => new Set( currencyCodes ), [ currencyCodes ] );
  const [ fxRate, setFxRate ] = useState<FxRateState | null>( null );
  const [ fxLoading, setFxLoading ] = useState( false );
  const [ fxError, setFxError ] = useState( false );
  const [ deferredDataReady, setDeferredDataReady ] = useState( false );

  // Bumped by the map-failed "Try again" button to re-run the map init + timeout effects.
  const [ mapInitNonce, setMapInitNonce ] = useState( 0 );

  // Choose a palette without loading tiles. Only the explicit switch enables it.
  const [ layer, setLayer ] = useState<AirHeatmapType | null>( null );
  const [ airLayerChoice, setAirLayerChoice ] = useState<AirHeatmapType>( PM25_HEATMAP_MAP_TYPE );
  const availableAirLayers = airHeatmapLayers( place.regionCode );
  const chosenAirLayer = availableAirLayers.find( item => item.key === airLayerChoice )?.key ?? PM25_HEATMAP_MAP_TYPE;
  const activeAirLayer = availableAirLayers.find( item => item.key === layer );
  const chooseAirLayer = ( value: AirHeatmapType ) => {
    if ( !availableAirLayers.some( item => item.key === value ) ) return;
    setAirLayerChoice( value );
    if ( activeAirLayer ) setLayer( value );
  };

  // Health Recommendations: which persona's advisory is shown under the Air panel. Defaults
  // to the Elderly persona (index 1) per the reference design. Pure UI state - no fetch.
  // Touch/pointer/keyboard inspection is the Hourly History navigation; no separate arrow pager.
  const [ historyInspectIdx, setHistoryInspectIdx ] = useState<number | null>( null );

  const mapRegionRef = useRef<HTMLElement | null>( null );
  const sideMapRegionRef = useRef<HTMLElement | null>( null );
  const mapHost = useRef<HTMLDivElement | null>( null );
  const mapRef = useRef<unknown>( null );
  // Neutral map camera; no place is selected until the visitor acts.
  // Do not zoom into the default example city when the initial map is fitted to
  // India. Only an explicit new place selection should change that camera.
  const framedPlaceRef = useRef<PlaceState | null>( DEFAULT_PLACE );
  // Bumped by every selection, map or search. A step that finishes later (a reverse geocode,
  // Place details) applies its result only if no newer selection has started since.
  const selectionSeqRef = useRef( 0 );
  // Discard old Places results if a newer query/selection has superseded them.
  const searchRequestSeqRef = useRef( 0 );
  const markerRef = useRef<unknown>( null );
  const markerCtorRef = useRef<( new ( opts: Record<string, unknown> ) => unknown ) | null>( null );
  const placesLibRef = useRef<Record<string, unknown> | null>( null );
  const autocompleteTokenRef = useRef<unknown>( null );
  const geocoder = useRef<unknown>( null );
  // Cache the last fetched values per "lat,lng" so re-selecting a place bills nothing.
  const cache = useRef<Record<string, { ts: number; air: AirState | null; weather: WeatherState | null }>>( {} );
  const forecastCache = useRef<Record<string, {
    airTs?: number;
    weatherTs?: number;
    extendedWeatherAvailable?: boolean;
    hourly: WeatherHour[];
    alerts: WeatherAlertRow[];
    alertStatus: 'idle' | 'loading' | 'active' | 'none' | 'unsupported' | 'error';
    airForecast: AirPoint[];
  }>>( {} );
  const dailyCache = useRef<Record<string, { ts: number; rows: WeatherDay[] }>>( {} );
  const historyCache = useRef<Record<string, { ts: number; points: AirPoint[] }>>( {} );
  const weatherHistoryCache = useRef<Record<string, { ts: number; rows: WeatherHour[] }>>( {} );
  const timeZoneCache = useRef<Record<string, LocationTimeState>>( {} );
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>( null );
  const utilitySearchTimer = useRef<ReturnType<typeof setTimeout> | null>( null );
  const utilitySearchSeqRef = useRef( 0 );
  const utilityAutocompleteTokenRef = useRef<unknown>( null );
  const fxRateCache = useRef<Record<string, FxRateState>>( {} );
  const fxRequestSeqRef = useRef( 0 );
  const currencyCatalogLoadedRef = useRef( false );
  const currencyPanelRef = useRef<HTMLElement | null>( null );
  const historyPanelRef = useRef<HTMLElement | null>( null );
  // A documented provider tile overlay is constructed only when explicitly selected,
  // and detached on map/mode changes or unmount. The keyless path never constructs it.
  //
  // NOTE: Google's heatmap MapType enum exposes global UAQI and PM2.5 plus regional AQI palettes;
  // it does NOT expose PM10/NO2/O3 pollutant heatmap tiles. Use the documented allowlist rather than
  // inventing unsupported map types. The retired deck.gl and NOAA/Zarr paths are no longer part
  // of this component or its dependency tree.
  const heatmapOverlayRef = useRef<unknown>( null );
  const heatmapOpacityRef = useRef( 64 );
  const [ heatmapOpacity, setHeatmapOpacity ] = useState( 64 );
  const weatherOverlayRef = useRef<unknown>( null );
  const alertBoundaryFeaturesRef = useRef<unknown[]>( [] );
  const [ activeAlertBoundaryId, setActiveAlertBoundaryId ] = useState<string | null>( null );

  useEffect( () => {
    const syncClock = () => setClockNow( Date.now() );
    const resumeClock = () => { if ( document.visibilityState !== 'hidden' ) syncClock(); };
    syncClock();
    const timer = window.setInterval( syncClock, 30_000 );
    // Web pages and native WebViews may suspend timers while backgrounded.
    document.addEventListener( 'visibilitychange', resumeClock );
    window.addEventListener( 'pageshow', resumeClock );
    window.addEventListener( 'focus', resumeClock );
    return () => {
      window.clearInterval( timer );
      document.removeEventListener( 'visibilitychange', resumeClock );
      window.removeEventListener( 'pageshow', resumeClock );
      window.removeEventListener( 'focus', resumeClock );
    };
  }, [] );

  // Preserve early current readings and location data; load the expensive map JS only
  // when the actual canvas approaches the viewport, or a provider search needs it.
  useEffect( () => {
    const target = mapRegionRef.current;
    const requestReadings = () => {
      setMapViewRequested( true );
      if ( LEGACY_MAP_ENABLED ) setMapCanvasRequested( true );
    };
    if ( !target || typeof IntersectionObserver === 'undefined' ) {
      requestReadings();
      return;
    }
    const observer = new IntersectionObserver( entries => {
      if ( entries.some( entry => entry.isIntersecting ) ) {
        requestReadings();
        observer.disconnect();
      }
    }, { rootMargin: '480px 0px', threshold: 0.01 } );
    observer.observe( target );
    return () => observer.disconnect();
  }, [] );

  useEffect( () => {
    if ( LEGACY_MAP_ENABLED || mapCanvasRequested || !MAPS_KEY ) return;
    const target = sideMapRegionRef.current;
    const requestCanvas = () => {
      setMapViewRequested( true );
      setMapCanvasRequested( true );
    };
    if ( !target || typeof IntersectionObserver === 'undefined' ) {
      requestCanvas();
      return;
    }
    const observer = new IntersectionObserver( entries => {
      if ( entries.some( entry => entry.isIntersecting ) ) {
        requestCanvas();
        observer.disconnect();
      }
    }, { rootMargin: '120px 0px', threshold: 0.01 } );
    observer.observe( target );
    return () => observer.disconnect();
  }, [ mapCanvasRequested ] );

  // Load only the active mode's history, once its real section approaches the
  // viewport. Longer Air ranges still require a range selection. Location reset
  // clears the request state, so a different city cannot show previous readings.
  useEffect( () => {
    const target = historyPanelRef.current;
    if ( !target || !historyPanelAvailable || !hasSelection || !MAPS_KEY ||
      ( detailTab === 'air' ? airHistoryRequested : weatherHistoryRequested ) ) return;
    const request = () => {
      if ( detailTab === 'air' ) { setHistoryLoading( true ); setAirHistoryRequested( true ); }
      else { setWeatherHistoryLoading( true ); setWeatherHistoryRequested( true ); }
    };
    if ( typeof IntersectionObserver === 'undefined' ) { request(); return; }
    const observer = new IntersectionObserver( entries => {
      if ( entries.some( entry => entry.isIntersecting ) ) { observer.disconnect(); request(); }
    }, { rootMargin: '320px 0px', threshold: 0.01 } );
    observer.observe( target );
    return () => observer.disconnect();
  }, [ detailTab, place, historyPanelAvailable, hasSelection, airHistoryRequested, weatherHistoryRequested ] );

  // Keep first paint light. Forecast/history panels are below the immediate "Now" experience,
  // so start those larger requests only when the browser has breathing room.
  useEffect( () => {
    if ( typeof window === 'undefined' ) return;
    const idleWindow = window as typeof window & {
      requestIdleCallback?: ( cb: () => void, options?: { timeout?: number } ) => number;
      cancelIdleCallback?: ( id: number ) => void;
    };
    if ( idleWindow.requestIdleCallback ) {
      const id = idleWindow.requestIdleCallback( () => setDeferredDataReady( true ), { timeout: 1800 } );
      return () => idleWindow.cancelIdleCallback?.( id );
    }
    const id = window.setTimeout( () => setDeferredDataReady( true ), 450 );
    return () => window.clearTimeout( id );
  }, [] );

  useEffect( () => {
    if ( !controlledMode ) setLocalDetailTab( mode );
  }, [ mode, controlledMode ] );

  const resetLocationReadings = useCallback( () => {
    setAir( null );
    setWeather( null );
    setAirRateLimited( false );
    setWeatherRateLimited( false );
    setDataLoading( Boolean( MAPS_KEY ) );
    setHistoryLoading( false );
    setHistoryIncomplete( false );
    setAirForecast( [] );
    setWeatherHourly( [] );
    setWeatherHours( 24 );
    setWeatherForecastPeriod( 0 );
    setExtendedWeatherAvailable( false );
    setSelectedDayTime( null );
    setWeatherForecastLoading( false );
    setWeatherForecastIncomplete( false );
    setWeatherHistoryLoading( false );
    setWeatherDailyResult( null );
    setLayer( null );
    setAirLayerChoice( PM25_HEATMAP_MAP_TYPE );
    setPrecipitationLocation( '' );
    setWeatherAlerts( [] );
    setWeatherAlertStatus( 'idle' );
    setAirForecastStatus( 'idle' );
    setAirHistory( [] );
    setHistoryRange( 24 );
    setAirHistoryRequested( false );
    setWeatherHistoryRequested( false );
    setWeatherHistory( [] );
    setWeatherHistoryFetchedAt( null );
    setHistoryInspectIdx( null );
    setWeatherHistoryInspectIdx( null );
    setAirForecastInspectIdx( 0 );
    setWeatherHourInspectIdx( null );
    setLocationTime( PENDING_LOCATION_TIME );
  }, [] );

  useEffect( () => {
    if ( !externalLocation || !Number.isFinite( externalLocation.lat ) || !Number.isFinite( externalLocation.lng ) ) return;
    const next: PlaceState = {
      name: externalLocation.name,
      addr: externalLocation.addr || externalLocation.name,
      lat: externalLocation.lat,
      lng: externalLocation.lng,
      ...( externalLocation.regionCode ? { regionCode: externalLocation.regionCode } : {} ),
    };
    ++selectionSeqRef.current;
    ++searchRequestSeqRef.current;
    if ( searchTimer.current ) clearTimeout( searchTimer.current );
    setMapViewRequested( true );
    setMapCanvasRequested( true );
    resetLocationReadings();
    setPlace( next );
    setHasSelection( true );
    setMapCandidate( null );
    setQuery( '' );
    setResults( [] );
    setOpen( false );
    setActive( -1 );
    setSearchStatus( 'idle' );
  }, [ externalLocation, resetLocationReadings ] );

  // Reset inspected history only when its identity really changes. Resetting on every array
  // reference change races with a click that lands as an async history response settles.
  useEffect( () => {
    setHistoryInspectIdx( null );
  }, [ place.lat, place.lng, historyRange ] );

  useEffect( () => {
    setHistoryInspectIdx( current => (
      current != null && current >= airHistory.length ? null : current
    ) );
  }, [ airHistory.length ] );

  useEffect( () => {
    setWeatherHistoryInspectIdx( null );
  }, [ place.lat, place.lng ] );

  useEffect( () => {
    setWeatherHistoryInspectIdx( current => (
      current != null && current >= weatherHistory.length ? null : current
    ) );
  }, [ weatherHistory.length ] );

  useEffect( () => {
    setAirForecastInspectIdx( 0 );
  }, [ place.lat, place.lng, airForecastHours ] );

  useEffect( () => {
    setWeatherHourInspectIdx( weatherHourly.length ? 0 : null );
  }, [ place.lat, place.lng, selectedDayTime, weatherHours, weatherHourly.length ] );

  useEffect( () => {
    if ( !MAPS_KEY || !hasSelection || !mapViewRequested || typeof window === 'undefined' ) {
      setLocationTime( DEFAULT_LOCATION_TIME );
      return;
    }

    const localZone = localCityTimeZone( { lat: place.lat, lng: place.lng } );
    if ( localZone ) {
      setLocationTime( { timeZoneId: localZone, timeZoneName: localZone, shortLabel: timeZoneShortLabel( localZone, localZone ), source: 'fixed' } );
      return;
    }

    // Every supported Indian location uses IST with no daylight-saving change.
    // Don't bill Google's Time Zone API for an already-known Indian zone.
    if ( ( place.regionCode || '' ).toUpperCase() === 'IN' ) {
      setLocationTime( DEFAULT_LOCATION_TIME );
      return;
    }

    const cacheKey = `${place.lat.toFixed( 4 )},${place.lng.toFixed( 4 )}`;
    const cached = timeZoneCache.current[ cacheKey ];
    if ( cached ) {
      setLocationTime( cached );
      return;
    }

    const isIndia = ( place.regionCode || '' ).toUpperCase() === 'IN';
    // IST is an immediate truthful fallback only for Indian places.
    setLocationTime( isIndia ? DEFAULT_LOCATION_TIME : PENDING_LOCATION_TIME );
    const ac = new AbortController();
    const timestamp = Math.floor( Date.now() / 1000 );
    const params = new URLSearchParams( {
      location: `${place.lat},${place.lng}`,
      timestamp: String( timestamp ),
      key: MAPS_KEY,
    } );

    void fetch( `https://maps.googleapis.com/maps/api/timezone/json?${params.toString()}`, { signal: ac.signal, cache: 'no-store' } )
      .then( async res => res.ok ? res.json() : null )
      .then( data => {
        if ( ac.signal.aborted ) return;
        if ( data?.status !== 'OK' || typeof data?.timeZoneId !== 'string' ) {
          setLocationTime( isIndia ? DEFAULT_LOCATION_TIME : UNAVAILABLE_LOCATION_TIME );
          return;
        }
        const timeZoneName = typeof data.timeZoneName === 'string' ? data.timeZoneName : data.timeZoneId;
        const next: LocationTimeState = {
          timeZoneId: data.timeZoneId,
          timeZoneName,
          shortLabel: timeZoneShortLabel( data.timeZoneId, timeZoneName ),
          source: 'google',
        };
        timeZoneCache.current[ cacheKey ] = next;
        setLocationTime( next );
      } )
      .catch( () => {
        if ( !ac.signal.aborted ) setLocationTime( isIndia ? DEFAULT_LOCATION_TIME : UNAVAILABLE_LOCATION_TIME );
      } );

    return () => ac.abort();
  }, [ place.lat, place.lng, hasSelection, mapViewRequested, place.regionCode ] );

  const clearAlertBoundary = useCallback( () => {
    const map = mapRef.current as { data?: { remove?: ( feature: unknown ) => void } } | null;
    if ( map?.data?.remove ) {
      alertBoundaryFeaturesRef.current.forEach( feature => map.data?.remove?.( feature ) );
    }
    alertBoundaryFeaturesRef.current = [];
    setActiveAlertBoundaryId( null );
  }, [] );

  const showAlertBoundary = useCallback( ( alert: WeatherAlertRow ) => {
    if ( !alert.polygon ) return;
    const map = mapRef.current as {
      data?: {
        addGeoJson?: ( geo: Record<string, unknown> ) => unknown[];
        setStyle?: ( style: Record<string, unknown> ) => void;
        remove?: ( feature: unknown ) => void;
      };
      fitBounds?: ( bounds: { north: number; south: number; east: number; west: number }, padding?: number ) => void;
    } | null;
    if ( !map?.data?.addGeoJson ) return;

    try {
      alertBoundaryFeaturesRef.current.forEach( feature => map.data?.remove?.( feature ) );
      const geometry = JSON.parse( alert.polygon ) as { type?: string; coordinates?: unknown };
      if ( !geometry || ![ 'Polygon', 'MultiPolygon', 'Feature' ].includes( String( geometry.type || '' ) ) ) return;
      const feature = geometry.type === 'Feature'
        ? geometry as unknown as Record<string, unknown>
        : { type: 'Feature', properties: { alertId: alert.id }, geometry };
      const added = map.data.addGeoJson( feature );
      alertBoundaryFeaturesRef.current = Array.isArray( added ) ? added : [];
      map.data.setStyle?.( {
        fillColor: '#d1f470',
        fillOpacity: .2,
        strokeColor: '#1a1a1a',
        strokeOpacity: .9,
        strokeWeight: 2,
      } );

      const points: [ number, number ][] = [];
      const walk = ( value: unknown ) => {
        if ( Array.isArray( value ) && value.length >= 2 && typeof value[ 0 ] === 'number' && typeof value[ 1 ] === 'number' ) {
          points.push( [ value[ 0 ], value[ 1 ] ] );
          return;
        }
        if ( Array.isArray( value ) ) value.forEach( walk );
      };
      walk( geometry.coordinates );
      if ( points.length && map.fitBounds ) {
        const lngs = points.map( point => point[ 0 ] );
        const lats = points.map( point => point[ 1 ] );
        map.fitBounds( {
          north: Math.max( ...lats ),
          south: Math.min( ...lats ),
          east: Math.max( ...lngs ),
          west: Math.min( ...lngs ),
        }, 36 );
      }
      setActiveAlertBoundaryId( alert.id );
    } catch {
      clearAlertBoundary();
    }
  }, [ clearAlertBoundary ] );

  useEffect( () => {
    setMapCandidate( null );
    setAddressDescriptor( '' );
    clearAlertBoundary();
  }, [ place.lat, place.lng, clearAlertBoundary ] );

  useEffect( () => {
    if ( !MAPS_KEY || !mapCanvasRequested || mapReady ) return;
    const attempt = mapAttemptRef.current;
    const id = window.setTimeout( () => {
      if ( mapAttemptRef.current === attempt ) setMapLifecycle( state => transitionMapLifecycle( state, 'timeout' ) );
    }, 12_000 );
    return () => window.clearTimeout( id );
  }, [ mapReady, mapInitNonce, mapCanvasRequested ] );

  /* ---------------------------------------------------------------------------------
     MAP. Fires on load WHEN a key is present. The Maps JS script is injected once per
     document with id 'gmaps-js' and reused across remounts, exactly as ContactLocation.
     Guarded by `if(!MAPS_KEY) return;` so no key means no script and no map. */
  useEffect( () => {
    if ( !MAPS_KEY || !mapCanvasRequested || typeof window === 'undefined' ) return;
    const w = window as unknown as {
      google?: { maps?: Record<string, unknown> & {
        importLibrary?: ( name: string ) => Promise<Record<string, unknown>>;
      } };
      __wecareVayuLokMapReady?: () => void;
    };

    let cancelled = false;
    const attempt = mapAttemptRef.current;
    const isCurrent = () => !cancelled && mapAttemptRef.current === attempt;
    let initializedHost: HTMLDivElement | null = null;
    let observedScript: HTMLScriptElement | null = null;
    const fail = () => { if ( isCurrent() ) setMapLifecycle( state => transitionMapLifecycle( state, 'failure' ) ); };
    const onScriptError = () => {
      if ( observedScript ) observedScript.dataset.wcMapsBootstrap = 'failed';
      fail();
    };
    const cleanup = () => {
      cancelled = true;
      observedScript?.removeEventListener( 'error', onScriptError );
      ( initializedHost as ( HTMLDivElement & { __vlCleanup?: () => void } ) | null )?.__vlCleanup?.();
      if ( initializedHost ) {
        ( markerRef.current as { setMap?: ( map: null ) => void } | null )?.setMap?.( null );
        markerRef.current = null;
        mapRef.current = null;
      }
    };

    // Wait up to ~5s for the canvas ref to attach. The effect can fire its init
    // before React has painted the conditionally-rendered map canvas, in which case
    // mapHost.current is still null; bailing then left a blank map with no error.
    const waitForHost = async (): Promise<HTMLDivElement | null> => {
      for ( let i = 0; i < 50; i++ ) {
        if ( !isCurrent() ) return null;
        if ( mapHost.current ) return mapHost.current;
        await new Promise( r => setTimeout( r, 100 ) );
      }
      return mapHost.current;
    };

    // For our loader use Google's documented callback; a remount may instead
    // inherit an already-ready SDK or a different page's pending loader.
    // Keep polling through the visible watchdog so slow bootstrap can recover
    // without a reload. A confirmed script error terminates this attempt.
    const waitForMaps = async () => {
      for ( let i = 0; i < 200; i++ ) {
        if ( !isCurrent() || observedScript?.dataset.wcMapsBootstrap === 'failed' ) return null;
        const g = w.google?.maps;
        const waitingForCallback = observedScript?.dataset.wcMapsBootstrap === 'loading';
        if ( g && !waitingForCallback && ( typeof g.importLibrary === 'function' || typeof g.Map === 'function' ) ) return g;
        await new Promise( r => setTimeout( r, 100 ) );
      }
      return null;
    };

    const init = async () => {
      const g = await waitForMaps();
      if ( !isCurrent() ) return;
      if ( !g ) { fail(); return; }
      const host = await waitForHost();
      if ( !isCurrent() ) return;
      if ( !host ) { fail(); return; }

      // WITH loading=async, the google.maps namespace can exist before the Map
      // constructor is populated. First paint imports ONLY the maps library.
      // Marker waits for tile readiness; Places waits for typing; Geocoding waits
      // for an actual suggestion selection. Fall back to a legacy Map constructor
      // only for older loaders that already populated it.
      type MapsCtors = {
        Map: new ( el: HTMLElement, opts: Record<string, unknown> ) => unknown;
      };
      // The maps library is the only library allowed on the critical map path.
      const imp = async ( name: string ): Promise<Record<string, unknown> | null> => {
        try {
          return typeof g.importLibrary === 'function' ? await g.importLibrary( name ) : null;
        } catch { return null; }
      };

      const legacy = g as unknown as MapsCtors;
      const mapsLib = await imp( 'maps' );
      if ( !isCurrent() ) return;
      const MapCtor = ( mapsLib as { Map?: MapsCtors['Map'] } | null )?.Map || legacy.Map;
      if ( !MapCtor ) { fail(); return; } // no map constructor -> honest retry state

      // FIRST PAINT: only the maps library is allowed to block map construction.
      // Marker, Places and Geocoding are optional for the initial canvas, so loading them
      // serially here made "Loading map…" last for three unrelated network round trips.
      const map = new MapCtor( host, {
        // Match the approved reference composition: India prominent, Himalaya/China above,
        // Arabian Sea + Bay of Bengal below. The map has worldwide data, but its camera is
        // destination-driven: only search/recent-place selection moves it.
        center: LEGACY_MAP_ENABLED ? { lat: 22.9734, lng: 78.6569 } : { lat: place.lat, lng: place.lng },
        zoom: LEGACY_MAP_ENABLED ? 4 : 11,
        mapTypeId: 'roadmap',
        backgroundColor: '#ffffff',
        // The connected map supports cooperative pan/pinch and explicit point selection.
        // Ordinary page scrolling remains available. Legacy layout stays display-only.
        gestureHandling: LEGACY_MAP_ENABLED ? 'none' : 'cooperative',
        draggable: !LEGACY_MAP_ENABLED,
        scrollwheel: false,
        disableDoubleClickZoom: true,
        disableDefaultUI: true,
        zoomControl: false,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        scaleControl: false,
        rotateControl: false,
        cameraControl: false,
        keyboardShortcuts: !LEGACY_MAP_ENABLED,
        minZoom: 2,
        maxZoom: 16,
        clickableIcons: false,
        styles: MAP_STYLES,
      } );
      // On first load show the entire India region in the actual weather/AQI
      // Google map, whatever the viewport's aspect ratio. A fixed zoom can crop
      // India on mobile, and the default city's marker must not zoom in for us.
      if ( LEGACY_MAP_ENABLED ) ( map as {
        fitBounds?: ( bounds: typeof INDIA_OVERVIEW_BOUNDS, padding?: number ) => void;
      } ).fitBounds?.( INDIA_OVERVIEW_BOUNDS, 24 );
      initializedHost = host;
      framedPlaceRef.current = LEGACY_MAP_ENABLED ? DEFAULT_PLACE : null;
      mapRef.current = map;

      // Show the Google canvas as soon as the Map constructor succeeds. Google paints
      // base tiles progressively, so keeping the canvas at opacity:0 until `tilesloaded`
      // made a healthy map look stuck on "Loading map…". `mapReady` remains the stricter
      // tile-confirmed signal used by overlays and the 12s bad-key watchdog.
      requestAnimationFrame( () => {
        if ( isCurrent() ) setMapLifecycle( state => transitionMapLifecycle( state, 'paint' ) );
      } );

      const motionListeners: { remove?: () => void }[] = [];

      // No optional Google library is prefetched here. Keeping marker/Places/Geocoding
      // off the critical path reduces JS/network work while the base map is painting.

      // Map clicks only stage a point. Confirming the point uses the same existing
      // location-selection path as search, with no reverse geocoding on a click.

      // `tilesloaded` is now a HEALTH/READINESS signal, not a visibility gate. A refused
      // browser key can still construct a Map object while never delivering usable tiles;
      // keeping mapReady tied to this event preserves the existing 12s fallback watchdog.
      const mapWithEvents = map as {
        addListener?: ( eventName: string, handler: ( event?: unknown ) => void ) => { remove?: () => void };
        getStreetView?: () => { getVisible?: () => boolean; getStatus?: () => string; setOptions?: ( options: Record<string, boolean> ) => void; addListener?: ( eventName: string, handler: () => void ) => { remove?: () => void }; setVisible?: ( visible: boolean ) => void };
      };
      const panorama = !LEGACY_MAP_ENABLED ? mapWithEvents.getStreetView?.() : undefined;
      panorama?.setOptions?.( { enableCloseButton: true, fullscreenControl: false, zoomControl: false, panControl: false, motionTracking: false, motionTrackingControl: false } );
      if ( isCurrent() ) setStreetViewVisible( Boolean( panorama?.getVisible?.() ) );
      if ( panorama?.addListener ) motionListeners.push( panorama.addListener( 'status_changed', () => {
        if ( !isCurrent() || !panorama.getVisible?.() ) return;
        const status = panorama.getStatus?.();
        if ( status && status !== 'OK' ) {
          setStreetViewNotice( 'Street View is unavailable at this location.' );
          panorama.setVisible?.( false );
        }
      } ) || {} );
      if ( panorama?.addListener ) motionListeners.push( panorama.addListener( 'visible_changed', () => {
        if ( !isCurrent() ) return;
        const visible = Boolean( panorama.getVisible?.() );
        setStreetViewVisible( visible );
        if ( visible ) setMapCandidate( null );
      } ) || {} );
      if ( typeof mapWithEvents.addListener === 'function' ) {
        if ( !LEGACY_MAP_ENABLED ) {
          motionListeners.push( mapWithEvents.addListener( 'click', event => {
            if ( !isCurrent() || panorama?.getVisible?.() ) return;
            const point = ( event as { latLng?: { lat?: () => number; lng?: () => number } } | undefined )?.latLng;
            const lat = point?.lat?.(), lng = point?.lng?.();
            if ( typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite( lat ) || !Number.isFinite( lng ) ) return;
            const candidate = coordinatePlace( lat.toFixed( 5 ) + ', ' + lng.toFixed( 5 ) );
            if ( candidate ) setMapCandidate( candidate );
          } ) || {} );
        }
        let painted = false;
        motionListeners.push( mapWithEvents.addListener( 'tilesloaded', () => {
          if ( painted || !isCurrent() ) return;
          painted = true;
          requestAnimationFrame( () => {
            if ( isCurrent() ) setMapLifecycle( state => transitionMapLifecycle( state, 'tiles' ) );
          } );
        } ) || {} );
      }
      // No tilesloaded listener means readiness is unknown; keep the watchdog active.

      ( host as HTMLDivElement & { __vlCleanup?: () => void } ).__vlCleanup = () => {
        motionListeners.forEach( listener => listener.remove?.() );
      };
    };

    // init is async; rejected library imports and constructors have an honest fallback.
    const runInit = () => { void init().catch( fail ); };
    const ID = 'gmaps-js';
    const existing = document.getElementById( ID ) as HTMLScriptElement | null;
    const action = mapScriptAction( Boolean( w.google?.maps ), Boolean( existing ), existing?.dataset.wcMapsBootstrap === 'failed' );
    if ( action === 'use-sdk' || action === 'reuse' ) {
      // Observe a pending shared script without inserting a second copy.
      if ( existing?.dataset.wcMapsBootstrap !== 'failed' ) {
        observedScript = existing;
        observedScript?.addEventListener( 'error', onScriptError );
      }
      runInit();
      return cleanup;
    }

    // Remove only a definitively failed network script with no SDK namespace.
    // A slow or already-initialized shared loader is never duplicated.
    if ( action === 'replace' ) existing?.remove();
    const script = document.createElement( 'script' );
    script.id = ID;
    script.async = true;
    script.dataset.wcMapsBootstrap = 'loading';
    const CALLBACK = '__wecareVayuLokMapReady';
    // The callback belongs to the script, not the component's effect; a route
    // remount can reuse the same in-flight loader without a stale React update.
    const ready = () => { script.dataset.wcMapsBootstrap = 'ready'; };
    w.__wecareVayuLokMapReady = ready;
    script.addEventListener( 'error', () => {
      script.dataset.wcMapsBootstrap = 'failed';
      if ( w.__wecareVayuLokMapReady === ready ) delete w.__wecareVayuLokMapReady;
    }, { once: true } );
    observedScript = script;
    script.addEventListener( 'error', onScriptError );
    // Keep the bootstrap lean. Optional libraries remain lazy. Neither this
    // callback nor a constructed map certifies actual tilesloaded readiness.
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent( MAPS_KEY )}&loading=async&v=beta&callback=${CALLBACK}`;
    document.head.appendChild( script );
    runInit();
    return cleanup;
    // mapInitNonce lets the map-failed "Try again" button re-run initialisation.
  }, [ mapInitNonce, mapCanvasRequested ] );

  // Reframe only the DEFAULT India overview after orientation/container resize.
  // Explicit city selections keep their chosen camera. No extra Maps API load.
  useEffect( () => {
    if ( !mapReady || typeof ResizeObserver === 'undefined' ) return;
    const host = mapHost.current;
    const map = mapRef.current as {
      fitBounds?: ( bounds: typeof INDIA_OVERVIEW_BOUNDS, padding?: number ) => void;
    } | null;
    if ( !host || !map?.fitBounds ) return;
    let width = host.clientWidth;
    let height = host.clientHeight;
    const observer = new ResizeObserver( entries => {
      const rect = entries[ 0 ]?.contentRect;
      if ( !rect || ( Math.abs( rect.width - width ) < 8 && Math.abs( rect.height - height ) < 8 ) ) return;
      width = rect.width;
      height = rect.height;
      if ( LEGACY_MAP_ENABLED && framedPlaceRef.current === DEFAULT_PLACE ) map.fitBounds?.( INDIA_OVERVIEW_BOUNDS, 24 );
    } );
    observer.observe( host );
    return () => observer.disconnect();
  }, [ mapReady ] );

  /* ---------------------------------------------------------------------------------
     GOOGLE AIR QUALITY HEATMAP TILES. An explicit selection uses a documented
     region-appropriate ImageMapType. The selected destination owns readings and forecasts
     independently of this optional map layer. */
  useEffect( () => {
    if ( !MAPS_KEY || !mapReady || !mapViewRequested || !hasSelection || typeof window === 'undefined' ) return;

    const map = mapRef.current;

    // Detach the PM2.5 heatmap ImageMapType from map.overlayMapTypes idempotently. overlayMapTypes
    // is an MVCArray; remove this exact instance by index so unrelated overlays are untouched,
    // and null the ref so a later toggle-on re-pushes exactly one (never a duplicate).
    const detachHeatmap = () => {
      const overlay = heatmapOverlayRef.current;
      if ( !overlay ) return;
      const omt = ( map as { overlayMapTypes?: {
        getLength?: () => number;
        getAt?: ( i: number ) => unknown;
        removeAt?: ( i: number ) => unknown;
        clear?: () => void;
      } } | null )?.overlayMapTypes;
      if ( omt ) {
        if ( typeof omt.getLength === 'function' && typeof omt.getAt === 'function' && typeof omt.removeAt === 'function' ) {
          for ( let i = omt.getLength() - 1; i >= 0; i-- ) {
            if ( omt.getAt( i ) === overlay ) omt.removeAt( i );
          }
        } else {
          // Test stub / minimal double exposes only clear(): the AQI heatmap is the only
          // overlayMapTypes entry this component ever pushes, so clearing it is clean.
          omt.clear?.();
        }
      }
      heatmapOverlayRef.current = null;
    };

    // Weather mode and native Street View never retain a PM2.5 map overlay.
    if ( detailTab !== 'air' || streetViewVisible ) {
      detachHeatmap();
      return;
    }

    // Standard map -> detach only the tile overlay; point readings are independent.
    if ( !layer || !airHeatmapLayers( place.regionCode ).some( item => item.key === layer ) ) {
      detachHeatmap();
      return;
    }
    if ( !map ) return;

    // Attach one allowlisted provider heatmap; detach it on a layer or mode change.
    {
      detachHeatmap();
      const w = window as unknown as { google?: { maps?: {
        ImageMapType?: new ( opts: Record<string, unknown> ) => unknown;
        Size?: new ( w: number, h: number ) => unknown;
      } } };
      const gmaps = w.google?.maps;
      const omt = ( map as { overlayMapTypes?: { push?: ( v: unknown ) => void } } ).overlayMapTypes;
      const mapType = layer;
      if ( gmaps?.ImageMapType && gmaps?.Size && omt?.push && !heatmapOverlayRef.current ) {
        const imageMapType = new gmaps.ImageMapType( {
          name: 'vl-live-air-heatmap-' + mapType,
          tileSize: new gmaps.Size( 256, 256 ),
          minZoom: 0,
          maxZoom: 16,
          opacity: heatmapOpacityRef.current / 100,
          getTileUrl: ( coord: { x: number; y: number }, zoom: number ): string =>
            `${AQI_HEATMAP_TILE_BASE}/${mapType}/heatmapTiles/${zoom}/${coord.x}/${coord.y}`
            + `?key=${encodeURIComponent( MAPS_KEY )}`,
        } );
        omt.push( imageMapType );
        heatmapOverlayRef.current = imageMapType;
      }
      return () => { detachHeatmap(); };
    }
  }, [ layer, place, refreshNonce, mapReady, hasSelection, detailTab, mapViewRequested, streetViewVisible ] );


  /* ---------------------------------------------------------------------------------
     WEATHER MAP TILES. Google currently documents current precipitation tiles only for
     the United States and Europe. They are mounted lazily only while Weather is active;
     unsupported regions use the local Weather-data sky/cloud/wind visual below. */
  useEffect( () => {
    if ( !MAPS_KEY || !mapReady || !hasSelection || detailTab !== 'weather' || streetViewVisible || weatherMapLayer !== 'precipitation' || typeof window === 'undefined' ) return;
    const map = mapRef.current as { overlayMapTypes?: {
      getLength?: () => number;
      getAt?: ( i: number ) => unknown;
      removeAt?: ( i: number ) => unknown;
      push?: ( value: unknown ) => void;
      clear?: () => void;
    } } | null;
    const omt = map?.overlayMapTypes;
    if ( !map || !omt ) return;

    const detach = () => {
      const overlay = weatherOverlayRef.current;
      if ( !overlay ) return;
      if ( typeof omt.getLength === 'function' && typeof omt.getAt === 'function' && typeof omt.removeAt === 'function' ) {
        for ( let i = omt.getLength() - 1; i >= 0; i-- ) if ( omt.getAt( i ) === overlay ) omt.removeAt( i );
      } else {
        omt.clear?.();
      }
      weatherOverlayRef.current = null;
    };

    detach();

    const mapType = weatherPrecipitationMapType( { lat: place.lat, lng: place.lng, regionCode: place.regionCode } );
    if ( !mapType ) return undefined;

    const w = window as unknown as { google?: { maps?: {
      ImageMapType?: new ( opts: Record<string, unknown> ) => unknown;
      Size?: new ( width: number, height: number ) => unknown;
    } } };
    const gmaps = w.google?.maps;
    if ( !gmaps?.ImageMapType || !gmaps?.Size || !omt.push ) return undefined;

    const overlay = new gmaps.ImageMapType( {
      name: 'vl-live-current-precipitation',
      tileSize: new gmaps.Size( 256, 256 ),
      minZoom: 0,
      maxZoom: 16,
      opacity: heatmapOpacityRef.current / 100,
      getTileUrl: ( coord: { x: number; y: number }, zoom: number ): string =>
        `${WEATHER_MAP_TILE_BASE}/${mapType}/mapTiles/${zoom}/${coord.x}/${coord.y}?key=${encodeURIComponent( MAPS_KEY )}`,
    } );
    omt.push( overlay );
    weatherOverlayRef.current = overlay;
    return () => { detach(); };
  }, [ detailTab, mapReady, hasSelection, place.lat, place.lng, place.regionCode, weatherMapLayer, streetViewVisible ] );

  /* ---------------------------------------------------------------------------------
     ATMOSPHERE VISUAL. No extra provider request is made here. The live Weather API payload
     already stored in `weather` drives SVG/CSS variables below; the visual itself stays
     screen-space so it remains smooth while Google handles pan/zoom underneath. */

  /* ---------------------------------------------------------------------------------
     LIVE DATA for the selected place. Air and Weather fetch through the existing
     throttled gateway once per selection or explicit retry; successful snapshots
     are cached per place and superseded requests are aborted. */
  useEffect( () => {
    if ( !MAPS_KEY || !mapViewRequested || !hasSelection || typeof window === 'undefined' ) return;
    const { lat, lng } = place;
    const cacheKey = `${lat.toFixed( 4 )},${lng.toFixed( 4 )}:${place.regionCode || ''}`;

    const CORE_TTL_MS = 15 * 60 * 1000;
    pruneReadingCache( cache.current, entry => entry.ts, CORE_TTL_MS );
    const cached = cache.current[ cacheKey ];
    if ( cached && Date.now() - cached.ts < CORE_TTL_MS ) {
      const frame = requestAnimationFrame( () => {
        setAir( cached.air );
        setWeather( cached.weather );
        setAirRateLimited( false );
        setWeatherRateLimited( false );
        setDataLoading( false );
      } );
      return () => cancelAnimationFrame( frame );
    }

    setDataLoading( true );
    setAirRateLimited( false );
    setWeatherRateLimited( false );
    setAir( null );
    setWeather( null );
    const ac = new AbortController();
    const store: { air: AirState | null; weather: WeatherState | null; airRateLimited: boolean; weatherRateLimited: boolean } = {
      air: null, weather: null, airRateLimited: false, weatherRateLimited: false,
    };

    // AIR QUALITY - India SKU currentConditions:lookup, India local AQI preferred.
    const fetchAir = async () => {
      try {
        const res = await fetchVayuLokReading( 'air_current', place, ac.signal );
        if ( !res.ok ) { store.airRateLimited = res.status === 429; return; }
        const data = await res.json();
        const parsedAir = airStateFromApiData( data );
        if ( parsedAir ) { store.air = parsedAir; if ( !ac.signal.aborted ) setAir( parsedAir ); }
      } catch { /* silent degradation */ }
    };

    // WEATHER - India SKU currentConditions:lookup (cheapest current snapshot).
    const fetchWeather = async () => {
      try {
        const res = await fetchVayuLokReading( 'weather_current', place, ac.signal );
        if ( !res.ok ) { store.weatherRateLimited = res.status === 429; return; }
        const d = await res.json();
        const out = weatherStateFromApiData( d );
        // Only keep weather if at least one field arrived.
        if ( out ) { store.weather = out; if ( !ac.signal.aborted ) setWeather( out ); }
      } catch { /* silent degradation */ }
    };

    ( async () => {
      await Promise.all( [ fetchAir(), fetchWeather() ] );
      if ( ac.signal.aborted ) return;
      const fetchedAt = Date.now();
      // Cache only complete successful snapshots, never a partial or failed response.
      if ( store.air && store.weather ) cache.current[ cacheKey ] = { ts: fetchedAt, ...store };
      // First setState via rAF to avoid react-hooks/set-state-in-effect.
      requestAnimationFrame( () => {
        if ( ac.signal.aborted ) return;
        setAir( store.air );
        setWeather( store.weather );
        setAirRateLimited( store.airRateLimited );
        setWeatherRateLimited( store.weatherRateLimited );
        setDataLoading( false );
      } );
    } )();

    return () => ac.abort();
  }, [ place, refreshNonce, hasSelection, mapViewRequested ] );

  // One daily request supplies both the Climate Clock and the ten-day forecast.
  // The existing request queue and 30-minute per-location cache are shared across tabs.
  useEffect( () => {
    if ( !deferredDataReady || !mapViewRequested || !MAPS_KEY || !hasSelection ) return;
    const key = weatherDailyLocation;
    pruneReadingCache( dailyCache.current, entry => entry.ts, 30 * 60 * 1000 );
    const cached = dailyCache.current[ key ];
    if ( cached && Date.now() - cached.ts < 30 * 60 * 1000 ) {
      setWeatherDailyResult( { key, rows: cached.rows } );
      return;
    }
    const ac = new AbortController();
    const loadDaily = async () => {
      const res = await fetchVayuLokReading( 'weather_daily', place, ac.signal );
      if ( !res.ok || ac.signal.aborted ) return;
      const data = await res.json();
      if ( ac.signal.aborted ) return;
      const rows: WeatherDay[] = ( Array.isArray( data.forecastDays ) ? data.forecastDays : [] ).filter( ( row: any ) => {
        const d = row?.displayDate;
        if ( !Number.isInteger( d?.year ) || !Number.isInteger( d?.month ) || !Number.isInteger( d?.day ) ) return false;
        const date = new Date( Date.UTC( d.year, d.month - 1, d.day ) );
        return date.getUTCFullYear() === d.year && date.getUTCMonth() + 1 === d.month && date.getUTCDate() === d.day;
      } ).map( ( row: any ) => {
        const d = row?.displayDate || {};
        const date = new Date( Date.UTC( d.year, d.month - 1, d.day ) );
        const day = row?.daytimeForecast || {};
        const night = row?.nighttimeForecast || {};

        const periodDetail = ( raw: any ): WeatherPeriodDetail => {
          const detail: WeatherPeriodDetail = {};
          if ( typeof raw?.weatherCondition?.description?.text === 'string' ) detail.condition = raw.weatherCondition.description.text;
          if ( typeof raw?.weatherCondition?.iconBaseUri === 'string' ) detail.icon = raw.weatherCondition.iconBaseUri;
          const humidity = n( raw?.relativeHumidity );
          const uv = n( raw?.uvIndex );
          const rainProb = n( raw?.precipitation?.probability?.percent );
          const rawAmount = raw?.precipitation?.qpf;
          const quantity = n( rawAmount?.quantity );
          const rainMm = rawAmount?.unit === 'INCHES' ? quantity * 25.4 : rawAmount?.unit === 'MILLIMETERS' || rawAmount?.unit === undefined ? quantity : NaN;
          const storm = n( raw?.thunderstormProbability );
          const windSpeed = n( raw?.wind?.speed?.value );
          const windDeg = n( raw?.wind?.direction?.degrees );
          const windGust = n( raw?.wind?.gust?.value );
          const pressure = n( raw?.airPressure?.meanSeaLevelMillibars );
          const cloud = n( raw?.cloudCover );
          const visibility = n( raw?.visibility?.distance );
          const heatIndex = n( raw?.heatIndex?.degrees );
          const windChill = n( raw?.windChill?.degrees );
          if ( Number.isFinite( humidity ) ) detail.humidity = humidity;
          if ( Number.isFinite( uv ) ) detail.uv = uv;
          if ( Number.isFinite( rainProb ) ) detail.rainProb = rainProb;
          if ( Number.isFinite( rainMm ) ) detail.rainMm = rainMm;
          if ( Number.isFinite( storm ) ) detail.stormProb = storm;
          if ( Number.isFinite( windSpeed ) ) {
            detail.windSpeed = windSpeed;
            detail.windUnit = windUnitLabel( raw?.wind?.speed?.unit );
          }
          if ( Number.isFinite( windDeg ) ) detail.windDir = windDirection( windDeg );
          if ( Number.isFinite( windGust ) ) detail.windGust = windGust;
          if ( Number.isFinite( pressure ) ) detail.pressureHpa = pressure;
          if ( Number.isFinite( cloud ) ) detail.cloudCover = cloud;
          if ( Number.isFinite( visibility ) ) detail.visibilityKm = visibility;
          if ( Number.isFinite( heatIndex ) ) detail.heatIndex = heatIndex;
          if ( Number.isFinite( windChill ) ) detail.windChill = windChill;
          if ( typeof raw?.precipitation?.probability?.type === 'string' ) detail.precipitationType = raw.precipitation.probability.type;
          return detail;
        };

        const dayDetails = periodDetail( day );
        const nightDetails = periodDetail( night );
        const min = n( row?.minTemperature?.degrees );
        const max = n( row?.maxTemperature?.degrees );
        const flMin = n( row?.feelsLikeMinTemperature?.degrees );
        const flMax = n( row?.feelsLikeMaxTemperature?.degrees );
        const ice = n( row?.iceThickness?.thickness ?? day?.iceThickness?.thickness ?? night?.iceThickness?.thickness );

        return {
          time: date.getTime(),
          label: new Intl.DateTimeFormat( 'en-IN', { weekday: 'short', timeZone: 'UTC' } ).format( date ),
          dateLabel: new Intl.DateTimeFormat( 'en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' } ).format( date ),
          ...( Number.isFinite( min ) ? { min: min } : {} ),
          ...( Number.isFinite( max ) ? { max: max } : {} ),
          ...( Number.isFinite( dayDetails.rainProb ) ? { rainProb: dayDetails.rainProb } : {} ),
          ...( dayDetails.condition ? { condition: dayDetails.condition } : {} ),
          ...( dayDetails.icon ? { icon: dayDetails.icon } : {} ),
          ...( typeof row?.sunEvents?.sunriseTime === 'string' ? { sunrise: row.sunEvents.sunriseTime } : {} ),
          ...( typeof row?.sunEvents?.sunsetTime === 'string' ? { sunset: row.sunEvents.sunsetTime } : {} ),
          ...( nightDetails.condition ? { nightCondition: nightDetails.condition } : {} ),
          ...( nightDetails.icon ? { nightIcon: nightDetails.icon } : {} ),
          ...( Object.keys( dayDetails ).length ? { dayDetails } : {} ),
          ...( Object.keys( nightDetails ).length ? { nightDetails } : {} ),
          ...( Number.isFinite( flMin ) ? { feelsLikeMin: flMin } : {} ),
          ...( Number.isFinite( flMax ) ? { feelsLikeMax: flMax } : {} ),
          ...( Number.isFinite( ice ) ? { iceThicknessMm: ice } : {} ),
          ...( typeof row?.moonEvents?.moonriseTimes?.[ 0 ] === 'string' ? { moonrise: row.moonEvents.moonriseTimes[ 0 ] } : {} ),
          ...( typeof row?.moonEvents?.moonsetTimes?.[ 0 ] === 'string' ? { moonset: row.moonEvents.moonsetTimes[ 0 ] } : {} ),
          ...( typeof row?.moonEvents?.moonPhase === 'string' ? { moonPhase: row.moonEvents.moonPhase } : {} ),
        };
      } );
      if ( rows.length ) dailyCache.current[ key ] = { ts: Date.now(), rows };
      if ( !ac.signal.aborted ) setWeatherDailyResult( { key, rows } );
    };

    void loadDaily().catch( () => { /* No synthetic fallback. */ } );
    return () => ac.abort();
  }, [ deferredDataReady, mapViewRequested, hasSelection, place, refreshNonce, weatherDailyLocation ] );

  /* Extended forecast/history calls are separate from current conditions so a slow
     long-range endpoint never blocks the "Now" experience. */
  useEffect( () => {
    if ( !deferredDataReady || !mapViewRequested || !MAPS_KEY || !hasSelection || !airCanLoadExtended || typeof window === 'undefined' ) return;
    const ac = new AbortController();
    const { lat, lng } = place;
    const forecastKey = `${lat.toFixed( 4 )},${lng.toFixed( 4 )}:${place.regionCode || ''}:${detailTab === 'air' ? 'air' : weatherRequestHours}`;
    pruneReadingCache( forecastCache.current, entry => Math.max( entry.airTs || 0, entry.weatherTs || 0 ), 30 * 60 * 1000 );
    const cachedForecast = forecastCache.current[ forecastKey ];
    const FORECAST_TTL_MS = 30 * 60 * 1000;

    if (
      detailTab === 'air'
      && cachedForecast?.airTs
      && Date.now() - cachedForecast.airTs < FORECAST_TTL_MS
    ) {
      setAirForecast( cachedForecast.airForecast );
      setAirForecastStatus( cachedForecast.airForecast.length ? 'success' : 'empty' );
      return () => ac.abort();
    }
    if ( detailTab === 'weather' && cachedForecast?.weatherTs && Date.now() - cachedForecast.weatherTs < FORECAST_TTL_MS ) {
      setWeatherHourly( cachedForecast.hourly );
      setExtendedWeatherAvailable( Boolean( cachedForecast.extendedWeatherAvailable ) );
      setWeatherForecastLoading( false );
      setWeatherForecastIncomplete( false );
      setWeatherAlerts( cachedForecast.alerts );
      setWeatherAlertStatus( cachedForecast.alertStatus );
      return () => ac.abort();
    }

    if ( detailTab === 'air' ) {
      setAirForecast( [] );
      setAirForecastStatus( 'loading' );
    } else {
      // Preserve already-fetched hours when extending the same location's horizon.
      setWeatherForecastLoading( true );
      setWeatherForecastIncomplete( false );
      setWeatherAlertStatus( 'loading' );
    }
    const forecastStore: {
      hourly: WeatherHour[];
      hourlyComplete: boolean;
      extendedWeatherAvailable: boolean;
      alerts: WeatherAlertRow[];
      alertStatus: 'idle' | 'loading' | 'active' | 'none' | 'unsupported' | 'error';
      airForecast: AirPoint[];
    } = { hourly: [], hourlyComplete: false, extendedWeatherAvailable: false, alerts: [], alertStatus: 'loading', airForecast: [] };

    const getJson = async ( operation: 'weather_hourly' | 'weather_daily' | 'weather_alerts', pageToken = '' ) => {
      const res = await fetchVayuLokReading( operation, place, ac.signal, { ...( pageToken ? { pageToken } : {} ), ...( operation === 'weather_hourly' ? { hours: weatherRequestHours } : {} ) } );
      if ( !res.ok ) return null;
      return res.json();
    };

    const loadHourly = async () => {
      const rows: WeatherHour[] = [];
      const seenTokens = new Set<string>();
      let pageToken = '';
      let complete = true;
      try {
        for ( let page = 0; page < Math.ceil( weatherRequestHours / 24 ) && !ac.signal.aborted; page++ ) {
          const data = await getJson( 'weather_hourly', pageToken );
          if ( ac.signal.aborted ) return;
          if ( !data || !Array.isArray( data.forecastHours ) ) { complete = false; break; }
          if ( page === 0 ) {
            const supported = data.gatewayCapabilities?.hourlyForecastHours;
            forecastStore.extendedWeatherAvailable = Array.isArray( supported ) && supported.includes( shortWeatherCoverage ? 72 : 240 );
            setExtendedWeatherAvailable( forecastStore.extendedWeatherAvailable );
          }
          rows.push( ...( data.forecastHours.map( ( row: Record<string, any> ) => weatherHourFromApi( row ) ).filter( Boolean ) as WeatherHour[] ) );
          pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : '';
          if ( !pageToken ) break;
          if ( seenTokens.has( pageToken ) ) { complete = false; break; }
          seenTokens.add( pageToken );
        }
      } catch { complete = false; }
      if ( ac.signal.aborted ) return;
      const unique = Array.from( new Map( rows.map( row => [ row.time, row ] ) ).values() ).sort( ( a, b ) => a.time - b.time ).slice( 0, weatherRequestHours );
      forecastStore.hourly = unique;
      forecastStore.hourlyComplete = complete && !pageToken && unique.length >= weatherRequestHours;
      setWeatherHourly( unique );
      setWeatherForecastIncomplete( !forecastStore.hourlyComplete );
      setWeatherForecastLoading( false );
    };

    // Unsupported alert regions (including India) do not bill Google.
    const loadAlerts = async () => {
      const regionCode = String( place.regionCode || '' ).toUpperCase();
      if ( !WEATHER_ALERT_REGION_CODES.has( regionCode ) ) {
        forecastStore.alertStatus = 'unsupported';
        setWeatherAlertStatus( 'unsupported' );
        return;
      }
      setWeatherAlertStatus( 'loading' );
      try {
        const data = await getJson( 'weather_alerts' );
        if ( !data || ac.signal.aborted ) {
          forecastStore.alertStatus = 'error';
          if ( !ac.signal.aborted ) setWeatherAlertStatus( 'error' );
          return;
        }
        const rows: WeatherAlertRow[] = ( Array.isArray( data.weatherAlerts ) ? data.weatherAlerts : [] )
          .map( ( row: any ) => {
            const title = typeof row?.alertTitle?.text === 'string' ? row.alertTitle.text.trim() : '';
            const id = typeof row?.alertId === 'string' ? row.alertId : '';
            if ( !title || !id ) return null;
            const sourceName = typeof row?.dataSource?.name === 'string' ? row.dataSource.name.trim() : '';
            const sourcePublisher = typeof row?.dataSource?.publisher === 'string' ? row.dataSource.publisher.trim() : '';
            const instructions = Array.isArray( row?.instruction )
              ? row.instruction.filter( ( item: unknown ) => typeof item === 'string' && item.trim() ).map( ( item: string ) => item.trim() )
              : typeof row?.instruction === 'string' && row.instruction.trim() ? [ row.instruction.trim() ] : [];
            const recommendations = ( Array.isArray( row?.safetyRecommendations ) ? row.safetyRecommendations : [] )
              .map( ( item: any ) => {
                const directive = typeof item?.directive === 'string' ? item.directive.trim() : '';
                if ( !directive ) return null;
                return {
                  directive,
                  ...( typeof item?.subtext === 'string' && item.subtext.trim() ? { subtext: item.subtext.trim() } : {} ),
                };
              } )
              .filter( Boolean ) as { directive: string; subtext?: string }[];
            return {
              id,
              title,
              ...( typeof row?.eventType === 'string' ? { eventType: row.eventType } : {} ),
              ...( typeof row?.description === 'string' && row.description.trim() ? { description: row.description.trim() } : {} ),
              ...( typeof row?.areaName === 'string' && row.areaName.trim() ? { area: row.areaName.trim() } : {} ),
              ...( typeof row?.polygon === 'string' && row.polygon.trim() ? { polygon: row.polygon.trim() } : {} ),
              ...( typeof row?.severity === 'string' ? { severity: row.severity } : {} ),
              ...( typeof row?.certainty === 'string' ? { certainty: row.certainty } : {} ),
              ...( typeof row?.urgency === 'string' ? { urgency: row.urgency } : {} ),
              ...( instructions.length ? { instruction: instructions } : {} ),
              ...( recommendations.length ? { safetyRecommendations: recommendations } : {} ),
              ...( typeof row?.startTime === 'string' ? { startTime: row.startTime } : {} ),
              ...( typeof row?.expirationTime === 'string' ? { expires: row.expirationTime } : {} ),
              ...( typeof row?.timezoneOffset === 'string' ? { timezoneOffset: row.timezoneOffset } : {} ),
              ...( sourceName ? { source: sourceName } : {} ),
              ...( sourcePublisher ? { sourcePublisher } : {} ),
              ...( typeof row?.dataSource?.authorityUri === 'string' ? { sourceUrl: row.dataSource.authorityUri } : {} ),
            } as WeatherAlertRow;
          } )
          .filter( Boolean ) as WeatherAlertRow[];
        const status = rows.length ? 'active' : 'none';
        forecastStore.alerts = rows;
        forecastStore.alertStatus = status;
        setWeatherAlerts( rows );
        setWeatherAlertStatus( status );
      } catch {
        forecastStore.alertStatus = 'error';
        if ( !ac.signal.aborted ) setWeatherAlertStatus( 'error' );
      }
    };

    const loadAirForecast = async () => {
      try {
      // The existing gateway returns up to 96 hours. Range controls slice the same rows locally.
      const res = await fetchVayuLokReading( 'air_forecast', place, ac.signal );
      if ( ac.signal.aborted ) return;
      if ( !res.ok ) {
        // Surface the failure instead of silently rendering an empty section. Log enough
        // technical detail in development to identify an HTTP/API/key problem, but never the
        // key or raw response - the URL carries the key in its query string, so log status only.
        if ( process.env.NODE_ENV !== 'production' ) {
          // eslint-disable-next-line no-console
          console.error( `[Nano Climate] air forecast:lookup failed - HTTP ${res.status} ${res.statusText}` );
        }
        setAirForecastStatus( 'error' );
        return;
      }
      const data = await res.json();
      if ( ac.signal.aborted ) return;
      const rows = ( Array.isArray( data.hourlyForecasts ) ? data.hourlyForecasts : [] )
        .map( ( row: Record<string, any> ) => airPointFromApi( row ) )
        .filter( Boolean ) as AirPoint[];
      forecastStore.airForecast = rows;
      setAirForecast( rows );
      // A valid 200 with zero usable rows is 'empty', not an error.
      setAirForecastStatus( rows.length ? 'success' : 'empty' );
      } catch ( err ) {
        // Network/transport/parse failure (an aborted request is normal teardown, not an error).
        if ( ac.signal.aborted ) return;
        if ( process.env.NODE_ENV !== 'production' ) {
          // eslint-disable-next-line no-console
          console.error( '[Nano Climate] air forecast:lookup threw', err instanceof Error ? err.message : err );
        }
        setAirForecastStatus( 'error' );
      }
    };

    const tasks = detailTab === 'air'
      ? [ loadAirForecast() ]
      : [ loadHourly(), loadAlerts() ];

    void Promise.allSettled( tasks ).then( () => {
      if ( ac.signal.aborted ) return;
      const fetchedAt = Date.now();
      const previous = forecastCache.current[ forecastKey ] || {
        hourly: [],
        alerts: [],
        alertStatus: 'idle' as const,
        airForecast: [],
      };
      if ( detailTab === 'air' && forecastStore.airForecast.length ) forecastCache.current[ forecastKey ] = { ...previous, airTs: fetchedAt, airForecast: forecastStore.airForecast };
      else if ( detailTab === 'weather' && forecastStore.hourlyComplete && forecastStore.alertStatus !== 'error' ) forecastCache.current[ forecastKey ] = {
            ...previous,
            weatherTs: fetchedAt,
            extendedWeatherAvailable: forecastStore.extendedWeatherAvailable,
            hourly: forecastStore.hourly,
            alerts: forecastStore.alerts,
            alertStatus: forecastStore.alertStatus,
          };
    } );
    return () => ac.abort();
  }, [ deferredDataReady, detailTab, place, hasSelection, mapViewRequested, airCanLoadExtended, weatherRequestHours, shortWeatherCoverage, forecastRetry ] );

  useEffect( () => {
    if ( !weatherHistoryRequested || !deferredDataReady || !mapViewRequested || detailTab !== 'weather' || !MAPS_KEY || !hasSelection || typeof window === 'undefined' ) return;
    const ac = new AbortController();
    const { lat, lng } = place;
    const historyKey = `${lat.toFixed( 4 )},${lng.toFixed( 4 )}`;
    pruneReadingCache( weatherHistoryCache.current, entry => entry.ts, 6 * 60 * 60 * 1000 );
    const cached = weatherHistoryCache.current[ historyKey ];
    const WEATHER_HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
    if ( cached && Date.now() - cached.ts < WEATHER_HISTORY_TTL_MS ) {
      setWeatherHistory( cached.rows );
      setWeatherHistoryLoading( false );
      setWeatherHistoryFetchedAt( cached.rows[ cached.rows.length - 1 ]?.time || cached.ts );
      return () => ac.abort();
    }

    setWeatherHistory( [] );
    setWeatherHistoryLoading( true );
    setWeatherHistoryFetchedAt( null );
    const run = async () => {
      try {
        const res = await fetchVayuLokReading( 'weather_history', place, ac.signal );
        if ( !res.ok || ac.signal.aborted ) return;
        const data = await res.json();
        const rows = ( Array.isArray( data.historyHours ) ? data.historyHours : [] )
          .map( ( row: Record<string, any> ) => weatherHourFromApi( row ) )
          .filter( Boolean ) as WeatherHour[];
        rows.sort( ( a, b ) => a.time - b.time );
        const latest = rows.slice( -24 );
        if ( !ac.signal.aborted ) {
          const fetchedAt = Date.now();
          if ( latest.length === 24 ) weatherHistoryCache.current[ historyKey ] = { ts: fetchedAt, rows: latest };
          setWeatherHistory( latest );
          setWeatherHistoryFetchedAt( latest[ latest.length - 1 ]?.time || fetchedAt );
        }
      } catch { /* No fabricated history. */ } finally { if ( !ac.signal.aborted ) setWeatherHistoryLoading( false ); }
    };
    void run();
    return () => ac.abort();
  }, [ weatherHistoryRequested, deferredDataReady, detailTab, place, hasSelection, mapViewRequested, weatherHistoryRetry ] );

  useEffect( () => {
    if ( !airHistoryRequested || !deferredDataReady || !mapViewRequested || detailTab !== 'air' || !MAPS_KEY || !hasSelection || !airCanLoadExtended || typeof window === 'undefined' ) return;
    const ac = new AbortController();
    const { lat, lng } = place;
    setHistoryInspectIdx( null );
    setHistoryIncomplete( false );
    const historyKey = `${lat.toFixed( 4 )},${lng.toFixed( 4 )}:${historyRange}`;
    pruneReadingCache( historyCache.current, entry => entry.ts, 60 * 60 * 1000 );
    const cachedHistory = historyCache.current[ historyKey ];
    const HISTORY_TTL_MS = historyRange === 24 ? 15 * 60 * 1000 : 60 * 60 * 1000;
    if ( cachedHistory && Date.now() - cachedHistory.ts < HISTORY_TTL_MS ) {
      setAirHistory( cachedHistory.points );
      setHistoryLoading( false );
      return () => ac.abort();
    }
    setHistoryLoading( true );
    setAirHistory( [] );

    const run = async () => {
      const points: AirPoint[] = [];
      let pageToken = '';
      let page = 0;
      let complete = true;
      const tokens = new Set<string>();
      do {
        const res = await fetchVayuLokReading( 'air_history', place, ac.signal, { hours: historyRange, ...( pageToken ? { pageToken } : {} ) } );
        if ( ac.signal.aborted ) return;
        if ( !res.ok ) { complete = false; break; }
        const data = await res.json();
        if ( ac.signal.aborted ) return;
        if ( !Array.isArray( data.hoursInfo ) ) { complete = false; break; }
        data.hoursInfo.forEach( ( row: Record<string, any> ) => {
          const p = airPointFromApi( row );
          if ( p ) points.push( p );
        } );
        pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : '';
        page += 1;
        if ( pageToken && tokens.has( pageToken ) ) { complete = false; break; }
        if ( pageToken ) tokens.add( pageToken );
      } while ( pageToken && page < 8 && !ac.signal.aborted );
      if ( !ac.signal.aborted ) {
        const unique = Array.from( new Map( points.map( point => [ point.time, point ] ) ).values() ).sort( ( a, b ) => a.time - b.time );
        const full = complete && !pageToken && unique.length >= historyRange;
        if ( full ) historyCache.current[ historyKey ] = { ts: Date.now(), points: unique };
        setHistoryIncomplete( !full );
        setAirHistory( unique );
        setHistoryLoading( false );
      }
    };
    void run().catch( () => { if ( !ac.signal.aborted ) { setHistoryLoading( false ); setHistoryIncomplete( true ); } } );
    return () => ac.abort();
  }, [ airHistoryRequested, deferredDataReady, detailTab, place, historyRange, hasSelection, mapViewRequested, airCanLoadExtended, historyRetry ] );

  /* ---------------------------------------------------------------------------------
     RECENTRE the map + move the marker when the place changes (after the map exists).
     The marker library is deliberately imported only after base tiles are ready, so it
     never competes with first paint. */
  useEffect( () => {
    if ( !mapReady || !hasSelection || typeof window === 'undefined' ) return;
    let cancelled = false;

    const syncPlace = async () => {
      const w = window as unknown as { google?: { maps?: {
        importLibrary?: ( name: string ) => Promise<Record<string, unknown>>;
        Marker?: new ( opts: Record<string, unknown> ) => unknown;
      } } };
      const map = mapRef.current as {
        setCenter?: ( p: { lat: number; lng: number } ) => void;
        setZoom?: ( zoom: number ) => void;
        fitBounds?: ( bounds: { north: number; south: number; east: number; west: number }, padding?: number ) => void;
        getStreetView?: () => { getVisible?: () => boolean; setPano?: ( pano: string ) => void; setVisible?: ( visible: boolean ) => void };
      } | null;
      if ( !map || !w.google?.maps ) return;

      if ( !markerRef.current ) {
        let MarkerCtor = markerCtorRef.current;
        if ( !MarkerCtor ) {
          try {
            const markerLib = w.google.maps.importLibrary
              ? await w.google.maps.importLibrary( 'marker' )
              : null;
            if ( cancelled ) return;
            MarkerCtor = ( markerLib as { Marker?: new ( opts: Record<string, unknown> ) => unknown } | null )?.Marker
              || w.google.maps.Marker
              || null;
            markerCtorRef.current = MarkerCtor;
          } catch {
            MarkerCtor = w.google.maps.Marker || null;
            markerCtorRef.current = MarkerCtor;
          }
        }
        if ( MarkerCtor && !cancelled ) {
          markerRef.current = new MarkerCtor( {
            position: { lat: place.lat, lng: place.lng },
            map,
            title: place.name,
            clickable: false,
            icon: LOCATION_MARKER_ICON,
          } );
        }
      }

      if ( cancelled ) return;
      const marker = markerRef.current as {
        setPosition?: ( p: { lat: number; lng: number } ) => void;
        setTitle?: ( t: string ) => void;
        setMap?: ( m: unknown ) => void;
      } | null;

      if ( place !== framedPlaceRef.current ) {
        // Leave the native panorama when selecting a different readings location.
        const panorama = map.getStreetView?.();
        if ( panorama?.getVisible?.() ) panorama.setVisible?.( false );
        setStreetViewNotice( '' );
        // Reframe only on a committed new location, not on a pan or an unconfirmed point.
        if ( place.viewport && map.fitBounds ) map.fitBounds( place.viewport, 56 );
        else {
          map.setCenter?.( { lat: place.lat, lng: place.lng } );
          map.setZoom?.( LEGACY_MAP_ENABLED ? 14 : 11 );
        }
        framedPlaceRef.current = place;
        // V13: standard Google road map is the default. No panorama lookup or automatic Street View charge.

      }
      marker?.setMap?.( map );
      marker?.setPosition?.( { lat: place.lat, lng: place.lng } );
      marker?.setTitle?.( place.name );
    };

    void syncPlace();
    return () => { cancelled = true; };
  }, [ place, mapReady, hasSelection ] );

  /* ---------------------------------------------------------------------------------
     SEARCH - modern Places Autocomplete Data API with one session token per query/
     selection session. Places loads only after settled typing; Geocoding loads only
     after the visitor selects a suggestion. No Place Details fields are requested. */
  const ensurePlacesLibrary = useCallback( async (): Promise<Record<string, unknown> | null> => {
    if ( placesLibRef.current ) return placesLibRef.current;
    const w = window as unknown as { google?: { maps?: { importLibrary?: ( name: string ) => Promise<Record<string, unknown>>; places?: Record<string, unknown> } } };
    try {
      const lib = w.google?.maps?.importLibrary
        ? await w.google.maps.importLibrary( 'places' )
        : w.google?.maps?.places || null;
      placesLibRef.current = lib || null;
      return placesLibRef.current;
    } catch {
      return null;
    }
  }, [] );

  // Geocoding is intentionally lazy: it is not imported with the map or while typing.
  // It loads only after a suggestion is selected, then stays cached in geocoder.current.
  const ensureGeocoder = useCallback( async (): Promise<{
    geocode?: ( req: Record<string, unknown>, cb: ( rows: unknown[] | null, status: string ) => void ) => void;
  } | null> => {
    const existing = geocoder.current as {
      geocode?: ( req: Record<string, unknown>, cb: ( rows: unknown[] | null, status: string ) => void ) => void;
    } | null;
    if ( existing ) return existing;
    const w = window as unknown as { google?: { maps?: {
      importLibrary?: ( name: string ) => Promise<Record<string, unknown>>;
      Geocoder?: new () => unknown;
    } } };
    try {
      const lib = w.google?.maps?.importLibrary
        ? await w.google.maps.importLibrary( 'geocoding' )
        : null;
      const Ctor = ( lib as { Geocoder?: new () => unknown } | null )?.Geocoder
        || w.google?.maps?.Geocoder;
      if ( Ctor ) geocoder.current = new Ctor();
    } catch { /* no geocoder available -> degrade */ }
    return geocoder.current as {
      geocode?: ( req: Record<string, unknown>, cb: ( rows: unknown[] | null, status: string ) => void ) => void;
    } | null;
  }, [] );


  // Comparison uses the same provider and local/coordinate fallback as the main search.
  // Its cancellation and session are independent of the selected primary location.
  const searchComparisonPlaces = useCallback( async ( text: string, signal: AbortSignal, session: { token?: unknown } ): Promise<SearchResult[]> => {
    const point = coordinatePlace( text );
    if ( point ) return [ { name: point.name, addr: point.addr, place: point } ];
    if ( /^[\d+.,\s-]+$/.test( text ) && text.includes( ',' ) ) return [];
    const local = localCityResults( text );
    if ( !MAPS_KEY || text.trim().length < 2 || signal.aborted ) return local;
    setMapViewRequested( true );
    setMapCanvasRequested( true );
    const w = window as unknown as { google?: { maps?: { importLibrary?: unknown; places?: unknown } } };
    for ( let attempt = 0; attempt < 50 && !w.google?.maps?.importLibrary && !w.google?.maps?.places; attempt++ ) {
      if ( signal.aborted ) return [];
      await new Promise( resolve => setTimeout( resolve, 100 ) );
    }
    if ( signal.aborted ) return [];
    const lib = await ensurePlacesLibrary();
    if ( signal.aborted ) return [];
    const Auto = lib?.AutocompleteSuggestion as {
      fetchAutocompleteSuggestions?: ( req: Record<string, unknown> ) => Promise<{ suggestions?: unknown[] }>;
    } | undefined;
    const Token = lib?.AutocompleteSessionToken as ( new () => unknown ) | undefined;
    if ( !Auto?.fetchAutocompleteSuggestions || !Token ) return local;
    try {
      if ( !session.token ) session.token = new Token();
      const out = await Auto.fetchAutocompleteSuggestions( { input: text.trim(), sessionToken: session.token } );
      if ( signal.aborted ) return [];
      const mapped: SearchResult[] = ( Array.isArray( out?.suggestions ) ? out.suggestions : [] )
        .map( suggestion => {
          const prediction = ( suggestion as { placePrediction?: SearchResult['prediction'] & {
            mainText?: { text?: string; toString?: () => string };
            secondaryText?: { text?: string; toString?: () => string };
            text?: { toString?: () => string };
          } } )?.placePrediction;
          if ( !prediction ) return null;
          const name = prediction.mainText?.text || prediction.mainText?.toString?.() || prediction.text?.toString?.() || 'Place';
          const addr = prediction.secondaryText?.text || prediction.secondaryText?.toString?.() || '';
          return { name: String( name ), addr: String( addr ), prediction };
        } ).filter( Boolean ).slice( 0, 6 ) as SearchResult[];
      return mapped.length ? mapped : local;
    } catch {
      return signal.aborted ? [] : local;
    }
  }, [ ensurePlacesLibrary ] );

  const resolveComparisonLocation = async ( result: SearchResult, signal: AbortSignal ): Promise<PlaceState | null> => {
    if ( signal.aborted ) return null;
    if ( result.place ) return result.place;
    const id = result.prediction?.placeId;
    if ( !id || !MAPS_KEY ) return null;
    const gc = await ensureGeocoder();
    if ( signal.aborted || !gc?.geocode ) return null;
    const geocode = gc.geocode.bind( gc );
    return new Promise<PlaceState | null>( resolve => {
      const finish = ( value: PlaceState | null ) => { signal.removeEventListener( 'abort', cancel ); window.clearTimeout( timeout ); resolve( value ); };
      const cancel = () => finish( null );
      const timeout = window.setTimeout( cancel, 12000 );
      signal.addEventListener( 'abort', cancel, { once: true } );
      if ( signal.aborted ) { cancel(); return; }
      try {
        geocode( { placeId: id }, ( rows, status ) => {
          if ( signal.aborted || status !== 'OK' || !rows?.length ) { finish( null ); return; }
          const row = rows[0] as { formatted_address?: string; geometry?: { location?: { lat?: () => number; lng?: () => number } }; address_components?: { types?: string[]; short_name?: string }[] };
          const lat = row.geometry?.location?.lat?.(), lng = row.geometry?.location?.lng?.();
          if ( typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite( lat ) || !Number.isFinite( lng ) || Math.abs( lat ) > 90 || Math.abs( lng ) > 180 ) { finish( null ); return; }
          const country = row.address_components?.find( part => part.types?.includes( 'country' ) )?.short_name;
          finish( { name: row.formatted_address?.split( ',' )[0] || result.name, addr: row.formatted_address || result.name, lat, lng, placeId: id, ...( country ? { regionCode: country.toUpperCase() } : {} ) } );
        } );
      } catch { finish( null ); }
    } );
  };
  const loadComparisonReading = async ( target: PlaceState, mode: 'air' | 'weather', signal: AbortSignal ): Promise<ComparisonReading> => {
    const empty = { air: null, weather: null };
    if ( signal.aborted || !MAPS_KEY ) return empty;
    const key = `${target.lat.toFixed( 4 )},${target.lng.toFixed( 4 )}:${target.regionCode || ''}`;
    const ttl = 15 * 60 * 1000;
    pruneReadingCache( cache.current, entry => entry.ts, ttl );
    const cached = cache.current[key];
    if ( cached && ( mode === 'air' ? cached.air : cached.weather ) ) return { air: cached.air, weather: cached.weather };
    const response = await fetchVayuLokReading( mode === 'air' ? 'air_current' : 'weather_current', target, signal );
    if ( signal.aborted || !response.ok ) return empty;
    const data = await response.json();
    if ( signal.aborted ) return empty;
    return mode === 'air' ? { air: airStateFromApiData( data ), weather: null } : { air: null, weather: weatherStateFromApiData( data ) };
  };

  const runUtilityPlaceSearch = useCallback( async ( slot: UtilityPlaceSlot, text: string ) => {
    const seq = ++utilitySearchSeqRef.current;
    const input = text.trim();
    if ( !MAPS_KEY || input.length < WORLD_SEARCH_MIN_CHARS ) {
      setUtilityResults( [] );
      setUtilityOpenSlot( null );
      setUtilityActive( -1 );
      setUtilitySearchStatus( 'idle' );
      return;
    }

    // Keep ownership on the field that launched the request so searching/no-result/error status
    // is announced beside the correct control. aria-expanded remains tied to actual results.
    setUtilityResults( [] );
    setUtilityOpenSlot( slot );
    setUtilityActive( -1 );
    setUtilitySearchStatus( 'searching' );

    const lib = await ensurePlacesLibrary();
    if ( seq !== utilitySearchSeqRef.current ) return;
    const Auto = lib?.AutocompleteSuggestion as {
      fetchAutocompleteSuggestions?: ( req: Record<string, unknown> ) => Promise<{ suggestions?: unknown[] }>;
    } | undefined;
    const Token = lib?.AutocompleteSessionToken as ( new () => unknown ) | undefined;
    if ( !Auto?.fetchAutocompleteSuggestions || !Token ) {
      setUtilityResults( [] );
      setUtilityOpenSlot( slot );
      setUtilityActive( -1 );
      setUtilitySearchStatus( 'unavailable' );
      return;
    }
    try {
      if ( !utilityAutocompleteTokenRef.current ) utilityAutocompleteTokenRef.current = new Token();
      const out = await Auto.fetchAutocompleteSuggestions( {
        input,
        sessionToken: utilityAutocompleteTokenRef.current,
      } );
      if ( seq !== utilitySearchSeqRef.current ) return;
      const mapped: SearchResult[] = ( Array.isArray( out?.suggestions ) ? out.suggestions : [] )
        .map( suggestion => {
          const prediction = ( suggestion as { placePrediction?: SearchResult['prediction'] & {
            mainText?: { text?: string; toString?: () => string };
            secondaryText?: { text?: string; toString?: () => string };
            text?: { toString?: () => string };
          } } )?.placePrediction;
          if ( !prediction ) return null;
          const name = prediction.mainText?.text
            || prediction.mainText?.toString?.()
            || prediction.text?.toString?.()
            || 'Place';
          const addr = prediction.secondaryText?.text
            || prediction.secondaryText?.toString?.()
            || '';
          return { name: String( name ), addr: String( addr ), prediction };
        } )
        .filter( Boolean )
        .slice( 0, 6 ) as SearchResult[];
      setUtilityResults( mapped );
      setUtilityActive( mapped.length ? 0 : -1 );
      setUtilityOpenSlot( slot );
      setUtilitySearchStatus( mapped.length ? 'idle' : 'no-results' );
    } catch {
      if ( seq !== utilitySearchSeqRef.current ) return;
      utilityAutocompleteTokenRef.current = null;
      setUtilityResults( [] );
      setUtilityOpenSlot( slot );
      setUtilityActive( -1 );
      setUtilitySearchStatus( 'unavailable' );
    }
  }, [ ensurePlacesLibrary ] );

  const resolveUtilityPlace = useCallback( async ( result: SearchResult ): Promise<PlaceState | null> => {
    const gc = await ensureGeocoder();
    const geocode = gc?.geocode?.bind( gc );
    if ( !geocode ) return null;
    let placeId = result.prediction?.placeId;
    if ( !placeId ) {
      try { placeId = result.prediction?.toPlace?.()?.id; } catch { /* address fallback below */ }
    }
    return new Promise<PlaceState | null>( resolve => {
      geocode(
        placeId ? { placeId } : { address: result.addr || result.name },
        ( rows: unknown[] | null, status: string ) => {
          if ( status !== 'OK' || !Array.isArray( rows ) || !rows.length ) {
            resolve( null );
            return;
          }
          const row = rows[ 0 ] as {
            formatted_address?: string;
            place_id?: string;
            geometry?: { location?: { lat: () => number; lng: () => number } };
            address_components?: { types?: string[]; short_name?: string }[];
          };
          const lat = row.geometry?.location?.lat?.();
          const lng = row.geometry?.location?.lng?.();
          if ( !Number.isFinite( lat ) || !Number.isFinite( lng ) ) {
            resolve( null );
            return;
          }
          const country = row.address_components?.find( part => part.types?.includes( 'country' ) )?.short_name;
          resolve( {
            name: row.formatted_address?.split( ',' )[ 0 ] || result.name,
            addr: row.formatted_address || result.addr || result.name,
            lat: lat as number,
            lng: lng as number,
            ...( row.place_id ? { placeId: row.place_id } : {} ),
            ...( country ? { regionCode: country.toUpperCase() } : {} ),
          } );
        },
      );
    } );
  }, [ ensureGeocoder ] );

  const resolveUtilityTimeZone = useCallback( async ( resolved: PlaceState ): Promise<LocationTimeState | null> => {
    const cacheKey = `${resolved.lat.toFixed( 4 )},${resolved.lng.toFixed( 4 )}`;
    const cached = timeZoneCache.current[ cacheKey ];
    if ( cached ) return cached;
    const timestamp = Math.floor( Date.now() / 1000 );
    const params = new URLSearchParams( {
      location: `${resolved.lat},${resolved.lng}`,
      timestamp: String( timestamp ),
      key: MAPS_KEY,
    } );
    try {
      const response = await fetch( `https://maps.googleapis.com/maps/api/timezone/json?${params.toString()}`, { cache: 'no-store' } );
      const data = response.ok ? await response.json() : null;
      if ( data?.status !== 'OK' || typeof data?.timeZoneId !== 'string' ) return null;
      const timeZoneName = typeof data.timeZoneName === 'string' ? data.timeZoneName : data.timeZoneId;
      const zone: LocationTimeState = {
        timeZoneId: data.timeZoneId,
        timeZoneName,
        shortLabel: timeZoneShortLabel( data.timeZoneId, timeZoneName ),
        source: 'google',
      };
      timeZoneCache.current[ cacheKey ] = zone;
      return zone;
    } catch {
      return null;
    }
  }, [] );

  const onUtilityQueryChange = ( slot: UtilityPlaceSlot, value: string ) => {
    ++utilitySearchSeqRef.current;
    setUtilityQueries( current => ( { ...current, [ slot ]: value } ) );
    if ( utilitySearchTimer.current ) clearTimeout( utilitySearchTimer.current );
    const trimmed = value.trim();
    if ( trimmed.length < WORLD_SEARCH_MIN_CHARS ) {
      utilityAutocompleteTokenRef.current = null;
      setUtilityResults( [] );
      setUtilityOpenSlot( null );
      setUtilityActive( -1 );
      setUtilitySearchStatus( 'idle' );
      return;
    }
    utilitySearchTimer.current = setTimeout(
      () => { void runUtilityPlaceSearch( slot, value ); },
      WORLD_SEARCH_DEBOUNCE_MS,
    );
  };

  const loadFxRate = useCallback( async ( base: string, quote: string ) => {
    const pair = `${base}/${quote}`;
    const seq = ++fxRequestSeqRef.current;
    if ( base === quote ) {
      const same: FxRateState = { base, quote, rate: 1, date: new Date().toISOString().slice( 0, 10 ), ts: Date.now() };
      fxRateCache.current[ pair ] = same;
      setFxRate( same );
      setFxLoading( false );
      setFxError( false );
      return;
    }
    const cached = fxRateCache.current[ pair ];
    if ( cached && Date.now() - cached.ts < FX_RATE_TTL_MS ) {
      setFxRate( cached );
      setFxLoading( false );
      setFxError( false );
      return;
    }
    setFxLoading( true );
    setFxError( false );
    try {
      const response = await fetch(
        `${FX_API_BASE}/rate/${encodeURIComponent( base.toLowerCase() )}/${encodeURIComponent( quote.toLowerCase() )}`,
        { cache: 'no-store', headers: { Accept: 'application/json' } },
      );
      const data = response.ok ? await response.json() : null;
      const rate = typeof data?.rate === 'number' || ( typeof data?.rate === 'string' && data.rate.trim() ) ? Number( data.rate ) : NaN;
      if ( !Number.isFinite( rate ) || rate <= 0 ) throw new Error( 'invalid rate' );
      const next: FxRateState = {
        base,
        quote,
        rate,
        date: typeof data?.date === 'string' ? data.date : '',
        ts: Date.now(),
      };
      fxRateCache.current[ pair ] = next;
      if ( seq === fxRequestSeqRef.current ) setFxRate( next );
    } catch {
      if ( seq === fxRequestSeqRef.current ) setFxError( true );
    } finally {
      if ( seq === fxRequestSeqRef.current ) setFxLoading( false );
    }
  }, [] );

  useEffect( () => {
    if ( currencyReady ) return;
    const panel = currencyPanelRef.current;
    if ( !panel ) return;
    if ( typeof IntersectionObserver === 'undefined' ) { setCurrencyReady( true ); return; }
    const observer = new IntersectionObserver( entries => {
      if ( entries.some( entry => entry.isIntersecting ) ) {
        setCurrencyReady( true );
        observer.disconnect();
      }
    }, { rootMargin: '160px 0px' } );
    observer.observe( panel );
    return () => observer.disconnect();
  }, [ currencyReady ] );

  useEffect( () => {
    if ( !currencyReady ) return;
    void loadFxRate( fxBase, fxQuote );
  }, [ currencyReady, fxBase, fxQuote, loadFxRate ] );

  useEffect( () => {
    if ( !currencyReady || currencyCatalogLoadedRef.current ) return;
    currencyCatalogLoadedRef.current = true;
    void fetch( `${FX_API_BASE}/currencies`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    } )
      .then( async response => response.ok ? response.json() : null )
      .then( data => {
        const rows = Array.isArray( data ) ? data : [];
        const codes = rows
          .map( row => typeof row?.iso_code === 'string' ? row.iso_code.toUpperCase() : '' )
          .filter( code => /^[A-Z]{3}$/.test( code ) );
        if ( !codes.length ) {
          currencyCatalogLoadedRef.current = false;
          return;
        }
        const preferred = [ 'USD', 'INR' ];
        const seen = new Set<string>();
        const ordered = [ ...preferred, ...codes ].filter( code => codes.includes( code ) && !seen.has( code ) && seen.add( code ) );
        setCurrencyCodes( ordered );
      } )
      .catch( () => {
        currencyCatalogLoadedRef.current = false;
      } );
  }, [ currencyReady ] );


  const chooseUtilityPlace = useCallback( async ( slot: UtilityPlaceSlot, result: SearchResult ) => {
    ++utilitySearchSeqRef.current;
    const resolved = await resolveUtilityPlace( result );
    if ( !resolved ) {
      setUtilitySearchStatus( 'unavailable' );
      return;
    }

    if ( slot === 'route-from' || slot === 'route-to' ) {
      if ( slot === 'route-from' ) setRouteFrom( resolved );
      else setRouteTo( resolved );
      setRouteResult( null );
      setRouteError( false );
      setUtilityQueries( current => ( { ...current, [ slot ]: '' } ) );
      setUtilityResults( [] );
      setUtilityOpenSlot( null );
      setUtilityActive( -1 );
      setUtilitySearchStatus( 'idle' );
      utilityAutocompleteTokenRef.current = null;
      return;
    }

    const zone = await resolveUtilityTimeZone( resolved );
    if ( !zone ) {
      setUtilitySearchStatus( 'unavailable' );
      return;
    }
    const worldPlace: WorldTimeDestination = {
      name: resolved.name,
      addr: resolved.addr,
      lat: resolved.lat,
      lng: resolved.lng,
      ...( resolved.regionCode ? { regionCode: resolved.regionCode } : {} ),
      time: zone,
    };
    if ( slot === 'world-from' ) setWorldSource( worldPlace );
    else setWorldDestination( worldPlace );

    setUtilityQueries( current => ( { ...current, [ slot ]: '' } ) );
    setUtilityResults( [] );
    setUtilityOpenSlot( null );
    setUtilityActive( -1 );
    setUtilitySearchStatus( 'idle' );
    utilityAutocompleteTokenRef.current = null;
  }, [ resolveUtilityPlace, resolveUtilityTimeZone ] );

  const onUtilityKeyDown = ( slot: UtilityPlaceSlot, e: React.KeyboardEvent<HTMLInputElement> ) => {
    if ( e.key === 'Escape' ) {
      e.preventDefault();
      onUtilityQueryChange( slot, '' );
      return;
    }
    if ( utilityOpenSlot !== slot || !utilityResults.length ) return;
    if ( e.key === 'ArrowDown' ) {
      e.preventDefault();
      setUtilityActive( index => Math.min( index + 1, utilityResults.length - 1 ) );
    } else if ( e.key === 'ArrowUp' ) {
      e.preventDefault();
      setUtilityActive( index => Math.max( 0, index - 1 ) );
    } else if ( e.key === 'Enter' && utilityActive >= 0 ) {
      e.preventDefault();
      void chooseUtilityPlace( slot, utilityResults[ utilityActive ] );
    }
  };

  const onUtilityVoice = ( slot: UtilityPlaceSlot, transcript: string ) => {
    if ( utilitySearchTimer.current ) clearTimeout( utilitySearchTimer.current );
    utilityAutocompleteTokenRef.current = null;
    setUtilityQueries( current => ( { ...current, [ slot ]: transcript } ) );
    void runUtilityPlaceSearch( slot, transcript );
  };

  const swapRoutePlaces = () => {
    const nextFrom = routeTo;
    const nextTo = routeFrom;
    setRouteFrom( nextFrom );
    setRouteTo( nextTo );
    setRouteResult( null );
    setRouteError( false );
  };

  const checkRoute = async () => {
    if ( !ROUTE_REQUEST_ENABLED || !routeFrom || !routeTo || routeLoading ) return;
    setRouteLoading( true );
    setRouteError( false );
    setRouteResult( null );
    try {
      const response = await fetch( `${API_BASE}/vayulok/environment`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify( {
          operation: 'route_drive',
          originLatitude: routeFrom.lat,
          originLongitude: routeFrom.lng,
          destinationLatitude: routeTo.lat,
          destinationLongitude: routeTo.lng,
        } ),
      } );
      const data = response.ok ? await response.json() : null;
      const row = Array.isArray( data?.routes ) ? data.routes[ 0 ] : null;
      const distanceMeters = Number( row?.distanceMeters );
      const durationText = typeof row?.duration === 'string' ? row.duration : '';
      const durationSeconds = Number( durationText.replace( /s$/, '' ) );
      if ( !Number.isFinite( distanceMeters ) || !Number.isFinite( durationSeconds ) ) throw new Error( 'invalid route' );
      setRouteResult( {
        distanceMeters,
        durationSeconds,
        ...( typeof row?.polyline?.encodedPolyline === 'string' ? { encodedPolyline: row.polyline.encodedPolyline } : {} ),
      } );
    } catch {
      setRouteError( true );
    } finally {
      setRouteLoading( false );
    }
  };

  const swapFxPair = () => {
    const nextBase = fxQuote;
    const nextQuote = fxBase;
    ++fxRequestSeqRef.current;
    setFxBase( nextBase );
    setFxQuote( nextQuote );
    if ( fxRate && fxRate.base === fxBase && fxRate.quote === fxQuote && fxRate.rate > 0 ) {
      const reciprocal: FxRateState = {
        base: nextBase,
        quote: nextQuote,
        rate: 1 / fxRate.rate,
        date: fxRate.date,
        ts: fxRate.ts,
      };
      fxRateCache.current[ `${nextBase}/${nextQuote}` ] = reciprocal;
      setFxRate( reciprocal );
      setFxError( false );
    } else {
      setFxRate( null );
    }
  };

  const currencyOptions = useMemo( () => {
    const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames( [ 'en' ], { type: 'currency' } ) : null;
    return Array.from( new Set( [ ...currencyCodes, fxBase, fxQuote ] ) ).map( code => ( { key: code, label: names?.of( code ) || code, unit: code } ) );
  }, [ currencyCodes, fxBase, fxQuote ] );
  const chooseCurrency = ( side: CurrencySide, code: string ) => {
    if ( !currencyCodeSet.has( code ) && code !== fxBase && code !== fxQuote ) return;
    if ( side === 'base' && code !== fxQuote && code !== fxBase ) { setFxBase( code ); setFxRate( null ); }
    if ( side === 'quote' && code !== fxBase && code !== fxQuote ) { setFxQuote( code ); setFxRate( null ); }
  };

  const runSearch = useCallback( async ( text: string ) => {
    const requestSeq = ++searchRequestSeqRef.current;
    const coordinates = coordinatePlace( text );
    if ( coordinates ) {
      setResults( [ { name: coordinates.name, addr: coordinates.addr, place: coordinates } ] );
      setOpen( true );
      setActive( 0 );
      setSearchStatus( 'idle' );
      return;
    }
    // A partial coordinate pair is not a Places query. Wait for the second number.
    if ( /^[\d+.,\s-]+$/.test( text ) && text.includes( ',' ) ) {
      setResults( [] );
      setOpen( false );
      setActive( -1 );
      setSearchStatus( 'no-results' );
      return;
    }
    const local = localCityResults( text );
    const localFallback = () => {
      autocompleteTokenRef.current = null;
      setResults( local );
      setActive( local.length ? 0 : -1 );
      setOpen( local.length > 0 );
      setSearchStatus( local.length ? 'idle' : 'unavailable' );
    };
    if ( !MAPS_KEY || !text.trim() ) { localFallback(); return; }
    setMapViewRequested( true );
    setMapCanvasRequested( true );
    setSearchStatus( 'searching' );
    // Explicit search can precede the deferred Maps loader. Wait briefly without
    // dispatching a provider request, and stop if this search has been superseded.
    const w = window as unknown as { google?: { maps?: { importLibrary?: unknown; places?: unknown } } };
    for ( let attempt = 0; attempt < 50 && !w.google?.maps?.importLibrary && !w.google?.maps?.places; attempt++ ) {
      if ( requestSeq !== searchRequestSeqRef.current ) return;
      await new Promise( resolve => setTimeout( resolve, 100 ) );
    }
    if ( requestSeq !== searchRequestSeqRef.current ) return;
    const lib = await ensurePlacesLibrary();
    if ( requestSeq !== searchRequestSeqRef.current ) return;
    const Auto = lib?.AutocompleteSuggestion as {
      fetchAutocompleteSuggestions?: ( req: Record<string, unknown> ) => Promise<{ suggestions?: unknown[] }>;
    } | undefined;
    const Token = lib?.AutocompleteSessionToken as ( new () => unknown ) | undefined;

    if ( !Auto?.fetchAutocompleteSuggestions || !Token ) { localFallback(); return; }

    try {
      if ( !autocompleteTokenRef.current ) autocompleteTokenRef.current = new Token();
      const out = await Auto.fetchAutocompleteSuggestions( {
        input: text,
        sessionToken: autocompleteTokenRef.current,
      } );
      if ( requestSeq !== searchRequestSeqRef.current ) return;
      const mapped: SearchResult[] = ( Array.isArray( out?.suggestions ) ? out.suggestions : [] )
        .map( suggestion => {
          const prediction = ( suggestion as { placePrediction?: SearchResult['prediction'] & {
            mainText?: { text?: string; toString?: () => string };
            secondaryText?: { text?: string; toString?: () => string };
            text?: { toString?: () => string };
          } } )?.placePrediction;
          if ( !prediction ) return null;
          const name = prediction.mainText?.text
            || prediction.mainText?.toString?.()
            || prediction.text?.toString?.()
            || 'Place';
          const addr = prediction.secondaryText?.text
            || prediction.secondaryText?.toString?.()
            || '';
          return { name: String( name ), addr: String( addr ), prediction };
        } )
        .filter( Boolean )
        .slice( 0, 6 ) as SearchResult[];
      if ( !mapped.length && local.length ) { localFallback(); return; }
      setResults( mapped );
      setActive( mapped.length ? 0 : -1 );
      setOpen( mapped.length > 0 );
      setSearchStatus( mapped.length ? 'idle' : 'no-results' );
    } catch {
      if ( requestSeq !== searchRequestSeqRef.current ) return;
      localFallback();
    }
  }, [ ensurePlacesLibrary ] );


  const applyPlaceQuery = ( v: string ) => {
    ++searchRequestSeqRef.current;
    ++selectionSeqRef.current;
    setSharedLocationNotice( '' );
    setMapCandidate( null );
    if ( !hasSelection ) setHasSelection( true );
    setQuery( v );
    setResults( [] );
    setOpen( false );
    setActive( -1 );
    if ( searchTimer.current ) clearTimeout( searchTimer.current );
    if ( !v.trim() ) {
      autocompleteTokenRef.current = null;
      setSearchStatus( 'idle' );
      return;
    }
    setSearchStatus( 'searching' );
    // SEARCH_DEBOUNCE_MS limits billable autocomplete requests while typing.
    searchTimer.current = setTimeout( () => { void runSearch( v ); }, SEARCH_DEBOUNCE_MS );
  };

  const choose = useCallback( async ( r: SearchResult ) => {
    ++searchRequestSeqRef.current;
    if ( searchTimer.current ) clearTimeout( searchTimer.current );
    const seq = ++selectionSeqRef.current;
    setSharedLocationNotice( '' );
    setSearchStatus( 'searching' );
    let next = r.place;

    if ( !next ) {
      if ( !MAPS_KEY ) { setHasSelection( true ); setSearchStatus( 'unavailable' ); return false; }
      setMapViewRequested( true );
      setMapCanvasRequested( true );
      // Shared and saved place IDs can be opened before Maps finishes loading.
      // Reuse the same bounded namespace wait as autocomplete; never dispatch while superseded.
      const w = window as unknown as { google?: { maps?: { importLibrary?: unknown; Geocoder?: unknown } } };
      for ( let attempt = 0; attempt < 50 && !w.google?.maps?.importLibrary && !w.google?.maps?.Geocoder; attempt++ ) {
        if ( seq !== selectionSeqRef.current ) return false;
        await new Promise( resolve => setTimeout( resolve, 100 ) );
      }
      if ( seq !== selectionSeqRef.current ) return false;
      const gc = await ensureGeocoder();
      if ( seq !== selectionSeqRef.current ) return false;
      const geocode = gc?.geocode?.bind( gc );
      if ( !geocode ) {
        setHasSelection( true );
        setSearchStatus( 'unavailable' );
        return false;
      }
      let placeId = r.prediction?.placeId;
      if ( !placeId ) {
        try { placeId = r.prediction?.toPlace?.()?.id; } catch { /* address fallback below */ }
      }
      next = await new Promise<PlaceState | undefined>( resolve => {
        geocode(
          placeId ? { placeId } : { address: r.addr || r.name },
          ( rows: unknown[] | null, status: string ) => {
            if ( status !== 'OK' || !Array.isArray( rows ) || !rows.length ) {
              resolve( undefined );
              return;
            }
            const row = rows[ 0 ] as {
              formatted_address?: string;
              place_id?: string;
              geometry?: {
                location?: { lat: () => number; lng: () => number };
                viewport?: { toJSON?: () => { north: number; south: number; east: number; west: number } };
              };
              address_components?: { types?: string[]; short_name?: string }[];
            };
            const lat = row.geometry?.location?.lat?.();
            const lng = row.geometry?.location?.lng?.();
            if ( !Number.isFinite( lat ) || !Number.isFinite( lng ) ) {
              resolve( undefined );
              return;
            }
            const country = row.address_components?.find( c => c.types?.includes( 'country' ) )?.short_name;
            const viewport = row.geometry?.viewport?.toJSON?.();
            resolve( {
              name: row.formatted_address?.split( ',' )[ 0 ] || r.name,
              addr: row.formatted_address || r.addr || r.name,
              lat: lat as number,
              lng: lng as number,
              ...( row.place_id || placeId ? { placeId: row.place_id || placeId } : {} ),
              ...( viewport && [ viewport.north, viewport.south, viewport.east, viewport.west ].every( Number.isFinite ) ? { viewport } : {} ),
              ...( country ? { regionCode: country.toUpperCase() } : {} ),
            } );
          },
        );
      } ).catch( () => undefined );
      if ( seq !== selectionSeqRef.current ) return false;
      autocompleteTokenRef.current = null;
    }

    if ( seq !== selectionSeqRef.current ) return false;
    if ( !next || !Number.isFinite( next.lat ) || !Number.isFinite( next.lng ) || Math.abs( next.lat ) > 90 || Math.abs( next.lng ) > 180 ) {
      setHasSelection( true );
      setSearchStatus( 'unavailable' );
      return false;
    }
    setMapViewRequested( true );
    setMapCanvasRequested( true );
    resetLocationReadings();
    setPlace( next );
    setHasSelection( true );
    setMapCandidate( null );
    // Search is an action, not a second location display. The committed place is
    // already shown in the existing location/date/time context row.
    setQuery( '' );
    setOpen( false );
    setResults( [] );
    setActive( -1 );
    setSearchStatus( 'idle' );
    return true;
  }, [ ensureGeocoder, resetLocationReadings ] );

  // The fragment carries only a validated location reference and mode, never weather/AQI data.
  // A shared provider ID is resolved with the existing Geocoder on opening; do not
  // fetch the default city's environmental readings while that selection is pending.
  useEffect( () => {
    const openShared = () => {
      const hash = window.location.hash;
      if ( !hash.startsWith( '#climate=' ) ) { sharedHashRef.current = ''; return; }
      if ( externalLocation || hash === sharedHashRef.current ) return;
      sharedHashRef.current = hash;
      const shared = parseClimateShareHash( hash );
      const result = shared ? climateLocationResult( shared.ref ) : null;
      if ( !shared || !result ) { setSharedLocationNotice( 'This location link is invalid. Choose a place using search.' ); return; }
      selectDetailTab( shared.mode );
      if ( !result.place ) {
        setHasSelection( false );
        resetLocationReadings();
      }
      const pending = choose( result );
      const seq = selectionSeqRef.current;
      void pending.then( ok => {
        if ( seq !== selectionSeqRef.current || ok ) return;
        setHasSelection( true );
        setSharedLocationNotice( 'The shared location could not be resolved. Choose another place.' );
      } );
    };
    openShared();
    window.addEventListener( 'hashchange', openShared );
    return () => window.removeEventListener( 'hashchange', openShared );
  }, [ choose, externalLocation, selectDetailTab, resetLocationReadings ] );

  const onKeyDown = ( e: React.KeyboardEvent<HTMLInputElement> ) => {
    if ( e.nativeEvent.isComposing ) return;
    if ( e.key === 'Escape' ) {
      e.preventDefault();
      applyPlaceQuery( '' );
      return;
    }
    if ( !open || !results.length ) return;
    if ( e.key === 'ArrowDown' ) { e.preventDefault(); setActive( i => Math.min( i + 1, results.length - 1 ) ); }
    else if ( e.key === 'ArrowUp' ) { e.preventDefault(); setActive( i => Math.max( i - 1, 0 ) ); }
    else if ( e.key === 'Enter' ) { e.preventDefault(); if ( active >= 0 ) void choose( results[ active ] ); }
  };

  useEffect( () => () => {
    if ( searchTimer.current ) clearTimeout( searchTimer.current );
    if ( utilitySearchTimer.current ) clearTimeout( utilitySearchTimer.current );
  }, [] );

  // The floating Air card and the on-map label read these. The former LEFT-panel
  // derivations (photo rail, 24h forecast rail, best-outside / rain signals, 4-day
  // outlook, weather-context) were removed with the panel they fed; the underlying
  // weather/air history + forecast state is still fetched and kept intact for the
  // Weather phase and the map layers.
  const retryCurrentReadings = () => {
    const key = `${place.lat.toFixed( 4 )},${place.lng.toFixed( 4 )}:${place.regionCode || ''}`;
    delete cache.current[ key ];
    setDataLoading( true );
    setRefreshNonce( current => current + 1 );
  };
  const previewPlace = mapCandidate || place;
  // Keyless builds cannot initialize Google Maps; keep the local fallback in that case.
  const hasMapBrowserKey = Boolean( MAPS_KEY );
  const mapPhase = climateMapPhase( hasMapBrowserKey, mapCanvasRequested, mapLifecycle );
  const locationZoneReady = locationTime.source === 'google'
    || locationTime.source === 'fixed'
    || ( locationTime.source === 'default' && ( place.regionCode || '' ).toUpperCase() === 'IN' );
  const locationTimeReady = clockNow != null && locationZoneReady;
  const locationClock = locationTimeReady && clockNow != null ? formatLocationClock( clockNow, locationTime.timeZoneId ) : '';
  const locationDate = locationTimeReady && clockNow != null ? formatLocationDate( clockNow, locationTime.timeZoneId ) : '';
  const locationZoneLabel = locationZoneReady ? locationTime.shortLabel : '';
  const displayTimeZoneId = locationZoneReady ? locationTime.timeZoneId : 'UTC';
  useEffect( () => {
    if ( !onClimateClockChange ) return;
    const date = clockNow != null && locationZoneReady ? worldDateTimeInput( clockNow, displayTimeZoneId ).slice( 0, 10 ) : '';
    const today = date ? weatherDaily.find( day => Number.isFinite( day.time ) && new Date( day.time ).toISOString().slice( 0, 10 ) === date ) : undefined;
    const nextDay = today ? weatherDaily.find( day => day.time === today.time + 86400000 ) : undefined;
    onClimateClockChange( {
      placeName: place.name, regionCode: place.regionCode, now: clockNow,
      timeZoneId: locationZoneReady ? displayTimeZoneId : undefined, zoneLabel: locationZoneLabel || undefined,
      sunrise: today?.sunrise, sunset: today?.sunset, moonPhase: today?.moonPhase, moonrise: today?.moonrise, moonset: today?.moonset, nextSunrise: nextDay?.sunrise,
    } );
  }, [ onClimateClockChange, place.name, place.regionCode, clockNow, locationZoneReady, displayTimeZoneId, locationZoneLabel, weatherDaily ] );
  const airAge = air?.updatedAt && Number.isFinite( apiTimestamp( air.updatedAt ) ) ? relativeAgeLabel( air.updatedAt ) : null;
  const weatherAge = weather?.currentTime && Number.isFinite( apiTimestamp( weather.currentTime ) ) ? relativeAgeLabel( weather.currentTime ) : null;

  const currentWorldDestination: WorldTimeDestination = {
    name: place.name,
    addr: place.addr,
    lat: place.lat,
    lng: place.lng,
    ...( place.regionCode ? { regionCode: place.regionCode } : {} ),
    time: locationTime,
  };
  const effectiveWorldSource = worldSource || currentWorldDestination;
  const fromZone = effectiveWorldSource.time;
  const toZone = worldDestination.time;
  const fromReady = fromZone.source !== 'pending' && fromZone.source !== 'unavailable';
  const toReady = toZone.source !== 'pending' && toZone.source !== 'unavailable';
  const worldMoment = clockNow;
  const worldDisplay = ( target: WorldTimeDestination, ready: boolean ) => ( {
    name: target.name, addr: target.addr,
    clock: ready && worldMoment != null ? formatLocationClock( worldMoment, target.time.timeZoneId ) : '',
    date: ready && worldMoment != null ? formatLocationDate( worldMoment, target.time.timeZoneId ) : '',
    zone: ready && worldMoment != null ? timeZoneShortLabel( target.time.timeZoneId, target.time.timeZoneName, worldMoment ) : '',
    zoneId: ready ? target.time.timeZoneId : '',
    offset: ready && worldMoment != null ? utcOffsetLabel( worldTimeDifference( worldMoment, 'UTC', target.time.timeZoneId ) ) : '',
  } );
  const forecastPoints = airForecast.slice( 0, airForecastHours );
  // The parser selects the returned local index, then Universal AQI. Map layers are independent.
  const displayAir = air;
  const currentAirColor = reportedAirColor( displayAir );
  const currentAirCategory = displayAir?.indexes?.find( index => index.code === displayAir?.indexCode )?.category || 'Category unavailable';
  const airDial = displayAir ? currentAirDial( displayAir.indexCode, displayAir.aqi ) : null;
  const currentPm25 = displayAir?.pollutants.find( pollutant => pollutant.code === 'pm25' && Number.isFinite( pollutant.value ) );
  const dominantReading = displayAir?.pollutants.find( pollutant => pollutant.code === displayAir?.dominant && Number.isFinite( pollutant.value ) );
  const observedTime = displayAir?.updatedAt ? apiTimestamp( displayAir.updatedAt ) : NaN;
  const peakFraction = ( pollutant: NonNullable<AirState['pollutants']>[number] ) => {
    const reported = airHistory.filter( point => Number.isFinite( observedTime ) && point.time <= observedTime && point.time >= observedTime - 86400000 ).flatMap( point => ( point.pollutants || [] ).filter( row => row.code === pollutant.code && row.unit === pollutant.unit && Number.isFinite( row.value ) && row.value >= 0 ).map( row => row.value ) );
    if ( !reported.length || !Number.isFinite( pollutant.value ) || pollutant.value < 0 ) return null;
    const peak = Math.max( pollutant.value, ...reported );
    return peak > 0 ? pollutant.value / peak * 100 : 0;
  };
  const airCategoryText = currentAirCategory.replace( /\s+air quality$/i, '' );
  const airPrevious = air && displayAir?.indexCode ? historicalAirChange( air, airHistory, displayAir.indexCode ) : null;
  const tempPrevious = weather ? historicalWeatherChange( weather, weatherHistory, 'temp' ) : null;
  const humidityPrevious = weather ? historicalWeatherChange( weather, weatherHistory, 'humidity' ) : null;
  const todayCivil = clockNow !== null && locationZoneReady ? Date.parse( worldDateTimeInput( clockNow, displayTimeZoneId ).slice( 0, 10 ) + 'T00:00:00Z' ) : NaN;
  const forecastDays = useMemo( () => weatherDaily.filter( day => !Number.isFinite( todayCivil ) || day.time >= todayCivil ), [ weatherDaily, todayCivil ] );
  const todayWeather = weatherDaily.find( day => day.time === todayCivil );
  const todayRange = currentTemperatureRange( weather?.temp, todayWeather?.min, todayWeather?.max );
  const pastDayRange = currentTemperatureRange( weather?.temp, weather?.dayMin, weather?.dayMax );
  const weatherRange = todayRange || pastDayRange;
  const selectedDay = forecastDays.find( day => day.time === selectedDayTime ) || forecastDays[ 0 ];
  const dailyTemperatureRanges = dailyForecastTemperatureRanges( forecastDays );
  const timelineTime = ( timestamp: number ) => formatTimelinePointLabel( timestamp, displayTimeZoneId, locationZoneLabel );
  const timelineDay = ( timestamp: number ) => formatTimelineDayLabel( timestamp, displayTimeZoneId );
  const timelineHour = ( timestamp: number ) => formatTimelineHourLabel( timestamp, displayTimeZoneId );
  const timelineCompact = ( timestamp: number ) => formatCompactTimelinePointLabel( timestamp, displayTimeZoneId );
  const timelineZone = ( timestamp: number ) => timeZoneShortLabel( displayTimeZoneId, locationZoneLabel || displayTimeZoneId, timestamp );
  const selectedDayKey = selectedDay?.time ?? null;
  const selectedDayHours = useMemo( () => selectedDayKey !== null ? ( locationZoneReady ? weatherHoursOnDay( weatherHourly, selectedDayKey, displayTimeZoneId ) : [] ) : weatherHourly.slice( 0, 24 ), [ weatherHourly, selectedDayKey, displayTimeZoneId, locationZoneReady ] );
  const neededWeatherHours = useMemo( () => selectedDayTime !== null && selectedDayKey !== null && clockNow !== null && locationZoneReady
    ? weatherHoursForDay( selectedDayKey, clockNow, displayTimeZoneId, extendedWeatherAvailable, shortWeatherCoverage ) : null, [ selectedDayTime, selectedDayKey, clockNow, locationZoneReady, displayTimeZoneId, extendedWeatherAvailable, shortWeatherCoverage ] );
  // Adjust state during render (React's supported alternative to a set-state effect); the guard makes it settle in one extra render.
  if ( LEGACY_MAP_ENABLED && detailTab === 'weather' && neededWeatherHours !== null && neededWeatherHours > weatherHours ) setWeatherHours( neededWeatherHours );
  const chooseForecastDay = ( time: number ) => { setSelectedDayTime( time ); setWeatherHourInspectIdx( 0 ); };
  const airForecastPeriodControl = <ReferencePeriods<24 | 48 | 96> options={ [ { key: 24, label: '24h' }, { key: 48, label: '48h' }, { key: 96, label: '4 days' } ] } value={ airForecastHours } onChange={ hours => { setAirForecastHours( hours ); setAirForecastInspectIdx( 0 ); } } label="Air forecast period" />;
  const airHistoryPeriodControl = <ReferencePeriods<24 | 168 | 720> options={ [ { key: 24, label: '24 hours' }, { key: 168, label: '7 days' }, { key: 720, label: '30 days' } ] } value={ historyRange } onChange={ hours => { setHistoryRange( hours ); setHistoryInspectIdx( null ); setAirHistoryRequested( true ); } } label="Air history period" />;
  const supportedWeatherPeriods: ( 0 | WeatherForecastHours )[] = shortWeatherCoverage ? [ 0, 24, 48, 72 ] : [ 0, 24, 48, 96, 240 ];
  const effectiveWeatherPeriod = supportedWeatherPeriods.includes( weatherForecastPeriod ) ? weatherForecastPeriod : 0;
  const weatherPeriodControl = <ReferencePeriods<0 | WeatherForecastHours> options={ supportedWeatherPeriods.map( hours => ( { key: hours, label: hours === 0 ? '10 days' : hours + 'h' } ) ) } value={ effectiveWeatherPeriod } onChange={ hours => { setWeatherForecastPeriod( hours ); setWeatherHourInspectIdx( 0 ); if ( hours ) setWeatherHours( hours ); } } label="Weather forecast period" />;
  const weatherHistoryPeriodControl = <ReferencePeriods<24> options={ [ { key: 24, label: 'Last 24 hours' } ] } value={ 24 } onChange={ () => {} } label="Weather history period" />;
  const referenceWeatherHours = weatherHourly.slice( 0, effectiveWeatherPeriod || 24 );
  const retryForecast = () => {
    const key = `${place.lat.toFixed( 4 )},${place.lng.toFixed( 4 )}:${place.regionCode || ''}:${detailTab === 'air' ? 'air' : weatherRequestHours}`;
    delete forecastCache.current[ key ];
    setForecastRetry( value => value + 1 );
  };
  const retryHistory = () => {
    delete historyCache.current[ `${place.lat.toFixed( 4 )},${place.lng.toFixed( 4 )}:${historyRange}` ];
    setHistoryRetry( value => value + 1 );
  };
  const retryWeatherHistory = () => {
    delete weatherHistoryCache.current[ `${place.lat.toFixed( 4 )},${place.lng.toFixed( 4 )}` ];
    setWeatherHistoryRetry( value => value + 1 );
  };
  const worldFrom = worldDisplay( effectiveWorldSource, fromReady );
  const worldTo = worldDisplay( worldDestination, toReady );
  const worldOffset = worldMoment != null && fromReady && toReady
    ? worldTimeDifference( worldMoment, fromZone.timeZoneId, toZone.timeZoneId ) : null;
  const worldDayDifference = worldMoment != null && fromReady && toReady
    ? ( Date.parse( worldDateTimeInput( worldMoment, toZone.timeZoneId ).slice( 0, 10 ) + 'T00:00:00Z' )
      - Date.parse( worldDateTimeInput( worldMoment, fromZone.timeZoneId ).slice( 0, 10 ) + 'T00:00:00Z' ) ) / 86400000
    : NaN;
  const swapWorldPlaces = () => {
    setWorldSource( worldDestination );
    setWorldDestination( effectiveWorldSource );
  };

  const currentWeatherHighlights = new Set( [ 'Humidity', 'Wind' ] );
  const humidityLevel = humidityPercent( weather?.humidity );
  const windBearing = windCompass( weather?.windDeg );
  const ultraviolet = uvIndicator( weather?.uv );
  const precipitationDetailKeys = new Set( [ 'Precipitation type', 'Precipitation · past hour', 'Precipitation · past 24h', 'Snowfall · past hour', 'Snowfall · past 24h' ] );
  const primaryWeatherRows: { k: string; v: string; detail?: string }[] = weather ? [
    Number.isFinite( weather.feelsLike ) ? { k: 'Feels like', v: measure( weather.feelsLike, '°C' ) } : null,
    Number.isFinite( weather.humidity ) ? { k: 'Humidity', v: `${weather.humidity}%` } : null,
    Number.isFinite( weather.windSpeed ) || weather.windDir ? { k: 'Wind', v: Number.isFinite( weather.windSpeed ) ? measure( weather.windSpeed, weather.windUnit || 'km/h' ) : weather.windDir || '—', detail: [ Number.isFinite( weather.windSpeed ) ? weather.windDir : '', Number.isFinite( weather.windDeg ) ? `${Math.round( weather.windDeg as number )}°` : '' ].filter( Boolean ).join( ' ' ) } : null,
    Number.isFinite( weather.visibilityKm ) ? { k: 'Visibility', v: measure( weather.visibilityKm, 'km' ) } : null,
    pastDayRange ? { k: 'Past 24h range', v: measure( pastDayRange.low, '°C' ) + ' — ' + measure( pastDayRange.high, '°C' ) } : null,
    Number.isFinite( weather.rainProb ) ? { k: LEGACY_MAP_ENABLED ? 'Rain chance' : 'Precipitation chance', v: String( weather.rainProb ) + '%' } : null,
    Number.isFinite( weather.uv ) ? { k: 'UV index', v: String( weather.uv ) } : null,
    Number.isFinite( weather.pressureHpa ) ? { k: LEGACY_MAP_ENABLED ? 'Pressure' : 'Sea-level pressure', v: measure( weather.pressureHpa, 'hPa' ) } : null,
    Number.isFinite( weather.cloudCover ) ? { k: 'Cloud cover', v: `${weather.cloudCover}%` } : null,
    !LEGACY_MAP_ENABLED && Number.isFinite( weather.stormProb ) ? { k: 'Thunderstorm chance', v: `${weather.stormProb}%` } : null,
  ].filter( item => item !== null ) : [];
  const extraWeatherRows = weather ? [
    !LEGACY_MAP_ENABLED && todayRange && pastDayRange ? { k: 'Past 24h range', v: measure( pastDayRange.low, '°C' ) + ' — ' + measure( pastDayRange.high, '°C' ) } : null,
    Number.isFinite( weather.windGust ) ? { k: 'Wind gust', v: measure( weather.windGust, weather.windGustUnit || weather.windUnit || 'km/h' ) } : null,
    Number.isFinite( weather.rainMm ) ? { k: LEGACY_MAP_ENABLED ? 'Rain amount' : 'Precipitation · past hour', v: measure( weather.rainMm, 'mm' ) } : null,
    Number.isFinite( weather.dewPoint ) ? { k: 'Dew point', v: measure( weather.dewPoint, '°C' ) } : null,
    Number.isFinite( weather.heatIndex ) ? { k: 'Heat index', v: measure( weather.heatIndex, '°C' ) } : null,
    Number.isFinite( weather.wetBulb ) ? { k: 'Wet bulb', v: measure( weather.wetBulb, '°C' ) } : null,
    Number.isFinite( weather.windChill ) ? { k: 'Wind chill', v: measure( weather.windChill, '°C' ) } : null,
    weather.precipitationType ? { k: LEGACY_MAP_ENABLED ? 'Precipitation' : 'Precipitation type', v: moonPhaseLabel( weather.precipitationType ) } : null,
    Number.isFinite( weather.recentQpf ) ? { k: LEGACY_MAP_ENABLED ? '24h precip' : 'Precipitation · past 24h', v: measure( weather.recentQpf, 'mm' ) } : null,
    !LEGACY_MAP_ENABLED && Number.isFinite( weather.snowMm ) ? { k: 'Snowfall · past hour', v: measure( weather.snowMm, 'mm' ) } : null,
    !LEGACY_MAP_ENABLED && Number.isFinite( weather.recentSnowMm ) ? { k: 'Snowfall · past 24h', v: measure( weather.recentSnowMm, 'mm' ) } : null,
    !LEGACY_MAP_ENABLED && Number.isFinite( weather.temperatureChange ) ? { k: 'Temperature change · 24h', v: ( ( weather.temperatureChange as number ) > 0 ? '+' : '' ) + measure( weather.temperatureChange, '°C', true ) } : null,
    LEGACY_MAP_ENABLED && Number.isFinite( weather.stormProb ) ? { k: 'Storm', v: `${weather.stormProb}%` } : null,
  ].filter( ( item ): item is { k: string; v: string } => item !== null ) : [];
  // Group only the provider fields already present; keep every reported value, including zero.
  const weatherMeasurementRows = Array.from( new Map( [ ...primaryWeatherRows, ...extraWeatherRows ].map( item => [ item.k, item ] ) ).values() );
  const weatherMeasurementSections = [
    { title: 'Temperature', keys: [ 'Feels like', 'Past 24h range', 'Dew point', 'Heat index', 'Wet bulb', 'Wind chill', 'Temperature change · 24h' ] },
    { title: 'Atmosphere', keys: [ 'Humidity', 'Visibility', 'UV index', 'Sea-level pressure', 'Cloud cover' ] },
    { title: 'Wind', keys: [ 'Wind', 'Wind gust' ] },
    { title: 'Precipitation', keys: [ 'Precipitation chance', 'Thunderstorm chance', 'Precipitation type', 'Precipitation · past hour', 'Precipitation · past 24h', 'Snowfall · past hour', 'Snowfall · past 24h' ] },
  ];
  const groupedWeatherMeasurements = [
    ...weatherMeasurementSections.map( section => ( { title: section.title, rows: weatherMeasurementRows.filter( item => section.keys.includes( item.k ) ) } ) ),
    { title: 'Other measurements', rows: weatherMeasurementRows.filter( item => !weatherMeasurementSections.some( section => section.keys.includes( item.k ) ) ) },
  ].filter( section => section.rows.length > 0 );
  const fxNumber = fxAmount.trim() === '' ? NaN : Number( fxAmount );
  const fxConverted = fxRate && Number.isFinite( fxNumber ) && fxNumber >= 0 ? fxNumber * fxRate.rate : NaN;
  const precipitationAvailable = Boolean( weatherPrecipitationMapType( place ) );
  const locationDetail = place.addr && place.addr !== place.name
    ? ( place.addr.startsWith( place.name + ',' ) ? place.addr.slice( place.name.length + 1 ).trim() : place.addr )
    : '';
  const changeHeatmapOpacity = ( value: number ) => {
    const next = clamp( value, 20, 100 );
    heatmapOpacityRef.current = next;
    setHeatmapOpacity( next );
    ( heatmapOverlayRef.current as { setOpacity?: ( opacity: number ) => void } | null )?.setOpacity?.( next / 100 );
    ( weatherOverlayRef.current as { setOpacity?: ( opacity: number ) => void } | null )?.setOpacity?.( next / 100 );
  };
  const retryMap = () => { mapAttemptRef.current += 1; setStreetViewNotice( '' ); setStreetViewVisible( false ); setMapLifecycle( state => transitionMapLifecycle( state, 'retry' ) ); setMapInitNonce( n => n + 1 ); };

  return (
    <section className={ LEGACY_MAP_ENABLED ? "vl-live" : "vl-live vl-live-clock-layout" } aria-label="Nano Climate conditions" data-google-attribution-exemption={ OMIT_GOOGLE_ATTRIBUTION ? 'true' : 'false' }>
      <VayuLokUiStyles />
      { !LEGACY_MAP_ENABLED && <ReferenceTimelineStyles /> }
      { hero && ( LEGACY_MAP_ENABLED || !heroClock ) && <div className="vl-live-workspace-hero">{ hero }{ LEGACY_MAP_ENABLED && heroClock }</div> }
      <div className={ LEGACY_MAP_ENABLED ? 'vl-live-legacy-workspace' : 'vl-live-connected-workspace' } data-v13-mode={ !LEGACY_MAP_ENABLED ? detailTab : undefined } data-v13-hero={ !LEGACY_MAP_ENABLED && heroClock ? 'true' : undefined }>
      <div className="nc-v15-hero-frame"><div className="nc-v15-hero-left">
      { !LEGACY_MAP_ENABLED && heroClock && <div className="nc-v13-hero-copy">{ hero }</div> }
      {/* Search is ALWAYS rendered - it does not wait for the map to paint, so a user can look up
          a city or pincode while the map is still loading or if it fails entirely. The map is a
          visualization layer, not a prerequisite for searching or for the environmental data. */}
      <div className="vl-live-map-search">
        <label className="vl-live-sr-only" htmlFor="vl-live-search">Search a city or place</label>
        <div className="vl-live-search">
          <div className="vl-live-search-field" data-public-search-field="compact">
              <PublicSearchLabel>{ 'Search city, locality or PIN code' }</PublicSearchLabel>
            <input
              id="vl-live-search"
              type="search"
              role="combobox"
              aria-controls="vl-live-search-results"
              aria-expanded={ open }
              aria-activedescendant={ open && active >= 0 ? `vl-live-search-option-${active}` : undefined }
              aria-autocomplete="list"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={ false }
              placeholder="Search city, locality or PIN code"
              value={ query }
              onChange={ e => applyPlaceQuery( e.target.value ) }
              onFocus={ () => {
                if ( query.trim() ) {
                  if ( results.length ) setOpen( true );
                  else void runSearch( query );
                }
              } }
              onKeyDown={ onKeyDown }
            />
            <PublicSearchAccessories query={ query } onClear={ () => applyPlaceQuery( '' ) } onTranscript={ transcript => {
                autocompleteTokenRef.current = null;
                applyPlaceQuery( transcript );
              } } />
          </div>
          <div className="vl-live-suggestion-panel" data-public-picker-panel="" hidden={ !open || !results.length }><ul className="vl-live-search-results" id="vl-live-search-results" role="listbox" aria-label="Matching places">
            { results.map( ( r, i ) => (
              <li key={ `${r.name}-${r.addr}-${i}` } id={ `vl-live-search-option-${i}` } role="option" data-public-picker-option="" aria-selected={ i === active } onPointerDown={ e => { e.preventDefault(); void choose( r ); } }>
                <svg className="vl-live-search-result-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d={ MATERIAL_SYMBOL_PATHS.location } /></svg>
                <span className="vl-live-search-result-text">
                  <strong>{ r.name }</strong>{ r.addr && <span>{ r.addr }</span> }
                </span>
              </li>
            ) ) }
          </ul><div className="vl-live-suggestion-count"><span role="status">{ results.length } { results.length === 1 ? 'result' : 'results' }</span>{ !OMIT_GOOGLE_ATTRIBUTION && results.some( r => r.prediction ) && <span className="vl-live-place-credit" translate="no" data-wc-no-translate="true">Google Maps</span> }</div></div>
          {/* "Searching…" is announced to screen readers (aria-live) but visually hidden, so the
              field stays light and uncluttered while typing. Only genuine end states - no result,
              or an actual failure - show visible helper text. */}
          { searchStatus === 'searching' && <p className="vl-live-sr-only" role="status" aria-live="polite">Searching places…</p> }
          { searchStatus === 'no-results' && <p className="vl-live-search-status" role="status">0 results. Try another city, PIN code or latitude, longitude.</p> }
          { searchStatus === 'unavailable' && <p className="vl-live-search-status" role="status">{ publicActionText( 'blocked' ) } Try a listed city or enter latitude, longitude.</p> }
        </div>
      </div>

      <section className="vl-live-workspace-location" ref={ mapRegionRef } aria-label="Selected climate location">
                {/* Keep the selected place and mode together. The hero clock already
                    displays local time; preserve the standalone/legacy clock fallback. */}
                <div className="vl-live-reading-header">
                  <div className="vl-live-air-context" aria-label={ LEGACY_MAP_ENABLED || !onClimateClockChange ? 'Selected location and local time' : 'Selected location' } data-wc-no-translate="true">
                    <div className="vl-live-air-context-item is-location" title={ place.addr || place.name }>
                      { LEGACY_MAP_ENABLED && <svg viewBox="0 -960 960 960" aria-hidden="true"><path d={ MATERIAL_SYMBOL_PATHS.location } /></svg> }
                      <VayuLokLocationActions
                        place={ place }
                        mode={ detailTab }
                        enabled={ hasSelection }
                        showShare={ !LEGACY_MAP_ENABLED }
                        detail={ !LEGACY_MAP_ENABLED && locationDetail ? <small className="vl-live-location-address">{ locationDetail }</small> : undefined }
                      >
                        <span className="vl-live-location-label"><strong>{ place.name }</strong>{ LEGACY_MAP_ENABLED && locationDetail && <small>{ locationDetail }</small> }</span>
                      </VayuLokLocationActions>
                    </div>
                    { ( LEGACY_MAP_ENABLED || !onClimateClockChange ) && <span
                      className="vl-live-air-context-item is-time"
                      title={ locationTime.source === 'google'
                        ? locationTime.timeZoneName
                        : locationTime.source === 'default'
                          ? 'India Standard Time'
                          : locationTime.source === 'pending'
                            ? 'Finding local time'
                            : 'Local time unavailable' }
                    >
                      <svg viewBox="0 -960 960 960" aria-hidden="true"><path d={ MATERIAL_SYMBOL_PATHS.schedule } /></svg>
                      <span className="vl-live-local-datetime">
                        { clockNow == null ? (
                          <small className="vl-live-local-time-status">Local time</small>
                        ) : locationTimeReady ? (
                          <time dateTime={ new Date( clockNow ).toISOString() } suppressHydrationWarning>
                            { locationDate } · { locationClock } { locationZoneLabel }
                          </time>
                        ) : (
                          <small className="vl-live-local-time-status">{ locationTime.source === 'pending' ? 'Finding local time…' : 'Local time unavailable' }</small>
                        ) }
                      </span>
                    </span> }
                  </div>

                  {/* A single selected mode drives the hero, readings and existing map layers. */}
                  <div className="vl-live-air-toggle" data-selected-mode={ detailTab } role="tablist" aria-label="Air or weather details" onKeyDown={ event => {
                    if ( ![ 'ArrowLeft', 'ArrowRight', 'Home', 'End' ].includes( event.key ) ) return;
                    event.preventDefault();
                    const next = event.key === 'Home' ? 'air' : event.key === 'End' ? 'weather' : detailTab === 'air' ? 'weather' : 'air';
                    selectDetailTab( next );
                    event.currentTarget.querySelector<HTMLButtonElement>( '#vl-live-' + next + '-tab' )?.focus();
                  } }>
                    { !LEGACY_MAP_ENABLED && <span className="vl-live-mode-indicator" aria-hidden="true" /> }
                    <button
                      type="button"
                      role="tab"
                      id="vl-live-air-tab"
                      aria-label="Air"
                      title="Air quality"
                      // Only the active tab's panel is rendered, so only it may point at one -
                      // an aria-controls naming an absent id is a dangling reference.
                      aria-controls={ detailTab === 'air' ? ( LEGACY_MAP_ENABLED ? 'vl-live-air-panel' : 'vl-live-current-readings vl-live-air-panel' ) : undefined }
                      aria-selected={ detailTab === 'air' }
                      tabIndex={ detailTab === 'air' ? 0 : -1 }
                      className={ `vl-live-air-toggle-btn is-air ${detailTab === 'air' ? 'is-active' : ''}`.trim() }
                      onClick={ () => { selectDetailTab( 'air' ); } }
                    >
                      <svg className="vl-live-mode-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 8h13a3 3 0 1 0-3-3M2 12h19a2 2 0 1 1-2 2M4 16h9a3 3 0 1 1-3 3"/></svg>
                    { !LEGACY_MAP_ENABLED && <span className="vl-live-mode-label">Air</span> }
                    </button>
                    <button
                      type="button"
                      role="tab"
                      id="vl-live-weather-tab"
                      aria-label="Weather"
                      title="Weather"
                      aria-controls={ detailTab === 'weather' ? ( LEGACY_MAP_ENABLED ? 'vl-live-weather-panel' : 'vl-live-current-readings vl-live-weather-panel' ) : undefined }
                      aria-selected={ detailTab === 'weather' }
                      tabIndex={ detailTab === 'weather' ? 0 : -1 }
                      className={ `vl-live-air-toggle-btn is-weather ${detailTab === 'weather' ? 'is-active' : ''}`.trim() }
                      onClick={ () => { selectDetailTab( 'weather' ); } }
                    >
                      <svg className="vl-live-mode-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3V1M20 5l2-2M21 11h2M9 5 7 3M14 5a5 5 0 0 1 5 6M6 20a4 4 0 1 1 0-8 6 6 0 0 1 11 2 3 3 0 1 1 1 6Z"/></svg>
                    { !LEGACY_MAP_ENABLED && <span className="vl-live-mode-label">Weather</span> }
                    </button>
                  </div>
                </div>

                        { LEGACY_MAP_ENABLED && detailTab === 'weather' && <div className="vl-live-unit-prefs" role="group" aria-label="Weather measurement units">
                          <Button data-wcs="components-vayuloklive" variant="bare" aria-pressed={ climateUnits === 'metric' } onClick={ () => chooseUnits( 'metric' ) } aria-label="°C — Metric units (Celsius)" title="Metric units">°C</Button>
                          <Button data-wcs="components-vayuloklive" variant="bare" aria-pressed={ climateUnits === 'imperial' } onClick={ () => chooseUnits( 'imperial' ) } aria-label="°F — Imperial units (Fahrenheit)" title="Imperial units">°F</Button>
                        </div> }
                        { sharedLocationNotice && <p className="vl-live-shared-location-notice" role="status">{ sharedLocationNotice }</p> }
                        {/* Show actual warnings only; absence of a panel is not an all-clear. */}
                        { detailTab === 'weather' && weatherAlertStatus === 'active' && weatherAlerts.length > 0 && (
                          <section className="vl-live-section vl-live-wx-alerts" aria-label="Weather alerts">
                            <h2 className="vl-live-air-forecast-title">Weather alerts</h2>
                            { weatherAlerts.map( alert => (
                              <div key={ alert.id } className={ `vl-live-wx-alert sev-${( alert.severity || 'minor' ).toLowerCase()}` }>
                              <strong>{ alert.title }</strong>
                              { alert.eventType && <span className="vl-live-wx-alert-event">{ moonPhaseLabel( alert.eventType ) }</span> }
                              { ( alert.severity || alert.certainty || alert.urgency ) && (
                                <span className="vl-live-wx-alert-meta" data-wc-no-translate="true">
                                  { [ alert.severity, alert.certainty, alert.urgency ].filter( Boolean ).join( ' · ' ) }
                                </span>
                              ) }
                              { alert.area && <span className="vl-live-wx-alert-area">{ alert.area }</span> }
                              { ( alert.startTime || alert.expires ) && (
                                <span className="vl-live-wx-alert-time" data-wc-no-translate="true">
                                  { alert.startTime ? `Starts ${timelineTime( new Date( alert.startTime ).getTime() )}` : '' }
                                  { alert.startTime && alert.expires ? ' · ' : '' }
                                  { alert.expires ? `Ends ${timelineTime( new Date( alert.expires ).getTime() )}` : '' }
                                </span>
                              ) }
                              { alert.description && <p>{ alert.description }</p> }
                              { alert.instruction?.map( ( item, idx ) => <p key={ `instruction-${idx}` }><strong>Instruction</strong> { item }</p> ) }
                              { alert.safetyRecommendations?.map( ( item, idx ) => (
                                <p key={ `safety-${idx}` }><strong>Safety</strong> { item.directive }{ item.subtext ? ` ${item.subtext}` : '' }</p>
                              ) ) }
                              { LEGACY_MAP_ENABLED && mapReady && alert.polygon && (
                                <button
                                  type="button"
                                  className="vl-live-wx-alert-map-btn"
                                  aria-pressed={ activeAlertBoundaryId === alert.id }
                                  onClick={ () => activeAlertBoundaryId === alert.id ? clearAlertBoundary() : showAlertBoundary( alert ) }
                                >
                                  { activeAlertBoundaryId === alert.id ? 'Clear affected area' : 'View affected area' }
                                </button>
                              ) }
                              { alert.source && (
                                <small className="vl-live-wx-alert-src">
                                  Source:{' '}
                                  <span data-wc-no-translate="true">{ alert.source }</span>
                                  { alert.sourcePublisher && alert.sourcePublisher !== alert.source ? <span data-wc-no-translate="true"> · { alert.sourcePublisher }</span> : null }
                                </small>
                              ) }
                            </div>
                            ) ) }
                          </section>
                        ) }

      </section>

      </div>
      { !LEGACY_MAP_ENABLED && heroClock && <div className="nc-v13-hero-clock">{ heroClock }</div> }
      </div>
      { !LEGACY_MAP_ENABLED && <section className="vl-live-current-slot vl-v10-current-panel nc-v13-current" id="vl-live-current-readings" aria-labelledby="nc-v13-current-title">
        <div className="nc-v13-card-heading"><h2 id="nc-v13-current-title">{ detailTab === 'air' ? 'Current air quality' : 'Current weather' }</h2><small>{ ( detailTab === 'air' ? airAge : weatherAge )?.stale ? 'Older reading · ' : '' }{ ( detailTab === 'air' ? airAge : weatherAge )?.label || 'Update time unavailable' }</small>{ detailTab === 'weather' && <div className="vl-live-unit-prefs vl-v10-units" role="group" aria-label="Weather measurement units"><Button data-wcs="components-vayuloklive" variant="bare" aria-pressed={ climateUnits === 'metric' } onClick={ () => chooseUnits( 'metric' ) } aria-label="°C — Metric units (Celsius)" title="Metric units">°C</Button><Button data-wcs="components-vayuloklive" variant="bare" aria-pressed={ climateUnits === 'imperial' } onClick={ () => chooseUnits( 'imperial' ) } aria-label="°F — Imperial units (Fahrenheit)" title="Imperial units">°F</Button></div> }</div>
        { detailTab === 'air' ? ( displayAir && <>
          <div className="nc-v13-reading-line"><strong className="vl-v10-gauge-number nc-v13-reading-number" data-wc-no-translate="true">{ displayAir.aqiDisplay || String( displayAir.aqi ) }</strong><b>AQI</b></div>
          <div className="vl-v10-category nc-v13-category"><strong>{ currentAirCategory }</strong></div>
          { displayAir.dominant && <p className="vl-v10-support">Dominant pollutant: { dominantPollutantLabel( displayAir.dominant, displayAir.pollutants ) }</p> }
          { currentPm25 && <div className="vl-v10-panel-rule"><p className="vl-v10-support">PM2.5 concentration</p><div className="vl-v10-measure" data-wc-no-translate="true"><strong>{ formatPollutantValue( currentPm25.value, true ) }</strong>{ currentPm25.unit && <span>{ currentPm25.unit }</span> }</div></div> }
          { airDial && <div className="nc-v13-scale">
            <svg viewBox="0 0 300 16" aria-hidden="true" focusable="false">
              { ( displayAir.indexCode === 'ind_cpcb' ? [0,50.5,100.5,200.5,300.5,400.5,500] : [0,.5,19.5,39.5,59.5,79.5,100] ).slice(0,-1).map( ( stop, i, stops ) => <rect key={ i } x={ stop / airDial.maximum * 300 } y="4" width={ ( ( stops[i+1] ?? airDial.maximum ) - stop ) / airDial.maximum * 300 } height="8" fill={ airDial.segments[i].color } stroke="#fff" strokeWidth=".5" /> ) }
              <path d={ 'M' + displayAir.aqi / airDial.maximum * 300 + ' 1v14' } stroke="#101d20" strokeWidth="2" />
            </svg>
            <div className="vl-v10-gauge-labels"><span>{ displayAir.indexCode === 'ind_cpcb' ? '0 · Good' : '0' }</span><span>{ displayAir.indexCode === 'ind_cpcb' ? '500 · Severe' : airDial.maximum }</span></div><small>{ airDial.direction }</small>
          </div> }
          { airPrevious && !historyLoading && <p className="nc-v14-reading-change"><strong data-wc-no-translate="true">{ airPrevious.change > 0 ? '+' : '' }{ formatPollutantValue( airPrevious.change, true ) } AQI</strong><span>Since { timelineCompact( airPrevious.time ) }</span></p> }
          { displayAir.updatedAt && Number.isFinite( apiTimestamp( displayAir.updatedAt ) ) && <small className="nc-v13-card-date">{ timelineTime( apiTimestamp( displayAir.updatedAt ) ) }</small> }
        </> ) : ( weather && <>
          <div className="vl-v10-temperature">{ weather.icon && <Image unoptimized src={ `${weather.icon}.png` } alt="" aria-hidden="true" width={ 48 } height={ 48 } /> }<strong className="vl-v10-big-number nc-v13-reading-number" data-wc-no-translate="true">{ Number.isFinite( weather.temp ) ? measure( weather.temp, '°C' ) : '—' }</strong></div>
          <p className="vl-v10-support">{ weather.condition }{ typeof weather.isDaytime === 'boolean' && ( weather.condition ? ' · ' : '' ) + ( weather.isDaytime ? 'Daytime' : 'Nighttime' ) }</p>
          { Number.isFinite( weather.feelsLike ) && <p className="vl-v10-support">Feels like { measure( weather.feelsLike, '°C' ) }</p> }
          { Number.isFinite( weather.temperatureChange ) && <p className="nc-v14-reading-change"><strong data-wc-no-translate="true">{ ( weather.temperatureChange as number ) > 0 ? '+' : '' }{ measure( weather.temperatureChange, '°C', true ) }</strong><span>Past 24 hours</span></p> }
          { weatherRange && <div className="vl-v10-range"><p className="vl-v10-support">{ todayRange ? 'Daily forecast range' : 'Past 24 hours' }</p><div className="vl-v10-range-labels"><strong>{ measure( weatherRange.low, '°C' ) }</strong><strong>{ measure( weatherRange.high, '°C' ) }</strong></div><div className="vl-v10-range-track"><PublicProgressIndicator value={ weatherRange.fraction !== null ? weatherRange.fraction * 100 : null } /></div></div> }
          <div className="vl-v10-panel-rule nc-v13-context-rows">{ primaryWeatherRows.filter( item => currentWeatherHighlights.has( item.k ) ).map( item => <div key={ item.k }><span>{ item.k === 'Humidity' ? 'Relative humidity' : 'Wind speed' }</span><b>{ item.v }</b></div> ) }</div>
          { weather.currentTime && Number.isFinite( apiTimestamp( weather.currentTime ) ) && <small className="nc-v13-card-date">{ timelineTime( apiTimestamp( weather.currentTime ) ) }</small> }
        </> ) }
        { !( detailTab === 'air' ? air : weather ) && <><p role="status">{ dataLoading ? 'Loading current readings…' : !hasSelection ? 'Choose a place.' : ( detailTab === 'air' ? airRateLimited : weatherRateLimited ) ? 'Readings temporarily unavailable.' : 'Data unavailable.' }</p>{ !dataLoading && hasSelection && MAPS_KEY && <VayuLokCompactPill onClick={ retryCurrentReadings }>Try again</VayuLokCompactPill> }</> }
        { ( detailTab === 'air' ? displayAir : weather ) && <VayuLokAttribution type={ detailTab } regionCode={ place.regionCode } /> }
      </section> }
      { !LEGACY_MAP_ENABLED && <aside className="vl-live-side-map" ref={ sideMapRegionRef } aria-label="Location map" data-map-phase={ mapPhase }>
        <div className="vl-live-side-map-stage">
          { mapCanvasRequested && hasMapBrowserKey && <div key={ mapInitNonce } className={ 'vl-live-side-map-canvas' + ( mapVisible && !mapFailed ? ' is-visible' : '' ) } ref={ mapHost }
            role="region" aria-label={ 'Map around ' + place.name } /> }
          { !hasMapBrowserKey || mapFailed || !mapVisible ? <div className="vl-live-side-map-placeholder" role="status">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6 9 3l6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15m6-12v15"/></svg>
            <strong>{ place.name }</strong>
            { place.addr && place.addr !== place.name && <span>{ place.addr }</span> }
            { !hasMapBrowserKey ? <p>Map unavailable.</p> : mapFailed ? <><p>Could not load map.</p><Button variant="secondary" icon="refresh" onClick={ retryMap }>Try again</Button></> : <p>{ mapCanvasRequested ? 'Loading map…' : 'Map loads as you scroll.' }</p> }
          </div> : null }
        </div>
        { mapPhase === 'painting' && <p className="vl-live-map-loading-note" role="status">Loading map tiles…</p> }
        {/* Standard map; optional provider layer only on explicit interaction. */}
        { !streetViewVisible && mapReady && !mapFailed && hasSelection && ( detailTab === 'air' || precipitationAvailable ) && <div className="vl-live-map-toolbar">
          <VayuLokMapLayerControl mode={ detailTab } airLayers={ availableAirLayers } airType={ chosenAirLayer } active={ detailTab === 'air' ? Boolean( activeAirLayer ) : weatherMapLayer === 'precipitation' } onChooseAir={ chooseAirLayer } onToggle={ () => detailTab === 'air' ? setLayer( activeAirLayer ? null : chosenAirLayer ) : setPrecipitationLocation( weatherMapLayer === 'precipitation' ? '' : weatherLayerLocation ) } opacity={ heatmapOpacity } onOpacityChange={ changeHeatmapOpacity } />
        </div> }
        { streetViewNotice && <p className="vl-live-street-notice" role="status">{ streetViewNotice }</p> }
        { !streetViewVisible && mapCandidate && <div className="vl-live-side-map-context">
          { mapReady && !mapFailed && mapCandidate && <div className="vl-live-map-pick">
            { mapCandidate ? <><p role="status">Selected point: <strong data-wc-no-translate="true">{ mapCandidate.name }</strong></p><div><Button variant="primary" onClick={ () => { void choose( { name: mapCandidate.name, addr: mapCandidate.addr, place: mapCandidate } ); } }>View readings here</Button><Button variant="ghost" icon="close" onClick={ () => setMapCandidate( null ) }>Cancel</Button></div></> : null }
          </div> }
        </div> }
      </aside> }
      { !LEGACY_MAP_ENABLED && detailTab === 'air' && <div className="vl-live-current-guidance nc-v13-health">
          { air?.healthRecommendations && Object.values( air.healthRecommendations ).some( text => typeof text === 'string' && text.trim() ) ? <VayuLokHealthGuidance recommendations={ air.healthRecommendations } selectedId={ healthPersonaId } onSelect={ setHealthPersonaId } /> : <><h2>Health guidance</h2><p role="status">{ dataLoading ? 'Loading guidance…' : 'Guidance unavailable.' }</p></> }
        { air?.healthRecommendations && Object.values( air.healthRecommendations ).some( text => typeof text === 'string' && text.trim() ) && <VayuLokAttribution type="air" /> }
      </div> }
      { !LEGACY_MAP_ENABLED && <article className="nc-v13-context" aria-label={ detailTab === 'air' ? 'Current weather' : 'Weather context' }>
        <div className="nc-v13-card-heading"><h2>{ detailTab === 'air' ? 'Current weather' : 'Weather context' }</h2><small>{ weatherAge?.stale ? 'Older reading · ' : '' }{ weatherAge?.label || '' }</small></div>
        { weather ? <>
          { detailTab === 'air' && <><div className="nc-v13-weather-temp">{ Number.isFinite( weather.temp ) ? measure( weather.temp, '°C' ) : '—' }</div><div className="nc-v13-weather-condition">{ Number.isFinite( weather.feelsLike ) && <div>Feels like { measure( weather.feelsLike, '°C' ) }</div> }{ weather.condition }</div></> }
          <div className="nc-v13-context-rows">{ primaryWeatherRows.filter( item => ( detailTab === 'air' ? [ 'Humidity', 'Visibility', 'Wind' ] : [ 'Visibility', 'Precipitation chance', 'UV index', 'Sea-level pressure' ] ).includes( item.k ) ).map( item => <div key={ item.k }><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ WEATHER_METRIC_ICON_PATHS[item.k] || WEATHER_METRIC_ICON_PATHS['Cloud cover'] } /></svg><span>{ item.k === 'Humidity' ? 'Relative humidity' : item.k === 'Wind' ? 'Wind speed' : item.k }</span><b data-wc-no-translate="true">{ item.v }</b></div> ) }</div>
          { weather.currentTime && Number.isFinite( apiTimestamp( weather.currentTime ) ) && <small className="nc-v13-card-date">{ timelineTime( apiTimestamp( weather.currentTime ) ) }</small> }
        </> : <p role="status">{ dataLoading ? 'Loading weather…' : publicActionText( 'blocked' ) }</p> }
        { weather && <VayuLokAttribution type="weather" regionCode={ place.regionCode } /> }
      </article> }
      { !LEGACY_MAP_ENABLED && ( detailTab === 'air' ? air && displayAir && air.pollutants.length > 0 : weather ) && (
        <section className="vl-live-environment-details nc-v10-measurements" aria-label={ detailTab === 'air' ? 'Pollutant concentrations' : 'Detailed weather conditions' }>
          <div className="nc-v13-section-head"><h2 className="nc-v10-measure-title">{ detailTab === 'air' ? 'Air pollutants' : 'Atmospheric conditions' }</h2><p>{ detailTab === 'air' ? 'Concentrations in the air at ' : 'Weather measurements at ' }{ place.name }</p></div>
          { detailTab === 'air' && displayAir ? <div className="nc-v13-pollutant-layout">
            <article className="nc-v13-dominant"><span>Dominant pollutant</span>{ dominantReading ? <><h3>{ dominantReading.label }</h3><div className="nc-v13-dominant-value">{ formatPollutantValue( dominantReading.value, true ) } <small>{ dominantReading.unit }</small></div>{ dominantReading.fullName && <p>{ dominantReading.fullName }</p> }</> : <p>{ displayAir.dominant ? dominantPollutantLabel( displayAir.dominant, displayAir.pollutants ) : 'Not reported' }</p> }</article>
            <div className="nc-v13-measure-table">
              <div className="nc-v13-table-head"><span>Pollutant</span><span>Concentration</span><span>Relative to its recorded peak</span><span /></div>
              <ul className="nc-v10-measure-grid">
                { [ ...displayAir.pollutants ].sort( ( a, b ) => Number( b.code === displayAir.dominant ) - Number( a.code === displayAir.dominant ) ).map( p => {
                  const fraction = peakFraction( p );
                  return <li key={ p.code } className={ 'nc-v10-measure' + ( p.code === displayAir.dominant ? ' nc-v13-is-dominant' : '' ) }>
                    <div className="nc-v10-measure-head"><span><i aria-hidden="true" />{ p.label }</span><VayuLokPollutantInfo pollutant={ p } /></div>
                    <div className="nc-v10-measure-value" data-wc-no-translate="true">{ formatPollutantValue( p.value, true ) }{ p.unit && <small title={ unitTermLabel( p.unit ) }>{ p.unit }</small> }</div>
                    { fraction !== null ? <div className="nc-v13-pollutant-bar"><PublicProgressIndicator value={ fraction } label="Relative pollutant concentration" valueText={ Math.round( fraction ) + '% of recorded peak' } /></div> : <small className="nc-v13-peak-missing">—</small> }
                    <div className="nc-v10-measure-desc">{ p.fullName && p.fullName.toLowerCase() !== p.label.toLowerCase() ? p.fullName : '' }</div>
                  </li>;
                } ) }
              </ul><p className="nc-v13-table-note">Each bar compares the current reading with its own recorded maximum over the previous 24 hours, where compatible history is available. Not a severity scale.</p>
            </div>
          </div> : <div className="nc-v13-weather-groups">
            { groupedWeatherMeasurements.map( section => <section key={ section.title } className="nc-v13-measure-table nc-v13-weather-table">
              <h3 className="nc-v13-weather-group-title">{ section.title }</h3><ul className="nc-v10-measure-grid">
              { section.rows.map( item => <li key={ item.k } className="nc-v10-measure">
                <div className="nc-v10-measure-head"><span>{ item.k }</span></div><div className="nc-v10-measure-value" data-wc-no-translate="true">{ item.v }</div>
                { 'detail' in item && typeof item.detail === 'string' && item.detail && <div className="nc-v10-measure-desc">{ item.detail }</div> }
                { item.k === 'Humidity' && humidityLevel !== null && <span className="nc-v14-humidity-track"><PublicProgressIndicator value={ humidityLevel } /></span> }
                { item.k === 'UV index' && ultraviolet && <div className="nc-v14-uv"><span>{ ultraviolet.label }</span><span className="nc-v14-uv-track" aria-hidden="true"><i style={ { insetInlineStart: ultraviolet.position + '%' } } /></span><span className="nc-v14-uv-labels"><small>Low</small><small>Extreme</small></span></div> }
                { item.k === 'Wind' && windBearing !== null && <div className="nc-v14-wind-compass" role="img" aria-label={ 'Wind from ' + windBearing + ' degrees' }><svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle cx="50" cy="50" r="30" fill="none" stroke="#c9d9e6" strokeWidth="1.5"/><g fill="currentColor" fontSize="10" textAnchor="middle"><text x="50" y="11">N</text><text x="50" y="96">S</text><text x="9" y="53">W</text><text x="91" y="53">E</text></g><g transform={ 'rotate(' + windBearing + ' 50 50)' }><path d="M50 23L41 53L50 48L59 53Z" fill="#1a1a1a"/><path d="M50 77L41 53L50 48L59 53Z" fill="#a7c8da"/></g><circle cx="50" cy="50" r="2" fill="#1a1a1a"/></svg><small>From { windBearing }°</small></div> }
              </li> ) }</ul>
            </section> ) }
          </div> }
          <VayuLokAttribution type={ detailTab } regionCode={ place.regionCode } />
        </section>
      ) }

      <div className="vl-live-shell">

        <div className="vl-live-workspace">
          <section className="vl-live-map-region" aria-label="Local air and weather readings">
            <div className="vl-live-map-shell">

              {/* Full-height details card. On desktop it occupies the leading grid column
                  and follows normal page scrolling; on phones/tablets it appears below the
                  whole India map. It must never cover map controls or provider attribution.
                  The static empty state does not trigger extra provider requests. */}
              { LEGACY_MAP_ENABLED && <div className="vl-live-mobile-snapshot" aria-label="Current Nano Climate summary">
                <div className="vl-live-mobile-snapshot-head" data-wc-no-translate="true">
                  <span>
                    <strong>{ place.name }</strong>
                    <small suppressHydrationWarning>{ clockNow == null
                      ? 'Local time'
                      : locationTime.source === 'pending'
                        ? 'Finding local time…'
                        : locationTime.source === 'unavailable'
                          ? 'Local time unavailable'
                          : `${locationDate} · ${locationClock} ${locationZoneLabel}` }</small>
                  </span>
                  <div
                    className={ `vl-live-mobile-mode ${ detailTab === 'weather' ? 'is-weather' : 'is-air' }` }
                    role="group"
                    aria-label="Nano Climate view"
                  >
                    <span className="vl-live-mobile-mode-indicator" aria-hidden="true" />
                    <Button data-wcs="components-vayuloklive" variant="bare"
                      className="is-air"
                      aria-label="Air quality"
                      aria-pressed={ detailTab === 'air' }
                      title="Air quality"
                      onClick={ () => { selectDetailTab( 'air' ); } }
                    >
                      <svg className="vl-live-mode-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path d="M4 8h10.5a2.5 2.5 0 1 0-2.1-3.85" />
                        <path d="M4 12h14a2 2 0 1 1-1.7 3.05" />
                        <path d="M4 16h7.5a2 2 0 1 1-1.7 3.05" />
                      </svg>
                    </Button>
                    <Button data-wcs="components-vayuloklive" variant="bare"
                      className="is-weather"
                      aria-label="Weather"
                      aria-pressed={ detailTab === 'weather' }
                      title="Weather"
                      onClick={ () => { selectDetailTab( 'weather' ); } }
                    >
                      <svg className="vl-live-mode-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <circle cx="8" cy="8" r="3" />
                        <path d="M8 2V1M8 15v-1M2 8H1M15 8h-1M3.8 3.8 3 3M13 13l-.8-.8M12.2 3.8 13 3" />
                        <path d="M9.5 19h8a3.5 3.5 0 0 0 .3-6.99A5 5 0 0 0 8.6 13.5 2.75 2.75 0 0 0 9.5 19Z" />
                      </svg>
                    </Button>
                  </div>
                </div>

                { detailTab === 'air' ? (
                  air ? (
                    <div className="vl-live-mobile-snapshot-body is-air">
                      <div className="vl-live-mobile-primary">
                        <strong data-wc-no-translate="true">{ air.aqiDisplay || Math.round( air.aqi ) }</strong>
                        <span>Air quality</span>
                      </div>
                      <div className="vl-live-mobile-copy">
                        <strong>{ airCategoryText }</strong>
                        { air.dominant && <span><b>Dominant</b> { dominantPollutantLabel( air.dominant, air.pollutants ) }</span> }
                        { air.pollutants.slice( 0, 2 ).map( pollutant => (
                          <span key={ `mobile-${pollutant.code}` }>
                            <b>{ pollutant.label }</b>{' '}
                            <span data-wc-no-translate="true">{ formatPollutantValue( pollutant.value ) } { pollutant.unit }</span>
                          </span>
                        ) ) }
                        { airAge && (
                          <VayuLokFreshnessStamp className={ airAge.stale ? 'vl-live-freshness is-stale' : 'vl-live-freshness' } aria-label={ airAge.stale ? 'Older reading · ' + airAge.label : airAge.label } iconPath={ MATERIAL_SYMBOL_PATHS.schedule } iconClassName="vl-live-freshness-icon" text={ airAge.stale ? 'Older reading · ' + airAge.label : airAge.label } />
                        ) }
                      </div>
                    </div>
                  ) : dataLoading ? (
                    <p className="vl-live-mobile-empty" role="status" aria-live="polite">Loading air quality…</p>
                  ) : null
                ) : weather ? (
                  <div className="vl-live-mobile-snapshot-body is-weather">
                    <div className="vl-live-mobile-primary">
                      <strong data-wc-no-translate="true">{ Number.isFinite( weather.temp ) ? measure( weather.temp, '°C', false, false ) + '°' : '—' }</strong>
                      <span>{ weather.condition || 'Weather' }</span>
                    </div>
                    <div className="vl-live-mobile-copy">
                      { Number.isFinite( weather.feelsLike ) && <span><b>Feels</b> <span data-wc-no-translate="true">{ measure( weather.feelsLike, '°C' ) }</span></span> }
                      { Number.isFinite( weather.humidity ) && <span><b>Humidity</b> <span data-wc-no-translate="true">{ weather.humidity }%</span></span> }
                      { Number.isFinite( weather.windSpeed ) && <span><b>Wind</b> <span data-wc-no-translate="true">{ weather.windSpeed } { weather.windUnit || 'km/h' }</span></span> }
                      { weatherAge && (
                        <VayuLokFreshnessStamp className={ weatherAge.stale ? 'vl-live-freshness is-stale' : 'vl-live-freshness' } aria-label={ weatherAge.stale ? 'Older reading · ' + weatherAge.label : weatherAge.label } iconPath={ MATERIAL_SYMBOL_PATHS.schedule } iconClassName="vl-live-freshness-icon" text={ weatherAge.stale ? 'Older reading · ' + weatherAge.label : weatherAge.label } />
                      ) }
                    </div>
                  </div>
                ) : dataLoading ? (
                  <p className="vl-live-mobile-empty" role="status" aria-live="polite">Loading weather…</p>
                ) : null }
              </div> }

              <div className="vl-live-air-card-wrap">
              <aside className="vl-live-air-card" aria-label={ detailTab === 'air' ? 'Air quality details' : 'Weather details' }>

                { detailTab === 'air' && (
                  air && displayAir ? (
                    <div className="vl-live-air-panel" role="tabpanel" id="vl-live-air-panel" aria-labelledby="vl-live-air-tab" aria-label="Air details">
                      { LEGACY_MAP_ENABLED && (
    <div className="vl-live-current-grid">
                      <section className="vl-live-section" aria-labelledby="vl-live-air-today-title">
                        <h2 id="vl-live-air-today-title" className="vl-live-section-title">Air quality</h2>
                        
                      <div className={ `vl-live-air-gauge-row is-air vl-live-air-sev-${displayAir.sev}` } data-reading-tone={ readingTone( displayAir ) } style={ currentAirColor ? { '--reported-air-color': currentAirColor } as React.CSSProperties : undefined }>
                        <span className="vl-live-air-aqi-spine" aria-hidden="true" />
                        <div
                          className="vl-live-air-aqi-score"
                          role="img"
                          aria-label={ `Air quality ${displayAir.aqiDisplay || String( displayAir.aqi )}, ${currentAirCategory}` }
                        >
                          <strong className="vl-live-air-aqi-number" aria-hidden="true">{ displayAir.aqiDisplay || String( displayAir.aqi ) }</strong>
                        </div>
                        <div className="vl-live-air-gauge-meta">
                          <strong className="vl-live-air-gauge-word">{ currentAirColor && <span className="vl-live-reported-air-color" aria-hidden="true" /> }{ airQualityCategoryLabel( currentAirCategory ) }</strong>
                          <div className="vl-live-air-summary-meta">

                            { !airAge && <small className="vl-live-time-unavailable">Update time unavailable</small> }
                            { airAge && (
                              <VayuLokFreshnessStamp className={ airAge.stale ? 'vl-live-data-age vl-live-freshness is-stale' : 'vl-live-data-age vl-live-freshness' } aria-label={ airAge.stale ? 'Older reading · ' + airAge.label : airAge.label } iconPath={ MATERIAL_SYMBOL_PATHS.schedule } iconClassName="vl-live-freshness-icon" text={ airAge.stale ? 'Older reading · ' + airAge.label : airAge.label } />
                            ) }
                          </div>
                        </div>
                      </div>

                      { displayAir.indexCode === 'ind_cpcb' && (
                        <div className="vl-live-aqi-guide">
                          <div className="vl-live-aqi-scale" aria-label={ `Air quality: ${displayAir.aqi} of 500. Lower is better.` }>
                            <div className="vl-live-aqi-ramp vl-live-local-aqi-ramp" aria-hidden="true"><span className="vl-live-aqi-marker" style={ { left: `${clamp( displayAir.aqi, 0, 500 ) / 5}%` } } /></div>
                            <div className="vl-live-aqi-scale-labels" aria-hidden="true">{ [ 0, 100, 200, 300, 400, 500 ].map( value => <span key={ value }>{ value }</span> ) }</div>
                            <div className="vl-live-scale-direction"><span>Lower is better</span><span>Higher is worse</span></div>
                          </div>
                        </div>
                      ) }
                      { displayAir.indexCode === 'uaqi' && (
                        <div className="vl-live-aqi-guide">
                          <div className="vl-live-aqi-scale" aria-label={ `Air quality: ${displayAir.aqi} of 100. Higher is better.` }>
                            <div className="vl-live-aqi-ramp vl-live-uaqi-reading-ramp" aria-hidden="true"><span className="vl-live-aqi-marker" style={ { left: `${clamp( displayAir.aqi, 0, 100 )}%` } } /></div>
                            <div className="vl-live-aqi-scale-labels" aria-hidden="true">{ [ 0, 20, 40, 60, 80, 100 ].map( value => <span key={ value }>{ value }</span> ) }</div>
                            <div className="vl-live-scale-direction"><span>Poor</span><span>Excellent · Higher is better</span></div>
                          </div>
                        </div>
                      ) }
                      { displayAir.dominant && <p className="vl-live-dominant-summary">Dominant pollutant · <strong>{ dominantPollutantLabel( displayAir.dominant, displayAir.pollutants ) }</strong></p> }
                      { displayAir.indexCode === 'ind_cpcb' && (
                        <details className="vl-live-inline-guide"><summary className="vl-live-expand-label">AQI guide <PublicLimeArrow /></summary>
                          <div className="vl-live-aqi-bands">
                            <div className="vl-live-aqi-band-list">
                              { [ [ 'Good', '0–50' ], [ 'Satisfactory', '51–100' ], [ 'Moderate', '101–200' ], [ 'Poor', '201–300' ], [ 'Very poor', '301–400' ], [ 'Severe', '401–500' ] ].map( ( [ label, range ], idx ) => (
                                <div key={ label } className={ `vl-live-aqi-band band-${idx}` }><strong>{ label }</strong><small>{ range }</small></div>
                              ) ) }
                            </div>
                          </div>
                        </details>
                      ) }
                      </section>
                      <section className="vl-live-section" aria-label="Pollutants">
                      { air.pollutants.length > 0 && (
                        <div className="vl-live-air-pollutants">
                          <h2 className="vl-live-air-pollutants-title">Pollutants</h2>
                          <ul className="vl-live-air-pollutant-list">
                            { air.pollutants.map( p => (
                              <li className={ `vl-live-air-pollutant-row ${displayAir.dominant === p.code ? 'is-dominant' : ''}`.trim() } key={ p.code }>
                                <span className="vl-live-air-pollutant-label">{ p.label }{ LEGACY_MAP_ENABLED && displayAir.dominant === p.code && <small className="vl-live-dominant-tag">Dominant</small> }</span>
                                <span className="vl-live-air-pollutant-value" data-wc-no-translate="true"><span>{ formatPollutantValue( p.value ) }</span><small title={ unitTermLabel( p.unit ) }>{ p.unit }</small></span>
                                <VayuLokPollutantInfo pollutant={ p } />
                              </li>
                            ) ) }
                          </ul>
                        </div>
                      ) }
                      </section>
                      </div>
                      ) }
                      {/* SECTION 2 - HEALTH RECOMMENDATIONS. Only Google's returned
                          population-specific text is rendered. Missing groups disappear rather than
                          receiving static/fabricated advice. */}
                      { LEGACY_MAP_ENABLED && <VayuLokHealthGuidance recommendations={ air.healthRecommendations } selectedId={ healthPersonaId } onSelect={ setHealthPersonaId } /> }

                      <div className={ LEGACY_MAP_ENABLED ? "vl-live-trend-grid" : "nc-v10-trend-grid" }>
                        <section className="vl-live-section" aria-labelledby="vl-live-air-forecast-title">
                          <h2 id="vl-live-air-forecast-title" className="vl-live-section-title">Forecast</h2>
                          { LEGACY_MAP_ENABLED && <div className="vl-live-air-range" role="group" aria-label="Air forecast range">
                            { ( [ 24, 48, 96 ] as const ).map( hours => <VayuLokCompactPill key={ hours } className={ airForecastHours === hours ? 'is-active' : '' } aria-pressed={ airForecastHours === hours } onClick={ () => setAirForecastHours( hours ) }>{ hours === 96 ? '4 days' : hours + ' hours' }</VayuLokCompactPill> ) }
                          </div> }
                           { !LEGACY_MAP_ENABLED && ( airForecastStatus === 'loading' || !forecastPoints.length ) && <ReferenceControlRow period={ airForecastPeriodControl } metrics={ [] } onMetricChange={ () => {} } /> }
                          
                          { airForecastStatus === 'loading' ? <p className="vl-live-loading-space" data-public-state="loading" data-public-state-density="compact" role="status">Loading air forecast…</p> : forecastPoints.length ? (
                            <VayuLokAirTimeline periodControl={ LEGACY_MAP_ENABLED ? undefined : airForecastPeriodControl } now={ clockNow } preferredIndex={ displayAir?.indexCode } metricKey={ airForecastMetric } onMetricChange={ setAirForecastMetric } rows={ forecastPoints } selectedIndex={ airForecastInspectIdx } onSelect={ setAirForecastInspectIdx } formatTime={ timelineTime } formatDisplayTime={ timelineCompact } formatAxisTime={ timelineCompact } formatZone={ timelineZone } forecastStrip={ !LEGACY_MAP_ENABLED } formatHour={ timelineHour } formatDay={ timelineDay } />
                          ) : <><p role="status">Air forecast unavailable.</p><VayuLokCompactPill onClick={ retryForecast }>Try again</VayuLokCompactPill></> }
                        </section>
                        <section className="vl-live-section vl-live-history-card" ref={ historyPanelRef } aria-labelledby="vl-live-air-history-title" aria-busy={ !airHistoryRequested || historyLoading }>
                          <h2 id="vl-live-air-history-title" className="vl-live-section-title">History</h2>
                          { LEGACY_MAP_ENABLED && <div className="vl-live-air-range" role="group" aria-label="Air history range">
                            { ( [ 24, 168, 720 ] as const ).map( hours => <VayuLokCompactPill key={ hours } className={ historyRange === hours ? 'is-active' : '' } aria-pressed={ historyRange === hours } onClick={ () => { setHistoryRange( hours ); setAirHistoryRequested( true ); } }>{ hours === 24 ? '24 hours' : hours === 168 ? '7 days' : '30 days' }</VayuLokCompactPill> ) }
                          </div> }
                           { !LEGACY_MAP_ENABLED && ( !airHistoryRequested || historyLoading || !airHistory.length ) && <ReferenceControlRow period={ airHistoryPeriodControl } metrics={ [] } onMetricChange={ () => {} } /> }
                          { LEGACY_MAP_ENABLED && airPrevious && !historyLoading && <p className="vl-live-history-change">Current vs earliest comparable reading ({ timelineCompact( airPrevious.time ) }): <strong>{ airPrevious.change > 0 ? '+' : '' }{ formatPollutantValue( airPrevious.change ) } AQI</strong>. { displayAir?.indexCode === 'uaqi' ? 'Higher is better.' : 'Lower is better.' } </p> }
                          { !historyLoading && historyIncomplete && airHistory.length > 0 && <p className="vl-live-reading-note">{ airHistory.length } of { historyRange } hourly readings available</p> }
                          { ( !airHistoryRequested || historyLoading ) ? <p className="vl-live-loading-space" data-public-state="loading" data-public-state-density="compact" role="status">Loading air history…</p> : airHistory.length ? (
                            <VayuLokAirTimeline history periodControl={ LEGACY_MAP_ENABLED ? undefined : airHistoryPeriodControl } metricKey={ airHistoryMetric } onMetricChange={ setAirHistoryMetric } rows={ airHistory } selectedIndex={ historyInspectIdx } onSelect={ setHistoryInspectIdx } formatTime={ timelineTime } formatDisplayTime={ timelineCompact } formatAxisTime={ timelineCompact } formatZone={ timelineZone } />
                          ) : <p role="status">No historical data available.</p> }
                          { airHistoryRequested && !historyLoading && ( historyIncomplete || !airHistory.length ) && <VayuLokCompactPill onClick={ retryHistory }>Try again</VayuLokCompactPill> }
                        </section>
                      </div>
                      { ( air || forecastPoints.length > 0 || airHistory.length > 0 ) && <VayuLokAttribution type="air" /> }

                    </div>
                  ) : (
                    <div className="vl-live-air-panel" role="tabpanel" id="vl-live-air-panel" aria-labelledby="vl-live-air-tab" aria-label="Air details">
                      { LEGACY_MAP_ENABLED && <><p className="vl-live-air-empty" role="status">{ dataLoading ? 'Loading air quality…' : !hasSelection ? 'Choose a place for air quality.' : airRateLimited ? 'Air quality is temporarily unavailable. Please try again later.' : 'Data unavailable.' }</p>
                      { !dataLoading && hasSelection && MAPS_KEY && <VayuLokCompactPill onClick={ retryCurrentReadings }>Try again</VayuLokCompactPill> }</> }
                    </div>
                  )
                ) }

                { detailTab === 'weather' && (
                  <div className="vl-live-air-panel" role="tabpanel" id="vl-live-weather-panel" aria-labelledby="vl-live-weather-tab" aria-label="Weather details">
                    { weather ? (
                      <>
                        { LEGACY_MAP_ENABLED && (
    <div className="vl-live-current-grid vl-live-weather-reading">
                        <section className="vl-live-section" aria-labelledby="vl-live-weather-today-title">
                          <h2 id="vl-live-weather-today-title" className="vl-live-section-title">Current weather</h2>
                        {/* CURRENT CONDITIONS - the same gauge row as the Air card (spine, score, word,
                            summary chips, age stamp), so both cards render identically. */}
                        <div className="vl-live-air-gauge-row is-weather">
                          <span className="vl-live-air-aqi-spine" aria-hidden="true" />
                          <div className="vl-live-air-aqi-score">
                            <div className="vl-live-weather-temperature">
                              <strong className="vl-live-air-aqi-number" data-wc-no-translate="true">{ Number.isFinite( weather.temp ) ? measure( weather.temp, '°C', false, false ) + '°' : '—' }</strong>
                              { !LEGACY_MAP_ENABLED && weather.icon && <Image unoptimized className="vl-live-current-weather-icon" src={ `${weather.icon}.png` } alt="" aria-hidden="true" width={ 48 } height={ 48 } /> }
                            </div>
                            <span className="vl-live-air-aqi-unit">Temperature · { temperatureUnit }</span>
                          </div>
                          <div className="vl-live-air-gauge-meta">
                            { LEGACY_MAP_ENABLED && weather.icon && <Image unoptimized className="vl-live-current-weather-icon" src={ `${weather.icon}.png` } alt="" aria-hidden="true" width={ 42 } height={ 42 } /> }
                            <strong className="vl-live-air-gauge-word">{ weather.condition || 'Weather' }</strong>
                            <div className="vl-live-air-summary-meta">
                              { Number.isFinite( weather.feelsLike ) && (
                                <span className="vl-live-air-summary-chip"><strong>Feels like</strong> <span data-wc-no-translate="true">{ measure( weather.feelsLike, '°C' ) }</span></span>
                              ) }
                              { Number.isFinite( weather.temperatureChange ) && weather.temperatureChange !== 0 && (
                                <span className="vl-live-air-summary-chip" data-wc-no-translate="true">{ ( weather.temperatureChange as number ) > 0 ? '↑' : '↓' } { measure( Math.abs( weather.temperatureChange as number ), '°C', true ) } / 24h</span>
                              ) }
                              { !weatherAge && <small className="vl-live-time-unavailable">Update time unavailable</small> }
                              { weatherAge && (
                                <VayuLokFreshnessStamp className={ weatherAge.stale ? 'vl-live-data-age vl-live-freshness is-stale' : 'vl-live-data-age vl-live-freshness' } aria-label={ weatherAge.stale ? 'Older reading · ' + weatherAge.label : weatherAge.label } iconPath={ MATERIAL_SYMBOL_PATHS.schedule } iconClassName="vl-live-freshness-icon" text={ weatherAge.stale ? 'Older reading · ' + weatherAge.label : weatherAge.label } />
                              ) }
                            </div>
                          </div>
                        </div>

                        </section>
                        {/* CURRENT METRICS - compact grid, only fields Google returned. */}
                        <section className="vl-live-section vl-live-air-pollutants" aria-label="Conditions">
                          <h2 className="vl-live-air-pollutants-title">Atmosphere</h2>
                          <ul className="vl-live-wx-grid">
                            { primaryWeatherRows.filter( item => LEGACY_MAP_ENABLED || item.k !== 'Feels like' ).map( item => (
                              <li key={ item.k } className="vl-live-wx-grid-item">
                                { !LEGACY_MAP_ENABLED && WEATHER_METRIC_ICON_PATHS[item.k] && <svg className="vl-live-weather-metric-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={ WEATHER_METRIC_ICON_PATHS[item.k] } /></svg> }
                                <span className="vl-live-wx-grid-k">{ item.k }</span>
                                <span className="vl-live-wx-grid-v" data-wc-no-translate="true">{ item.v }{ item.detail && <small className="vl-live-wx-grid-detail">{ item.detail }</small> }</span>
                              </li>
                            ) ) }
                          </ul>
                        </section>
                        </div>
                        ) }
                        { LEGACY_MAP_ENABLED && extraWeatherRows.length > 0 && (
                          <details className="vl-live-section vl-live-more-weather">
                            <summary className="vl-live-expand-label">More conditions <PublicLimeArrow /></summary>
                            <ul className="vl-live-wx-grid">
                              { extraWeatherRows.map( item => <li key={ item.k } className="vl-live-wx-grid-item"><span className="vl-live-wx-grid-k">{ item.k }</span><span className="vl-live-wx-grid-v" data-wc-no-translate="true">{ item.v }</span></li> ) }
                            </ul>
                          </details>
                        ) }
                        <div className={ LEGACY_MAP_ENABLED ? "vl-live-trend-grid" : "nc-v10-trend-grid" }>
                        <section className="vl-live-section vl-live-unified-forecast" aria-labelledby="vl-live-weather-forecast-title">
                          <h2 id="vl-live-weather-forecast-title" className="vl-live-section-title">Forecast</h2>
                        { !LEGACY_MAP_ENABLED ? <>
                           { effectiveWeatherPeriod === 0 ? <VayuLokReferenceDaily days={ forecastDays } selectedTime={ selectedDayTime } onSelect={ chooseForecastDay } period={ weatherPeriodControl } units={ climateUnits } formatEvent={ timelineTime } />
                             : weatherForecastLoading || !referenceWeatherHours.length ? <><ReferenceControlRow period={ weatherPeriodControl } metrics={ [] } onMetricChange={ () => {} } /><p className="vl-live-reading-note" role="status">{ weatherForecastLoading ? 'Loading hourly forecast…' : 'Hourly forecast unavailable.' }</p></>
                             : <VayuLokWeatherTimeline periodControl={ weatherPeriodControl } units={ climateUnits } now={ clockNow } metricKey={ weatherForecastMetric } onMetricChange={ setWeatherForecastMetric } rows={ referenceWeatherHours } selectedIndex={ weatherHourInspectIdx } onSelect={ setWeatherHourInspectIdx } formatTime={ timelineTime } formatDisplayTime={ timelineCompact } formatAxisTime={ timelineCompact } formatZone={ timelineZone } forecastStrip formatHour={ timelineHour } formatDay={ timelineDay } /> }
                           { effectiveWeatherPeriod !== 0 && !weatherForecastLoading && ( weatherForecastIncomplete || referenceWeatherHours.length < effectiveWeatherPeriod ) && <><p className="vl-live-reading-note">{ referenceWeatherHours.length } of { effectiveWeatherPeriod } forecast hours available</p><VayuLokCompactPill onClick={ retryForecast }>Try again</VayuLokCompactPill></> }
                           { effectiveWeatherPeriod === 0 && !forecastDays.length && <VayuLokCompactPill onClick={ retryCurrentReadings }>Try again</VayuLokCompactPill> }
                         </> : <>
                         { forecastDays.length > 0 && (
                          <div className="vl-live-wx-daily">
                            <VayuLokForecastRail label="Daily weather forecast" selected={ selectedDay?.time ?? null }><ul className="vl-live-wx-daily-list" aria-label="Daily forecast days">
                              { forecastDays.map( ( day, dayIndex ) => (
                                <li key={ day.time }>
                                  <button type="button" className="vl-live-wx-daily-choice" aria-pressed={ selectedDay?.time === day.time } onClick={ () => chooseForecastDay( day.time ) }>
                                    <span className="vl-live-wx-daily-day">{ weatherForecastDayLabel( day.time, clockNow, locationZoneReady ? displayTimeZoneId : undefined ) }</span>
                                    <small className="vl-live-daily-date" data-wc-no-translate="true">{ formatTimelineDayLabel( day.time, 'UTC' ) }</small>
                                    { day.icon ? <img className="vl-live-wx-daily-icon" src={ `${day.icon}.png` } alt="" aria-hidden="true" data-wc-no-translate="true" /> : !LEGACY_MAP_ENABLED ? <span className="vl-live-wx-daily-icon-spacer" aria-hidden="true" /> : null }
                                    { day.condition && <span className="vl-live-wx-daily-cond">{ day.condition }</span> }
                                    { LEGACY_MAP_ENABLED ? (
                                      <span className="vl-live-daily-temps" data-wc-no-translate="true">{ Number.isFinite( day.max ) && <strong aria-label={ 'High ' + measure( day.max, '°C' ) }>{ measure( day.max, '°C' ) }</strong> }{ Number.isFinite( day.min ) && <small aria-label={ 'Low ' + measure( day.min, '°C' ) }>{ measure( day.min, '°C' ) }</small> }</span>
                                    ) : (
                                      <span className="vl-live-daily-temps" data-wc-no-translate="true">
                                        <small aria-label={ Number.isFinite( day.min ) ? 'Low ' + measure( day.min, '°C' ) : 'Low unavailable' }>{ Number.isFinite( day.min ) ? measure( day.min, '°C' ) : '—' }</small>
                                        <span className="vl-live-daily-range" aria-hidden="true">
                                          { dailyTemperatureRanges[ dayIndex ] && <span style={ { insetInlineStart: `min(${dailyTemperatureRanges[ dayIndex ]!.offset}%, calc(100% - 2px))`, width: `max(2px, ${dailyTemperatureRanges[ dayIndex ]!.width}%)` } } /> }
                                        </span>
                                        <strong aria-label={ Number.isFinite( day.max ) ? 'High ' + measure( day.max, '°C' ) : 'High unavailable' }>{ Number.isFinite( day.max ) ? measure( day.max, '°C' ) : '—' }</strong>
                                      </span>
                                    ) }
                                    { Number.isFinite( day.rainProb ) && <small className="vl-live-wx-daily-rain-chance">Rain { day.rainProb }%</small> }
                                  </button>
                                </li>
                              ) ) }
                            </ul></VayuLokForecastRail>
                          </div>
                        ) }
                        <div className="vl-live-air-forecast vl-live-selected-hours" aria-busy={ weatherForecastLoading || ( neededWeatherHours !== null && neededWeatherHours > weatherRequestHours ) }>
                          { selectedDay && <h3 className="vl-live-selected-date" data-wc-no-translate="true">{ formatLocationDate( selectedDay.time, 'UTC' ) }</h3> }
                          { selectedDayHours.length > 0 ? <VayuLokWeatherTimeline units={ climateUnits } now={ clockNow } key={ selectedDay?.time ?? 'hourly' } metricKey={ weatherForecastMetric } onMetricChange={ setWeatherForecastMetric } rows={ selectedDayHours } selectedIndex={ weatherHourInspectIdx } onSelect={ setWeatherHourInspectIdx } formatTime={ timelineTime } formatDisplayTime={ selectedDay ? timelineHour : timelineCompact } formatAxisTime={ selectedDay ? timelineHour : timelineCompact } formatZone={ timelineZone } forecastStrip={ !LEGACY_MAP_ENABLED } formatHour={ timelineHour } formatDay={ selectedDay ? undefined : timelineDay } />
                            : weatherForecastLoading || ( neededWeatherHours !== null && neededWeatherHours > weatherRequestHours ) ? <p className="vl-live-loading-space" data-public-state="loading" data-public-state-density="compact" role="status">Loading hourly forecast…</p> : <p className="vl-live-reading-note" role="status">{ selectedDay && !locationZoneReady ? ( locationTime.source === 'pending' ? 'Finding local time…' : 'Local timezone unavailable.' ) : selectedDay ? 'Hourly readings unavailable for this day.' : 'Forecast unavailable.' }</p> }
                          { !weatherForecastLoading && ( neededWeatherHours === null || neededWeatherHours <= weatherRequestHours ) && ( weatherForecastIncomplete || !weatherHourly.length ) && ( !selectedDay || neededWeatherHours !== null || selectedDayHours.length > 0 || selectedDay.time === todayCivil ) && <VayuLokCompactPill onClick={ retryForecast }>Try again</VayuLokCompactPill> }
                        </div>
                            { selectedDay && ( () => {
                              const day = selectedDay;
                              return <details className="vl-live-selected-day"><summary className="vl-live-expand-label">Day and night <PublicLimeArrow /></summary>{ Number.isFinite( day.feelsLikeMin ) && Number.isFinite( day.feelsLikeMax ) && <p className="vl-live-reading-note">Feels like <strong data-wc-no-translate="true">{ measure( day.feelsLikeMin, '°C' ) }–{ measure( day.feelsLikeMax, '°C' ) }</strong></p> }<div className="vl-live-day-periods">
                                { ( [ 'day', 'night' ] as const ).map( weatherDayPeriod => ( () => {
                                        const period = weatherDayPeriod === 'night' ? day.nightDetails : day.dayDetails;
                                        const periodIcon = weatherDayPeriod === 'night' ? day.nightIcon : day.icon;
                                        const periodCondition = weatherDayPeriod === 'night' ? day.nightCondition : day.condition;
                                        const bits: { k: string; v: string; translate?: boolean }[] = [];
                                        if ( Number.isFinite( period?.humidity ) ) bits.push( { k: 'Humidity', v: `${period?.humidity}%` } );
                                        if ( Number.isFinite( period?.uv ) ) bits.push( { k: 'UV index', v: `${period?.uv}` } );
                                        if ( Number.isFinite( period?.rainProb ) ) bits.push( { k: 'Rain chance', v: `${period?.rainProb}%` } );
                                        if ( Number.isFinite( period?.rainMm ) ) bits.push( { k: 'Rain amount', v: measure( period?.rainMm, 'mm' ) } );
                                        if ( Number.isFinite( period?.stormProb ) && ( period?.stormProb as number ) > 0 ) bits.push( { k: 'Storm', v: `${period?.stormProb}%` } );
                                        if ( Number.isFinite( period?.windSpeed ) ) bits.push( { k: 'Wind', v: measure( period?.windSpeed, period?.windUnit || 'km/h' ) + ( period?.windDir ? ' ' + period.windDir : '' ) } );
                                        if ( Number.isFinite( period?.windGust ) ) bits.push( { k: 'Wind gust', v: measure( period?.windGust, period?.windUnit || 'km/h' ) } );
                                        if ( period?.precipitationType ) bits.push( { k: 'Precipitation', v: moonPhaseLabel( period.precipitationType ), translate: true } );
                                        if ( Number.isFinite( period?.pressureHpa ) ) bits.push( { k: 'Pressure', v: measure( period?.pressureHpa, 'hPa' ) } );
                                        if ( Number.isFinite( period?.cloudCover ) ) bits.push( { k: 'Cloud cover', v: `${period?.cloudCover}%` } );
                                        if ( Number.isFinite( period?.visibilityKm ) ) bits.push( { k: 'Visibility', v: measure( period?.visibilityKm, 'km' ) } );
                                        if ( Number.isFinite( period?.heatIndex ) ) bits.push( { k: 'Heat index', v: measure( period?.heatIndex, '°C' ) } );
                                        if ( Number.isFinite( period?.windChill ) ) bits.push( { k: 'Wind chill', v: measure( period?.windChill, '°C' ) } );
                                        if ( Number.isFinite( day.iceThicknessMm ) && ( day.iceThicknessMm as number ) > 0 ) bits.push( { k: 'Ice', v: measure( day.iceThicknessMm, 'mm' ) } );
                                        if ( weatherDayPeriod === 'day' && day.sunrise ) bits.push( { k: 'Sunrise', v: formatHistoryPointLabel( new Date( day.sunrise ).getTime(), displayTimeZoneId, locationZoneLabel ) } );
                                        if ( weatherDayPeriod === 'day' && day.sunset ) bits.push( { k: 'Sunset', v: formatHistoryPointLabel( new Date( day.sunset ).getTime(), displayTimeZoneId, locationZoneLabel ) } );
                                        if ( weatherDayPeriod === 'night' && day.moonrise ) bits.push( { k: 'Moonrise', v: formatHistoryPointLabel( new Date( day.moonrise ).getTime(), displayTimeZoneId, locationZoneLabel ) } );
                                        if ( weatherDayPeriod === 'night' && day.moonset ) bits.push( { k: 'Moonset', v: formatHistoryPointLabel( new Date( day.moonset ).getTime(), displayTimeZoneId, locationZoneLabel ) } );
                                        if ( weatherDayPeriod === 'night' && day.moonPhase ) bits.push( { k: 'Moon', v: moonPhaseLabel( day.moonPhase ), translate: true } );
                                        return (
                                          <section className="vl-live-open-period" key={ weatherDayPeriod } aria-label={ day.label + ' ' + weatherDayPeriod }>
                                            <h4 className="vl-live-open-heading">{ weatherDayPeriod === 'day' ? 'Day' : 'Night' }</h4>
                                            { ( periodIcon || periodCondition ) && (
                                              <div className="vl-live-wx-period-summary">
                                                { periodIcon && <img src={ `${periodIcon}.png` } alt="" aria-hidden="true" data-wc-no-translate="true" /> }
                                                { periodCondition && <strong>{ periodCondition }</strong> }
                                              </div>
                                            ) }
                                            { bits.length > 0 ? (
                                              <dl className="vl-live-open-metrics">
                                                { bits.map( bit => <div key={ bit.k }><dt>{ bit.k }</dt><dd data-wc-no-translate={ bit.translate ? undefined : 'true' }>{ bit.v }</dd></div> ) }
                                              </dl>
                                            ) : <p className="vl-live-reading-note">No additional data.</p> }
                                          </section>
                                        );
                                    } )() ) }
                              </div></details>;
                            } )() }
                        </> }
                         </section>
                        <section className="vl-live-section vl-live-history-card" ref={ historyPanelRef } aria-labelledby="vl-live-weather-history-title" aria-busy={ !weatherHistoryRequested || weatherHistoryLoading }>
                          <h2 id="vl-live-weather-history-title" className="vl-live-section-title">History</h2>
                          { LEGACY_MAP_ENABLED && <p className="vl-live-reading-note">Last 24 hours</p> }
                           { !LEGACY_MAP_ENABLED && ( !weatherHistoryRequested || weatherHistoryLoading || !weatherHistory.length ) && <ReferenceControlRow period={ weatherHistoryPeriodControl } metrics={ [] } onMetricChange={ () => {} } /> }
                          { LEGACY_MAP_ENABLED && !weatherHistoryLoading && ( tempPrevious || humidityPrevious ) && <div className="vl-live-history-change">{ tempPrevious && <p>Temperature vs { timelineCompact( tempPrevious.time ) }: <strong>{ tempPrevious.change > 0 ? '+' : '' }{ measure( tempPrevious.change, '°C', true ) }</strong></p> }{ humidityPrevious && <p>Humidity vs { timelineCompact( humidityPrevious.time ) }: <strong>{ humidityPrevious.change > 0 ? '+' : '' }{ formatPollutantValue( humidityPrevious.change ) } pp</strong></p> }</div> }
                        {/* LAST 24 HOURS - interactive chart and selected-hour details. */}
                        <div className="vl-live-wx-history">
                          
                          { ( !weatherHistoryRequested || weatherHistoryLoading ) ? <p className="vl-live-loading-space" data-public-state="loading" data-public-state-density="compact" role="status">Loading weather history…</p> : weatherHistory.length ? (
                            <VayuLokWeatherTimeline
                              units={ climateUnits }
                              periodControl={ LEGACY_MAP_ENABLED ? undefined : weatherHistoryPeriodControl }
                               metricKey={ weatherHistoryMetric }
                              onMetricChange={ setWeatherHistoryMetric }
                              rows={ weatherHistory }
                              selectedIndex={ weatherHistoryInspectIdx }
                              onSelect={ setWeatherHistoryInspectIdx }
                              formatTime={ timelineTime }
                              formatDisplayTime={ timelineCompact }
                              formatAxisTime={ timelineCompact }
                              formatZone={ timelineZone }
                              history
                            />
                          ) : <p className="vl-live-air-history-empty" data-public-state="empty" data-public-state-density="compact" role="status">No historical data available.</p> }
                          { weatherHistoryRequested && !weatherHistoryLoading && weatherHistory.length < 24 && <><p className="vl-live-reading-note">{ weatherHistory.length } of 24 hourly readings available</p><VayuLokCompactPill onClick={ retryWeatherHistory }>Try again</VayuLokCompactPill></> }
                        </div>
                        { weatherHistory.length > 0 && weatherHistoryFetchedAt && ( () => {
                          const age = relativeAgeLabel( weatherHistoryFetchedAt );
                          return (
                            <div className="vl-live-wx-freshness vl-live-freshness" aria-label={ `History ${age.label.toLowerCase()}` }>
                              <svg className="vl-live-freshness-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d={ MATERIAL_SYMBOL_PATHS.schedule } /></svg>
                              <span>{ age.label }</span>
                            </div>
                          );
                        } )() }

                        </section>
                        </div>
                        <VayuLokAttribution type="weather" regionCode={ place.regionCode } />
                        { weather.currentTime && <span className="vl-live-sr-only">Weather updated for the selected place.</span> }
                      </>
                    ) : (
                      <>
                        { LEGACY_MAP_ENABLED && <><p className="vl-live-air-empty" role="status">{ dataLoading ? 'Loading weather…' : !hasSelection ? 'Choose a place for weather.' : weatherRateLimited ? 'Weather is temporarily unavailable. Please try again later.' : 'Data unavailable.' }</p>
                        { !dataLoading && hasSelection && MAPS_KEY && <VayuLokCompactPill onClick={ retryCurrentReadings }>Try again</VayuLokCompactPill> }</> }
                      </>
                    ) }
                  </div>
                ) }

              </aside>
              </div>

              { LEGACY_MAP_ENABLED && <section className="vl-live-map-card" aria-label="Location map">
                <h2 className="vl-live-card-title">Location map</h2>
                <div className="vl-live-map-stage">
              { ( !hasMapBrowserKey || mapFailed ) ? (
                /* MAP-FREE FALLBACK. This branch used to render an eager
                   maps.google.com/maps?...&output=embed iframe. On a public page that is an
                   UNCONSENTED third-party request to Google on every keyless or map-failed visit,
                   and under output:'export' a keyless build shipped it to every visitor. Removed
                   as an owner-approved privacy fix. The placeholder is self-contained: no src, no
                   href, no remote background - it only restates place state the component already
                   holds. The REAL map path below (Maps JS injection guarded by `if(!MAPS_KEY)`,
                   .vl-live-map-canvas) and every Air/Weather call are UNCHANGED. */
                <div className="vl-live-map-placeholder" role="status">
                  <strong>{ previewPlace.name || 'New Delhi' }</strong>
                  { previewPlace.addr && <span>{ previewPlace.addr }</span> }
                  <p>{ hasMapBrowserKey ? 'Could not load map' : 'Map unavailable' }</p>
                  { hasMapBrowserKey && mapFailed && (
                    <Button variant="secondary" icon="refresh" className="vl-live-map-retry" onClick={ retryMap }>Try again</Button>
                  ) }
                </div>
              ) : (
                <>
                  { !mapVisible && (
                    <div className="vl-live-map-fallback" role="status" aria-label="Loading map">
                      <span className="vl-live-map-loading-dot" aria-hidden="true" />
                    </div>
                  ) }
                  <div className={ `vl-live-map-canvas ${mapVisible ? 'is-ready' : ''}` } ref={ mapHost } role="img" aria-label={ place === DEFAULT_PLACE ? `Map of India; weather and air quality readings are for ${place.name}` : `Weather and air-quality map around ${place.name}` } />
                </>
              ) }
                </div>
                <div className="vl-live-map-footer">
                  <strong>{ previewPlace.name }</strong>
                </div>
                { !streetViewVisible && mapReady && !mapFailed && hasSelection && ( detailTab === 'air' || precipitationAvailable ) && <div className="vl-live-map-toolbar"><VayuLokMapLayerControl mode={ detailTab } airLayers={ availableAirLayers } airType={ chosenAirLayer } active={ detailTab === 'air' ? Boolean( activeAirLayer ) : weatherMapLayer === 'precipitation' } onChooseAir={ chooseAirLayer } onToggle={ () => detailTab === 'air' ? setLayer( activeAirLayer ? null : chosenAirLayer ) : setPrecipitationLocation( weatherMapLayer === 'precipitation' ? '' : weatherLayerLocation ) } opacity={ heatmapOpacity } onOpacityChange={ changeHeatmapOpacity } /></div> }
              </section> }
            </div>
          </section>
        </div>

        <section className="vl-live-tools" aria-label="World time and currency">
          <div className="vl-live-tools-layout">
            <div className="nc-v10-utility-grid">
                <section className="nc-v10-utility" aria-labelledby="vl-live-world-title">
                  <div className="nc-v10-utility-head"><div><h2 id="vl-live-world-title"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>World time</h2></div><IconButton icon="swap" appearance="public" onClick={ swapWorldPlaces } ariaLabel="Swap displayed time zones" /></div>
                  <div className="nc-v10-utility-pair">
                    <div className="nc-v10-utility-pane">
                      <SearchableLocationField
                        className="vl-live-search-field vl-live-world-search"
                        label="From"
                        id="vl-live-world-from"
                        selectedPlaceholder
                        value={ utilityQueries[ 'world-from' ] }
                        onChange={ value => onUtilityQueryChange( 'world-from', value ) }
                        onFocus={ () => {
                          void ensurePlacesLibrary();
                          const value = utilityQueries[ 'world-from' ];
                          if ( value.trim().length >= WORLD_SEARCH_MIN_CHARS ) void runUtilityPlaceSearch( 'world-from', value );
                        } }
                        onKeyDown={ e => onUtilityKeyDown( 'world-from', e ) }
                        ariaLabel={ 'World time from: ' + worldFrom.name + '. Search city or pincode' }
                        placeholder={ worldFrom.name || '' }
                        listId="vl-live-world-from-results"
                        optionIdPrefix="vl-live-world-from-option-"
                        listLabel="World time from places"
                        open={ utilityOpenSlot === 'world-from' }
                        results={ utilityResults }
                        activeIndex={ utilityActive }
                        onActiveIndexChange={ setUtilityActive }
                        onChoose={ result => { void chooseUtilityPlace( 'world-from', result ); } }
                        status={ utilitySearchStatus }
                        unavailableText={ publicActionText( 'blocked' ) }
                        onClear={ () => onUtilityQueryChange( 'world-from', '' ) }
                        voiceAriaLabel="Search world time from place by voice"
                        onTranscript={ transcript => onUtilityVoice( 'world-from', transcript ) }
                        hideProviderCredit={ OMIT_GOOGLE_ATTRIBUTION }
                      />
                      
                      { worldFrom.clock ? (
                        <time className="nc-v10-world-datetime" dateTime={ worldMoment == null ? undefined : new Date( worldMoment ).toISOString() } data-wc-no-translate="true" suppressHydrationWarning>
                          <strong>{ worldFrom.clock.replace( /\s*(AM|PM)$/, '' ) }<span>{ worldFrom.clock.match( /(AM|PM)$/ )?.[1] }</span></strong><small>{ worldFrom.date }</small>
                          <small>{ [ worldFrom.zone, worldFrom.offset ].filter( Boolean ).join( ' · ' ) }</small>
                        </time>
                      ) : <small role="status">Local time unavailable</small> }
                      <small className="nc-v10-world-address">{ worldFrom.addr }</small>
                    </div>

                    

                    <div className="nc-v10-utility-pane">
                      <SearchableLocationField
                        className="vl-live-search-field vl-live-world-search"
                        label="To"
                        id="vl-live-world-to"
                        selectedPlaceholder
                        value={ utilityQueries[ 'world-to' ] }
                        onChange={ value => onUtilityQueryChange( 'world-to', value ) }
                        onFocus={ () => {
                          void ensurePlacesLibrary();
                          const value = utilityQueries[ 'world-to' ];
                          if ( value.trim().length >= WORLD_SEARCH_MIN_CHARS ) void runUtilityPlaceSearch( 'world-to', value );
                        } }
                        onKeyDown={ e => onUtilityKeyDown( 'world-to', e ) }
                        ariaLabel={ 'World time to: ' + worldTo.name + '. Search city or pincode' }
                        placeholder={ worldTo.name || '' }
                        listId="vl-live-world-to-results"
                        optionIdPrefix="vl-live-world-to-option-"
                        listLabel="World time to places"
                        open={ utilityOpenSlot === 'world-to' }
                        results={ utilityResults }
                        activeIndex={ utilityActive }
                        onActiveIndexChange={ setUtilityActive }
                        onChoose={ result => { void chooseUtilityPlace( 'world-to', result ); } }
                        status={ utilitySearchStatus }
                        unavailableText={ publicActionText( 'blocked' ) }
                        onClear={ () => onUtilityQueryChange( 'world-to', '' ) }
                        voiceAriaLabel="Search world time to place by voice"
                        onTranscript={ transcript => onUtilityVoice( 'world-to', transcript ) }
                        hideProviderCredit={ OMIT_GOOGLE_ATTRIBUTION }
                      />
                      
                      { worldTo.clock ? (
                        <time className="nc-v10-world-datetime" dateTime={ worldMoment == null ? undefined : new Date( worldMoment ).toISOString() } data-wc-no-translate="true" suppressHydrationWarning>
                          <strong>{ worldTo.clock.replace( /\s*(AM|PM)$/, '' ) }<span>{ worldTo.clock.match( /(AM|PM)$/ )?.[1] }</span></strong><small>{ worldTo.date }</small>
                          <small>{ [ worldTo.zone, worldTo.offset ].filter( Boolean ).join( ' · ' ) }</small>
                        </time>
                      ) : <small role="status">Local time unavailable</small> }
                      <small className="nc-v10-world-address">{ worldTo.addr }</small>
                    </div>
                  </div>
                  { worldOffset != null && Number.isFinite( worldOffset ) && (
                    <div className="nc-v10-utility-result">
                      <h3>Time difference</h3>
                      <strong>{ worldTimeOffsetLabel( worldOffset ) }</strong>
                      <span className="nc-v10-world-address">{ [ worldTo.name, Number.isFinite( worldDayDifference ) ? worldDayDifferenceLabel( worldDayDifference ) : '' ].filter( Boolean ).join( ' · ' ) }</span>
                    </div>
                  ) }
                </section>
                <section className="nc-v10-utility" ref={ currencyPanelRef } aria-labelledby="vl-live-currency-title" onFocusCapture={ () => setCurrencyReady( true ) } onPointerDownCapture={ () => setCurrencyReady( true ) }>
                  <div className="nc-v10-utility-head"><div><h2 id="vl-live-currency-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4"/></svg>Currency</h2></div><IconButton icon="swap" appearance="public" onClick={ swapFxPair } ariaLabel="Swap currencies" /></div>
                  <div className="nc-v10-utility-pair" aria-label="Currency pair">
                    <div className="nc-v10-utility-pane">
                      <div className="nc-v10-fx-picker">
                        <span className="nc-v10-field-label">From</span><PublicSearchDropdown quiet label="Base currency" compactCurrency currencyLayout="stacked" searchPlaceholder="Search currencies" value={ fxBase } options={ currencyOptions.filter( item => item.key !== fxQuote ) } onChange={ code => chooseCurrency( 'base', code ) } />
                      </div>
                      <label className="nc-v10-amount-field"><span>Amount</span>
                        <span className="nc-v10-amount-line"><input type="number" min="0" step="any" inputMode="decimal" value={ fxAmount } onChange={ e => setFxAmount( e.target.value ) } /><small data-wc-no-translate="true">{ fxBase }</small></span>
                      </label>
                    </div>
                    
                    <div className="nc-v10-utility-pane">
                      <div className="nc-v10-fx-picker">
                        <span className="nc-v10-field-label">To</span><PublicSearchDropdown quiet label="Target currency" compactCurrency currencyLayout="stacked" searchPlaceholder="Search currencies" value={ fxQuote } options={ currencyOptions.filter( item => item.key !== fxBase ) } onChange={ code => chooseCurrency( 'quote', code ) } />
                      </div>
                      <div className="nc-v10-fx-result" aria-live="polite" aria-busy={ fxLoading }>
                        { fxLoading ? (
                          <span>Loading…</span>
                        ) : fxError ? (
                          <span>Rate unavailable.</span>
                        ) : fxRate && fxRate.base === fxBase && fxRate.quote === fxQuote ? (
                          <>
                            <span className="nc-v10-amount-label">Converted amount</span>
                            <strong data-wc-no-translate="true">
                              { Number.isFinite( fxConverted ) ? fxConverted.toLocaleString( 'en-IN', { style: 'currency', currency: fxQuote, maximumFractionDigits: 6 } ) : '—' }
                            </strong>
                            <small data-wc-no-translate="true">1 { fxBase } = { fxRate.rate.toLocaleString( 'en-IN', { maximumFractionDigits: 6 } ) } { fxQuote }{ fxRate.date ? ' · ' + formatReferenceDate( fxRate.date ) : '' }</small>
                            { !Number.isFinite( fxConverted ) && <span>Enter a valid amount.</span> }
                          </>
                        ) : (
                          <span>—</span>
                        ) }
                      </div>
                    </div>
                  </div>
                </section>
            </div>
            { ROUTE_REQUEST_ENABLED && <div className="vl-live-tools-right">
              <div className="vl-live-tools-head">
                <h2 className="vl-live-card-title">Route</h2>
                <p>Time and distance, at a glance.</p>
              </div>

              <article className="vl-live-tool-card is-route-tool" aria-label="Route tool">
                <div className="vl-live-tool-panel">
                  <div className="vl-live-route-pair">
                    { ( [ 'route-from', 'route-to' ] as const ).map( slot => {
                      const selected = slot === 'route-from' ? routeFrom : routeTo;
                      const label = slot === 'route-from' ? 'From place' : 'To place';
                      const resultId = `vl-live-${slot}-results`;
                      return (
                        <React.Fragment key={ slot }>
                          <div className="vl-live-route-place">
                          <span>{ label }</span>
                          <SearchableLocationField
                            className="vl-live-utility-search"
                            size="standard"
                            label="Search city or PIN code"
                            value={ utilityQueries[ slot ] }
                            onChange={ value => onUtilityQueryChange( slot, value ) }
                            onFocus={ () => {
                              void ensurePlacesLibrary();
                              const value = utilityQueries[ slot ];
                              if ( value.trim().length >= WORLD_SEARCH_MIN_CHARS ) void runUtilityPlaceSearch( slot, value );
                            } }
                            onKeyDown={ e => onUtilityKeyDown( slot, e ) }
                            ariaLabel={ `${label} for route` }
                            placeholder="Search city or pincode"
                            listId={ resultId }
                            optionIdPrefix={ `${resultId}-option-` }
                            listLabel={ `${label} suggestions` }
                            open={ utilityOpenSlot === slot }
                            results={ utilityResults }
                            activeIndex={ utilityActive }
                            onActiveIndexChange={ setUtilityActive }
                            onChoose={ result => { void chooseUtilityPlace( slot, result ); } }
                            status={ utilitySearchStatus }
                            unavailableText={ publicActionText( 'blocked' ) }
                            onClear={ () => onUtilityQueryChange( slot, '' ) }
                            voiceAriaLabel={ `Search ${label.toLowerCase()} by voice` }
                            onTranscript={ transcript => onUtilityVoice( slot, transcript ) }
                            hideProviderCredit={ OMIT_GOOGLE_ATTRIBUTION }
                          />
                          { selected && (
                            <>
                              <strong>{ selected.name }</strong>
                              <small>{ selected.addr }</small>
                            </>
                          ) }
                          </div>
                          { slot === 'route-from' && (
                            <IconButton icon="swap" appearance="public" onClick={ swapRoutePlaces } ariaLabel="Swap route places" />
                          ) }
                        </React.Fragment>
                      );
                    } ) }
                  </div>

                  <div className="vl-live-route-result" aria-live="polite">
                    <Button data-wcs="components-vayuloklive" variant="primary"
                      className="vl-live-route-check"
                      aria-busy={ routeLoading || undefined }
                      disabled={ !routeFrom || !routeTo || routeLoading }
                      onClick={ () => { void checkRoute(); } }
                    >
                      <span>{ routeLoading ? 'Checking route…' : 'Check route' }</span>
                    </Button>
                    { routeError && (
                      <span className="vl-live-route-unavailable" role="status">{ publicActionText( 'blocked' ) }</span>
                    ) }
                    { routeResult && routeFrom && routeTo && (
                      <div className="vl-live-route-metrics">
                        <div>
                          <span>Driving time</span>
                          <strong data-wc-no-translate="true">{ routeDurationLabel( routeResult.durationSeconds ) }</strong>
                        </div>
                        <div>
                          <span>Driving distance</span>
                          <strong data-wc-no-translate="true">{ routeDistanceLabel( routeResult.distanceMeters ) }</strong>
                        </div>
                        <div>
                          <span>Direct distance</span>
                          <strong data-wc-no-translate="true">{ directDistanceKm( routeFrom, routeTo ).toFixed( 1 ) } km</strong>
                        </div>
                      </div>
                    ) }
                  </div>
                </div>
              </article>
            </div> }
          </div>
        </section>
        { !LEGACY_MAP_ENABLED && hasSelection && <VayuLokCompare key={ place.lat + ':' + place.lng + ':' + ( place.regionCode || '' ) + ':' + detailTab } place={ place } mode={ detailTab } units={ climateUnits } air={ air } weather={ weather } resolve={ resolveComparisonLocation } load={ loadComparisonReading } searchPlaces={ searchComparisonPlaces } /> }

      </div>

      </div>

      <style jsx>{`
        .vl-live{
          --page:var(--public-bg);--lime:var(--public-brand-lime);--lime-tint:#fff;--vl-surface:#fff;--vl-hover-bg:#fff;--vl-active-bg:#fff;--vl-hover-shadow:none;
          font-family:var(--font-sans);
          --green:var(--public-brand-green);--hair:var(--public-hairline);--heading:var(--public-heading);--body:var(--public-body);
          --muted:var(--public-muted);--status:rgba(0,0,0,.70);
          /* Corner radii source from the shared homepage tokens (src/styles/tokens.css) so
             Nano Climate's cards, controls and the map shell match the rest of the site rather than
             carrying their own hard-coded values. Fallbacks keep the component self-contained if
             the tokens are ever absent. --panel-r (cards/panels) = --radius-xl (14px),
             --pill-r (pills/toggles) = --radius-full. */
          --panel-r:var(--public-card-radius);--pill-r:var(--radius-full,999px);
          /* Shared Nano Climate UI system, pinned to the homepage card/body ladder. */
          --vl-hero-size:var(--public-hero-size);--vl-card-heading-size:var(--public-card-size);--vl-card-heading-weight:var(--public-card-weight);--vl-card-heading-lh:var(--public-card-leading);--vl-card-heading-track:var(--public-card-tracking);
          --vl-body-size:var(--public-body-size);--vl-body-weight:var(--public-body-weight);--vl-body-lh:var(--public-body-leading);--vl-body-track:var(--public-body-tracking);
          /* Deep typography audit: every visible Nano Climate role below resolves to the canonical
             Home/public ladder. Compact panel headings deliberately use the 17px data rung (the
             same visual scale as compact readings such as "Feels 17°"); narrative/tool headings
             keep the Home card/body rungs, while metadata stays on the 14px public meta rung. */
          --vl-panel-heading-size:var(--public-data-size);--vl-panel-heading-weight:700;--vl-panel-heading-lh:1.35;--vl-panel-heading-track:-.18px;
          --vl-data-size:var(--public-data-size);--vl-subtext-size:var(--public-supporting-size);--vl-meta-size:var(--public-meta-size);--vl-control-size:var(--public-cta-font-size);--vl-control-weight:var(--public-cta-font-weight);--vl-metric-size:var(--public-section-size);--vl-compact-copy-size:var(--vl-subtext-size);
          --vl-section-gap:var(--space-6);--vl-section-pad:var(--space-5);--vl-heading-gap:14px;--vl-content-gap:var(--space-4);--vl-action-size:var(--tap-min);
          font-family:var(--font-sans);color:var(--body);background:var(--page);padding-bottom:72px;-webkit-font-smoothing:antialiased;
        }
        .vl-live,.vl-live *{box-sizing:border-box}
        .vl-live button,.vl-live input{font:inherit} .vl-live :global(button[data-wcs="components-vayuloklive"]){font:inherit}
        .vl-live button{cursor:pointer} .vl-live :global(button[data-wcs="components-vayuloklive"]){cursor:pointer}
        .vl-live button:focus-visible{outline:3px solid var(--green);outline-offset:3px} .vl-live :global(button[data-wcs="components-vayuloklive"]:focus-visible){outline:3px solid var(--green);outline-offset:3px}
        .vl-live input:focus-visible{outline:none}
        .vl-live-sr,.vl-live-sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
        .vl-live-shell{max-width:1320px;margin:0 auto;padding:0 max(var(--public-page-gutter),var(--safe-right)) max(72px,var(--safe-bottom)) max(var(--public-page-gutter),var(--safe-left))}
        /* The map is now the full-width backdrop; the former two-column workspace
           collapses to a single region that the map shell fills edge to edge. */
        .vl-live-workspace{display:block}
        .vl-live-map-region{min-width:0}

        .vl-live-tools{margin-top:28px;padding-top:28px;border-top:1px solid var(--hair)}
        .vl-live-tools-layout{display:grid;grid-template-columns:minmax(0,1fr);align-items:stretch;gap:48px}
        .vl-live-tools-layout.has-route{grid-template-columns:repeat(2,minmax(0,1fr))}
        .vl-live-tools-left,.vl-live-tools-right{display:flex;min-width:0;flex-direction:column}
        .vl-live-tools-head{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin-bottom:16px}
        .vl-live-tools-head h2{margin:0;color:var(--heading);font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track)}
        .vl-live-tools-head p{max-width:520px;margin:0;color:var(--body);font-size:var(--vl-body-size);font-weight:var(--vl-body-weight);line-height:var(--vl-body-lh);letter-spacing:var(--vl-body-track)}
        .vl-live-tool-card{position:relative;min-width:0;flex:1;padding:24px;border:1px solid var(--hair);border-radius:var(--panel-r);background:#fff;filter:none}
        .vl-live-tool-toggle{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;box-shadow:0 6px 18px rgba(26,26,26,.08)}
        .vl-live-tool-toggle-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:var(--tap-min);border:0;border-radius:var(--pill-r);background:transparent;color:var(--green);font-size:var(--vl-subtext-size);font-weight:700;line-height:1;letter-spacing:0}
        .vl-live-tool-toggle-dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:rgba(26,26,26,.3)}
        .vl-live-tool-toggle-btn.is-active{background:var(--lime);color:var(--green)}
        .vl-live-tool-toggle-btn.is-active .vl-live-tool-toggle-dot{background:var(--green)}
        .vl-live-tool-panel{margin-top:var(--vl-section-gap)}
        .vl-live-tool-panel>h3{margin:0;color:var(--heading);font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track);padding-inline-start:10px;border-inline-start:3px solid var(--lime)}

        .vl-live-world-pair,.vl-live-fx-pair{display:grid;grid-template-columns:minmax(0,1fr) var(--vl-action-size) minmax(0,1fr);align-items:start;gap:12px;margin-top:var(--vl-heading-gap)}
        .vl-live-world-place{display:flex;min-width:0;flex-direction:column;gap:4px}
        .vl-live-world-place>span{color:var(--muted);font-size:var(--vl-meta-size);font-weight:700;letter-spacing:.08em;text-transform:uppercase}
        .vl-live-world-place>strong{overflow:hidden;margin-top:4px;color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.25;letter-spacing:-.18px;text-overflow:ellipsis;white-space:nowrap}
        .vl-live-place-selection{overflow:hidden;color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.4;text-overflow:ellipsis;white-space:nowrap}
        .vl-live-world-place>b{margin-top:3px;color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.25;letter-spacing:-.2px;white-space:nowrap}
        /* Below 320px a time such as "09:09 am · GMT+0" is wider than its card and
           pushed the page sideways (scrollWidth 190 at 160px). Let it wrap there only. */
        @media (max-width:319px){.vl-live-world-place>b{white-space:normal}}
        .vl-live-world-place>small:not(.vl-live-place-selection){color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.4}
        .vl-live-tool-swap{align-self:center;display:inline-flex;align-items:center;justify-content:center;width:var(--vl-action-size);height:var(--vl-action-size);margin-top:30px;padding:0;border:0;border-radius:50%;background:var(--lime);color:var(--green);font-size:var(--vl-data-size);font-weight:800;line-height:1}
        .vl-live-tool-swap.is-horizontal{margin-top:8px;font-size:var(--vl-data-size)}

        .vl-live-fx-pair{align-items:center}
        .vl-live-fx-search>input{padding-inline-end:44px;text-transform:uppercase}
        .vl-live-fx-search>input:not(:placeholder-shown){padding-inline-end:44px}
        .vl-live-fx-result{display:flex;min-height:82px;flex-direction:column;justify-content:center;gap:6px;margin-top:var(--vl-section-gap);padding-top:var(--vl-section-pad);border-top:1px solid var(--hair)}
        .vl-live-fx-result>strong{color:var(--heading);font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track)}
        .vl-live-fx-result>small{color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.4}
        .vl-live-fx-result>span{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600;line-height:1.5}
        .vl-live-route-pair{display:grid;grid-template-columns:minmax(0,1fr) var(--vl-action-size) minmax(0,1fr);align-items:start;gap:12px;margin-top:var(--vl-heading-gap)}
        .vl-live-route-place{display:flex;min-width:0;flex-direction:column;gap:4px}
        .vl-live-route-place>span{color:var(--muted);font-size:var(--vl-meta-size);font-weight:700;letter-spacing:.08em;text-transform:uppercase}
        .vl-live-route-place>strong{overflow:hidden;margin-top:4px;color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.25;letter-spacing:-.18px;text-overflow:ellipsis;white-space:nowrap}
        .vl-live-route-place>small{overflow:hidden;color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.4;text-overflow:ellipsis;white-space:nowrap}
        .vl-live-route-swap{align-self:center;justify-self:center;display:flex;align-items:center;justify-content:center;width:var(--vl-action-size);height:var(--vl-action-size);margin-top:30px;padding:0;border:0;border-radius:50%;background:var(--lime);color:var(--green);font-size:var(--vl-data-size);font-weight:800}
        .vl-live-route-result{display:flex;min-height:82px;flex-direction:column;justify-content:center;gap:12px;margin-top:var(--vl-section-gap);padding-top:var(--vl-section-pad);border-top:1px solid var(--hair)}
        .vl-live-route-result>span{color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.45}
        .vl-live-route-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
        .vl-live-route-metrics>div{min-width:0;padding:12px 14px;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);background:var(--lime-tint)}
        .vl-live-route-metrics span{display:block;color:var(--muted);font-size:var(--vl-meta-size);font-weight:700;letter-spacing:.06em;text-transform:uppercase}
        .vl-live-route-metrics strong{display:block;overflow:hidden;margin-top:4px;color:var(--heading);font-size:var(--vl-body-size);font-weight:700;line-height:1.2;letter-spacing:-.25px;text-overflow:ellipsis;white-space:nowrap}
        .vl-live-route-unavailable{color:var(--status)!important;font-size:var(--vl-subtext-size)!important;font-weight:600!important}
        .vl-live-route-check{align-self:flex-start;min-height:var(--tap-min);padding:0 16px;border:0;border-radius:var(--pill-r);background:var(--lime);color:var(--green);font-size:var(--vl-control-size);font-weight:var(--vl-control-weight)} :global([data-wcs="components-vayuloklive"].vl-live-route-check){align-self:flex-start;min-height:var(--tap-min);padding:0 16px;border:0;border-radius:var(--pill-r);background:var(--lime);color:var(--green);font-size:var(--vl-control-size);font-weight:var(--vl-control-weight)}
        .vl-live-route-check:disabled{cursor:not-allowed;opacity:.45} :global([data-wcs="components-vayuloklive"].vl-live-route-check:disabled){cursor:not-allowed;opacity:.45}

        /* Details are a complete leading column, never a clipped overlay or nested
           vertical scroll area. The browser page scrolls through every Air/Weather card
           section while the whole India map remains visible beside it on wide screens. */
        .vl-live-air-card-wrap{position:relative;z-index:12;grid-area:1/1;align-self:start;justify-self:stretch;min-width:0;width:100%;max-width:none;max-height:none;overflow:visible;margin:0;filter:none}
        .vl-live-mobile-snapshot{display:none}
        .vl-live-air-card{position:relative;width:100%;overflow:visible;padding:24px;border:1px solid var(--hair);border-radius:var(--panel-r);background:#fff;box-shadow:none;color:var(--body)}

        .vl-live-air-context{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 18px;padding:0 0 16px;border-bottom:1px solid var(--hair)}
        .vl-live-air-context-item{display:inline-flex;min-width:0;align-items:center;gap:9px;color:var(--status);font-size:var(--vl-subtext-size);line-height:1.35}
        .vl-live-air-context-item svg{flex:0 0 var(--vl-action-size);width:var(--vl-action-size);height:var(--vl-action-size);padding:7px;border-radius:50%;background:var(--lime);fill:var(--green)}
        .vl-live-air-context-item strong{min-width:0;overflow:hidden;color:var(--heading);font-size:var(--vl-data-size);font-weight:600;line-height:1.25;text-overflow:ellipsis;white-space:nowrap}
        .vl-live-air-context-item.is-time{justify-content:flex-end;white-space:nowrap}
        .vl-live-local-datetime{display:flex;flex-direction:column;align-items:flex-end;gap:2px}
        .vl-live-air-context-item time{color:var(--heading);font-weight:600}
        .vl-live-air-context-item small{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600}

        /* Air/Weather toggle - same pale tint + saturated same-hue dot as the hero pill. */
        .vl-live-air-toggle{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;box-shadow:0 6px 18px rgba(26,26,26,.08)}
        .vl-live-air-toggle-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:var(--tap-min);border:0;border-radius:var(--pill-r);background:transparent;color:var(--green);font-size:var(--vl-subtext-size);font-weight:700;line-height:1;letter-spacing:0}
        .vl-live-air-toggle-dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:rgba(26,26,26,.3)}
        .vl-live-air-toggle-btn:hover:not(.is-active){background:transparent;color:var(--green);box-shadow:none}
        .vl-live-air-toggle-btn.is-active{background:var(--lime);color:var(--green)}
        .vl-live-air-toggle-btn.is-active .vl-live-air-toggle-dot{background:var(--green)}

        .vl-live-air-panel{margin-top:16px}
        .vl-live-air-empty{margin:0;padding:14px 0;color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.4}
        .vl-live-air-gauge-label{margin:0 0 10px;color:var(--green);font-size:var(--vl-meta-size);font-weight:700;letter-spacing:.08em;text-transform:uppercase}
        .vl-live-air-gauge-row{display:grid;grid-template-columns:4px auto minmax(0,1fr);align-items:center;gap:14px}
        /* HOME-PAGE HUE SPINE, not an AQI severity encoding. These are the exact three
           accent bars used by .home-flow-list: green / blue / purple. The AQI number +
           category text carry the meaning, so the decorative hue never has to be decoded. */
        .vl-live-air-aqi-spine{display:block;width:4px;height:64px;border-radius:999px;background:var(--lime)}
        .vl-live-air-aqi-score{display:flex;min-width:56px;flex-direction:column;align-items:flex-start;justify-content:center}
        .vl-live-air-aqi-number{display:block;color:var(--heading);font-size:var(--vl-metric-size);font-weight:var(--public-section-weight);line-height:1;letter-spacing:var(--public-section-tracking)}
        .vl-live-air-aqi-unit{display:block;margin-top:4px;color:var(--muted);font-size:var(--vl-meta-size);font-weight:700;line-height:1;letter-spacing:.08em;text-transform:uppercase}
        .vl-live-air-gauge-meta{min-width:0}
        .vl-live-air-gauge-word{display:block;color:var(--heading);font-size:var(--vl-panel-heading-size);font-weight:var(--vl-panel-heading-weight);line-height:var(--vl-panel-heading-lh);letter-spacing:var(--vl-panel-heading-track)}
        .vl-live-air-summary-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-top:8px;color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.35}
        .vl-live-air-summary-meta strong{color:var(--status);font-weight:700}
        .vl-live-air-summary-chip{display:inline-flex;align-items:center;gap:5px}
        .vl-live-air-summary-icon{flex:0 0 16px;width:16px;height:16px;padding:2px;border-radius:50%;background:var(--lime);fill:var(--green)}
        .vl-live-freshness{display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:5px 9px;border:1px solid var(--lime);border-radius:var(--pill-r);background:var(--lime-tint);color:var(--green);font-size:var(--vl-meta-size);font-weight:700;line-height:1.25;white-space:nowrap}
        .vl-live-freshness-icon{flex:0 0 15px;width:15px;height:15px;fill:currentColor}
        .vl-live-data-age.is-stale,.vl-live-mobile-copy .vl-live-freshness.is-stale,.vl-live-wx-freshness.is-stale{background:var(--public-status-neutral-surface);color:var(--public-status-neutral-ink);border-color:var(--public-card-hairline)}
        .vl-live-local-time-status{color:var(--muted);font-weight:600}

        .vl-live-air-pollutants,.vl-live-air-heatmap,.vl-live-air-forecast,.vl-live-air-health,.vl-live-air-history{margin-top:var(--vl-section-gap);padding-top:var(--vl-section-pad);border-top:1px solid var(--hair)}
        .vl-live-air-pollutants-title,.vl-live-air-heatmap-label,.vl-live-air-forecast-title,.vl-live-air-health-title,.vl-live-air-history-title{display:block;margin:0;color:var(--heading);font-size:var(--vl-panel-heading-size);font-weight:var(--vl-panel-heading-weight);line-height:var(--vl-panel-heading-lh);letter-spacing:var(--vl-panel-heading-track);padding-inline-start:10px;border-inline-start:3px solid var(--lime)}
        .vl-live-air-pollutants-title{margin-bottom:var(--vl-heading-gap)}
        /* overflow:visible (was hidden) so the side popover below can escape the list box
           and float beside its row without being clipped. The list keeps its rounded 12px
           frame; the first/last rows round their own outer corners so the row fills still
           follow the frame now that the list no longer clips them. No scrollbar colour and
           no scrollbar hider are introduced here (the card keeps only scrollbar-width:thin). */
        .vl-live-air-pollutant-list{margin:0;padding:0;list-style:none;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);overflow:visible}
        .vl-live-air-pollutant-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(118px,auto) var(--vl-action-size);align-items:center;gap:var(--vl-content-gap);padding:14px 14px;background:#fff;border-inline-start:2px solid transparent;transition:background .15s ease,border-color .15s ease}
        .vl-live-air-pollutant-row:first-child{border-top-left-radius:11px;border-top-right-radius:11px}
        .vl-live-air-pollutant-row:last-child{border-bottom-left-radius:11px;border-bottom-right-radius:11px}
        .vl-live-air-pollutant-row+.vl-live-air-pollutant-row{border-top:1px solid var(--hair)}
        .vl-live-air-pollutant-value{justify-self:end;min-width:118px;color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.25;letter-spacing:-.2px;text-align:end;font-variant-numeric:tabular-nums}
        .vl-live-air-pollutant-value small{margin-inline-start:4px;color:var(--muted);font-size:var(--vl-meta-size);font-weight:600;letter-spacing:0}
        .vl-live-air-pollutant-label{min-width:0;color:var(--body);font-size:var(--vl-data-size);font-weight:700;line-height:1.25;letter-spacing:-.18px}
        /* ONE ACTION-ICON SYSTEM for the Air card. The remaining round icon actions
           share the same lime surface, green glyph and keyboard focus ring. */
        .vl-live-air-pollutant-info,
        .vl-live-air-heatmap-switch,
        .vl-live-air-pollutant-pop-close{display:inline-flex;align-items:center;justify-content:center;flex:0 0 var(--vl-action-size);width:var(--vl-action-size);height:var(--vl-action-size);padding:0;border:0;border-radius:50%;background:var(--lime);color:var(--green);box-shadow:none;transition:background-color .2s,transform .16s ease,box-shadow .16s ease;color-scheme:light}
        .vl-live-air-pollutant-info{cursor:help}
        .vl-live-air-pollutant-info:hover,
        .vl-live-air-heatmap-switch:hover:not(:disabled),
        .vl-live-air-pollutant-pop-close:hover{background:var(--lime);color:var(--green);border:0;box-shadow:var(--vl-hover-shadow);transform:translateY(-1px)}
        .vl-live-air-pollutant-info:focus-visible,
        .vl-live-air-heatmap-switch:focus-visible,
        .vl-live-air-pollutant-pop-close:focus-visible,
        .vl-live-air-health-tab:focus-visible,
        .vl-live-air-toggle-btn:focus-visible,
        .vl-live-air-range button:focus-visible,
        .vl-live-air-forecast-card:focus-visible,
        .vl-live-map-retry:focus-visible,
        .vl-live-air-history-chart:focus-visible{outline:3px solid var(--green);outline-offset:2px} .vl-live-air-range :global(button[data-wcs="components-vayuloklive"]:focus-visible){outline:3px solid var(--green);outline-offset:2px}
        .vl-live-air-pollutant-info svg,
        .vl-live-air-heatmap-switch svg,
        .vl-live-air-pollutant-pop-close svg{width:21px;height:21px;fill:currentColor}
        .vl-live-air-heatmap-switch:disabled{opacity:.4;cursor:not-allowed}

        /* Fixed sibling OUTSIDE the scrollable Air card: white home-page surface, compact copy,
           viewport-clamped position and an explicit close affordance. Lime is an accent only,
           never the popup background. The directional notch is shape-only reference language. */
        .vl-live-air-pollutant-tip{position:absolute;z-index:2200;width:min(360px,calc(100vw - 20px));max-height:min(320px,calc(100dvh - 20px));overflow:auto;overscroll-behavior:contain;padding:14px;border:1px solid var(--lime);border-top:3px solid var(--lime);border-radius:var(--panel-r);background:var(--vl-surface);color:var(--body);box-shadow:0 18px 42px rgba(16,24,20,.16);font-family:var(--font-sans);font-size:var(--vl-meta-size);font-weight:400;line-height:1.45;text-align:start;scrollbar-width:thin}
        .vl-live-air-pollutant-tip::before{content:"";position:absolute;width:10px;height:10px;background:#fff}
        .vl-live-air-pollutant-tip.is-right::before{left:-6px;top:24px;transform:rotate(45deg);border-left:1px solid var(--hair);border-bottom:1px solid var(--hair)}
        .vl-live-air-pollutant-tip.is-left::before{right:-6px;top:24px;transform:rotate(45deg);border-top:1px solid var(--hair);border-right:1px solid var(--hair)}
        .vl-live-air-pollutant-tip.is-bottom::before{top:-6px;left:50%;transform:translateX(-50%) rotate(45deg);border-left:1px solid var(--hair);border-top:1px solid var(--hair)}
        .vl-live-air-pollutant-tip.is-top::before{bottom:-6px;left:50%;transform:translateX(-50%) rotate(45deg);border-right:1px solid var(--hair);border-bottom:1px solid var(--hair)}
        .vl-live-air-pollutant-pop{display:flex;flex-direction:column;gap:14px}
        .vl-live-air-pollutant-pop-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
        .vl-live-air-pollutant-pop-title{display:inline-flex;min-height:32px;align-items:center;padding:0 12px;border:1px solid var(--lime);border-radius:var(--pill-r);background:var(--lime);color:var(--green);font-size:var(--vl-data-size);font-weight:700;line-height:1.2;letter-spacing:0}
        .vl-live-air-pollutant-pop-fullname{display:block;max-width:260px;margin-top:7px;color:var(--heading);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.4;overflow-wrap:anywhere}
        .vl-live-air-pollutant-pop-line{display:grid;grid-template-columns:78px minmax(0,1fr);gap:12px;align-items:start;padding-top:2px}
        .vl-live-air-pollutant-pop-line strong{font-size:var(--vl-meta-size);font-weight:700;letter-spacing:0}
        .vl-live-air-pollutant-pop-line span{min-width:0;color:var(--muted);font-size:var(--vl-meta-size);font-weight:400;line-height:1.45;overflow-wrap:anywhere}
        .vl-live-air-pollutant-pop-line.is-source strong{color:var(--green)}
        .vl-live-air-pollutant-pop-line.is-effect strong{color:var(--green)}
        .vl-live-air-pollutant-pop-text{color:var(--status);font-size:var(--vl-meta-size);line-height:1.4}
        .vl-live-air-pollutant-row:focus-within,.vl-live-air-pollutant-row:hover{background:rgba(209,244,112,.18);border-inline-start-color:var(--lime)}

        /* ── HEATMAP ──────────────────────────────────────────────────────────────
           One compact Material Symbols control; the separate Storm switch is intentionally gone. */
        .vl-live-air-heatmap-row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:var(--vl-heading-gap)}
        .vl-live-air-heatmap-control{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
        .vl-live-air-heatmap-state{color:var(--muted);font-size:var(--vl-meta-size);font-weight:700;line-height:1}
        .vl-live-air-heatmap-switch.is-on{background:var(--vl-active-bg);color:var(--green)}
        .vl-live-air-heatmap-legend{margin-top:0}
        .vl-live-air-heatmap-ends{display:flex;align-items:center;justify-content:space-between;margin-top:6px}
        .vl-live-air-heatmap-end{color:var(--muted);font-size:var(--vl-meta-size);font-weight:700;letter-spacing:.02em}
        .vl-live-air-range{display:inline-flex;align-items:center;gap:6px;padding:0;border-radius:var(--pill-r);background:transparent}
        /* The 44px tap floor (--tap-min) on the AQI/PM2.5 switch, the forecast scroll arrows and
           the health-profile pager - at every width, because the steering file's 44x44 applies to
           mouse and pen as well as touch, and tools/browser/devicecheck.js asserts it on Nano Climate's
           live app at all 21 postures. These were 32px (measured on the live page, 2026-10-25). */
        .vl-live-air-range button{min-height:var(--tap-min);padding:0 10px;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;color:var(--green);font-size:var(--vl-meta-size);font-weight:700;line-height:1;white-space:nowrap} .vl-live-air-range :global(button[data-wcs="components-vayuloklive"]){min-height:var(--tap-min);padding:0 10px;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;color:var(--green);font-size:var(--vl-meta-size);font-weight:700;line-height:1;white-space:nowrap}
        .vl-live-air-range button.is-active{border-color:var(--lime);background:var(--lime);color:var(--green)} .vl-live-air-range :global(button[data-wcs="components-vayuloklive"].is-active){border-color:var(--lime);background:var(--lime);color:var(--green)}
        .vl-live-air-range button:hover{border-color:var(--lime);background:var(--vl-hover-bg);color:var(--green)} .vl-live-air-range :global(button[data-wcs="components-vayuloklive"]:hover){border-color:var(--lime);background:var(--vl-hover-bg);color:var(--green)}
        .vl-live-air-forecast-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:var(--vl-heading-gap);flex-wrap:wrap}
        .vl-live-air-forecast-head-actions{display:flex;min-width:0;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
        .vl-live-air-scroll-nav{display:inline-flex;align-items:center;gap:4px}
        .vl-live-air-scroll-btn{display:inline-flex;width:var(--tap-min);height:var(--tap-min);align-items:center;justify-content:center;padding:0;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;color:var(--green)}
        .vl-live-air-scroll-btn:hover{border-color:var(--lime);background:var(--vl-hover-bg);box-shadow:var(--vl-hover-shadow)}
        .vl-live-air-scroll-btn svg{width:16px;height:16px;fill:currentColor}
        .vl-live-air-forecast-strip{display:flex;gap:8px;overflow-x:auto;padding:0 0 8px;scroll-snap-type:x proximity;scrollbar-width:thin;overscroll-behavior-x:contain;touch-action:pan-x;-webkit-overflow-scrolling:touch}
        .vl-live-air-forecast-strip::-webkit-scrollbar{height:6px}
        .vl-live-air-forecast-card{display:flex;flex:0 0 clamp(142px,42vw,168px);width:clamp(142px,42vw,168px);min-width:142px;scroll-snap-align:start;flex-direction:column;align-items:flex-start;gap:4px;padding:10px 12px;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);background:#fff;color:var(--body);text-align:start;touch-action:manipulation}
        .vl-live-air-forecast-card:hover{border-color:var(--lime);background:var(--vl-hover-bg)}
        .vl-live-air-forecast-card.is-active{border-color:var(--lime);background:var(--lime);color:var(--green)}
        .vl-live-air-forecast-card.is-active span,.vl-live-air-forecast-card.is-active strong,.vl-live-air-forecast-card.is-active small{color:var(--green)}
        .vl-live-air-forecast-card.is-skeleton{min-height:62px;background:linear-gradient(90deg,rgba(209,244,112,.12) 25%,rgba(209,244,112,.32) 37%,rgba(209,244,112,.12) 63%);background-size:400% 100%;border-color:var(--hair);animation:vl-live-shimmer 1.4s ease infinite}
        @media(prefers-reduced-motion:reduce){.vl-live-mobile-mode-indicator{transition:none}.vl-live-air-forecast-card.is-skeleton{animation:none}}
        @keyframes vl-live-shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}
        .vl-live-air-forecast-card span{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600;line-height:1.4;white-space:normal}
        .vl-live-air-forecast-card strong{color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.35;letter-spacing:-.18px}
        .vl-live-air-forecast-card small{color:var(--status);font-size:var(--vl-meta-size);font-weight:600;line-height:1.4}
        .vl-live-air-forecast-detail{display:flex;flex-wrap:nowrap;gap:8px;margin-top:10px;padding:2px 0 8px;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:thin;overscroll-behavior-x:contain;touch-action:pan-x;-webkit-overflow-scrolling:touch;color:var(--muted);font-size:var(--vl-meta-size);font-weight:400;line-height:1.4}
        .vl-live-air-forecast-detail>span{display:inline-flex;flex:0 0 auto;min-height:36px;align-items:center;gap:4px;padding:0 11px;border:1px solid rgba(209,244,112,.72);border-radius:var(--pill-r);background:var(--lime-tint);white-space:nowrap;scroll-snap-align:start}
        .vl-live-air-forecast-detail strong{color:var(--green);font-weight:600}
        .vl-live-air-history-detail::-webkit-scrollbar{height:6px}
        .vl-live-air-history-detail>.vl-live-air-history-pollutant{display:inline-flex}

        /* ── WEATHER TAB ─────────────────────────────────────────────────────────
           Reuses the Air panel's section headings, range pills and forecast strip/detail; these
           rules add only the pieces specific to Weather (the current hero, the metric grid, the
           10-day rows, the history strip, the alerts block). Same tokens, no red. */
        .vl-live-section{min-width:0}
        .vl-live-section + .vl-live-section{margin-top:24px;padding-top:16px;border-top:1px solid rgba(128,128,128,.25)}
        .vl-live-section-title{margin:0 0 12px;font-size:var(--vl-meta-size);font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.7;overflow-wrap:anywhere}
        .vl-live-wx-grid{display:grid;grid-template-columns:1fr 1fr;gap:1px;margin:0 0 var(--vl-section-gap);padding:0;list-style:none;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);overflow:hidden;background:var(--hair)}
        .vl-live-wx-grid-item{display:flex;align-items:baseline;justify-content:space-between;gap:var(--vl-content-gap);padding:14px;background:#fff;transition:background-color .14s ease}
        .vl-live-wx-grid-k{min-width:0;color:var(--body);font-size:var(--vl-data-size);font-weight:700;line-height:1.35;letter-spacing:-.18px}
        .vl-live-wx-grid-v{color:var(--muted);font-size:var(--vl-data-size);font-weight:600;line-height:1.35;letter-spacing:-.1px;font-variant-numeric:tabular-nums;text-align:end}
        .vl-live-wx-grid-item:last-child:nth-child(odd){grid-column:1/-1}
        .vl-live-wx-daily{margin-top:var(--vl-section-gap)}
        .vl-live-wx-daily-list{margin:var(--vl-heading-gap) 0 0;padding:0;list-style:none}
        .vl-live-wx-daily-row{display:grid;grid-template-columns:68px 30px minmax(0,1fr) auto auto;align-items:center;gap:10px;width:100%;min-height:48px;padding:12px 14px;border:0;border-top:1px solid var(--hair);border-inline-start:2px solid transparent;border-radius:0;background:#fff;color:var(--body);text-align:start;cursor:pointer;transition:background-color .14s ease,border-color .14s ease}
        .vl-live-wx-daily-list li:first-child .vl-live-wx-daily-row{border-top:0}
        .vl-live-wx-daily-row:hover{background:var(--vl-hover-bg);border-inline-start-color:var(--lime)}
        .vl-live-wx-daily-row.is-active{background:var(--vl-active-bg);border-inline-start-color:var(--lime);color:var(--green)}
        .vl-live-wx-daily-day{color:var(--body);font-size:var(--vl-data-size);font-weight:700;line-height:1.35;letter-spacing:-.18px}
        .vl-live-wx-daily-icon,.vl-live-wx-daily-icon-spacer{display:block;width:28px;height:28px;object-fit:contain}
        .vl-live-wx-daily-cond{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:var(--vl-compact-copy-size);font-weight:600;line-height:1.4}
        .vl-live-wx-daily-temp{color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.35;letter-spacing:-.2px;font-variant-numeric:tabular-nums}
        .vl-live-wx-daily-rain{color:var(--status);font-size:var(--vl-meta-size);font-weight:600;line-height:1.4}
        .vl-live-wx-history{margin-top:var(--vl-section-gap)}
        .vl-live-wx-history .vl-live-air-forecast-head{display:block;margin-bottom:8px}
        .vl-live-wx-history .vl-live-air-forecast-title{white-space:nowrap}
        .vl-live-wx-history .vl-live-air-range{
          display:flex;gap:6px;width:100%;max-width:100%;margin-top:8px;padding:0;
          overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;scrollbar-width:thin;
          -webkit-overflow-scrolling:touch;overscroll-behavior-inline:contain;
          touch-action:pan-x;border-radius:var(--pill-r);background:transparent;
        }
        .vl-live-wx-history .vl-live-air-range::-webkit-scrollbar{height:6px}
        .vl-live-wx-history .vl-live-air-range button{
          position:relative;flex:0 0 auto;min-width:max-content;min-height:var(--tap-min);
          padding:0 10px;scroll-snap-align:center;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;
          color:var(--green);font-size:var(--vl-meta-size);font-weight:700;white-space:nowrap;
        } .vl-live-wx-history .vl-live-air-range :global(button[data-wcs="components-vayuloklive"]){
          position:relative;flex:0 0 auto;min-width:max-content;min-height:var(--tap-min);
          padding:0 10px;scroll-snap-align:center;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;
          color:var(--green);font-size:var(--vl-meta-size);font-weight:700;white-space:nowrap;
        }
        .vl-live-wx-history .vl-live-air-range button:hover{border-color:var(--lime);background:var(--vl-hover-bg);color:var(--green)} .vl-live-wx-history .vl-live-air-range :global(button[data-wcs="components-vayuloklive"]:hover){border-color:var(--lime);background:var(--vl-hover-bg);color:var(--green)}
        .vl-live-wx-history .vl-live-air-range button.is-active{border-color:var(--lime);background:var(--lime);color:var(--green)} .vl-live-wx-history .vl-live-air-range :global(button[data-wcs="components-vayuloklive"].is-active){border-color:var(--lime);background:var(--lime);color:var(--green)}
        .vl-live-wx-hist-strip{display:flex;gap:8px;margin:8px 0 0;padding:0 0 8px;overflow-x:auto;list-style:none;scrollbar-width:thin;overscroll-behavior-x:contain;touch-action:pan-x}
        .vl-live-wx-hist-strip::-webkit-scrollbar{height:6px}
        .vl-live-wx-hist-slot{flex:0 0 clamp(142px,42vw,168px)}
        .vl-live-wx-hist-item{display:flex;width:100%;min-height:86px;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;padding:10px 12px;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);background:#fff;text-align:start}
        .vl-live-wx-hist-item:hover{border-color:var(--lime);background:var(--vl-hover-bg)}
        .vl-live-wx-hist-item.is-active{border-color:var(--lime);background:var(--lime);color:var(--green)}
        .vl-live-wx-hist-item.is-active .vl-live-wx-hist-t,.vl-live-wx-hist-item.is-active .vl-live-wx-hist-v{color:var(--green)}
        .vl-live-wx-hist-t{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600;line-height:1.4;white-space:nowrap}
        .vl-live-wx-hist-v{color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.35;letter-spacing:-.2px;font-variant-numeric:tabular-nums}
        .vl-live-wx-alerts{margin-top:var(--vl-section-gap)}
        .vl-live-wx-alert{display:flex;flex-direction:column;gap:3px;margin-top:var(--vl-heading-gap);padding:12px 14px;border:1px solid var(--hair);border-inline-start:3px solid var(--lime);border-radius:var(--radius-lg,12px);background:#fff}
        .vl-live-wx-alert.sev-extreme,.vl-live-wx-alert.sev-severe{border-inline-start-color:#c98a2e;background:var(--lime-tint)}
        .vl-live-wx-alert.sev-moderate{border-inline-start-color:#e8c547}
        .vl-live-wx-alert strong{color:var(--heading);font-size:var(--vl-data-size);font-weight:700;line-height:1.35;letter-spacing:-.18px}
        .vl-live-wx-alert-meta{color:var(--status);font-size:var(--vl-meta-size);font-weight:700;line-height:1.4;letter-spacing:.02em;text-transform:uppercase}
        .vl-live-wx-alert-area{color:var(--muted);font-size:var(--vl-compact-copy-size);font-weight:600;line-height:1.4}
        .vl-live-wx-alert p{margin:2px 0 0;color:var(--body);font-size:var(--vl-compact-copy-size);font-weight:400;line-height:1.5}
        .vl-live-wx-alert-src{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600;line-height:1.4}
        .vl-live-wx-alert-event,.vl-live-wx-alert-time{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600;line-height:1.4}
        .vl-live-wx-alert-src a{color:var(--green);font-weight:700;text-decoration:underline;text-underline-offset:2px}
        .vl-live-wx-alert-map-btn{align-self:flex-start;min-height:var(--tap-min);margin-top:6px;padding:7px 12px;border:1px solid var(--green);border-radius:var(--pill-r);background:#fff;color:var(--green);font:inherit;font-size:var(--vl-control-size);font-weight:var(--vl-control-weight);cursor:pointer}
        .vl-live-wx-alert-map-btn:hover,.vl-live-wx-alert-map-btn[aria-pressed="true"]{background:var(--lime-tint)}
        .vl-live-wx-daily-expand{padding:10px 14px 14px;border-top:1px solid var(--hair);background:#fff}
        .vl-live-wx-period-toggle{width:max-content;margin:0 0 10px}
        .vl-live-wx-period-summary{display:flex;align-items:center;gap:8px;margin-bottom:8px}
        .vl-live-wx-period-summary img{width:34px;height:34px;object-fit:contain}
        .vl-live-wx-hour-icon{width:28px;height:28px;object-fit:contain}
        .vl-live-wx-period-summary strong{font-size:var(--vl-data-size);font-weight:700;line-height:1.35}
        .vl-live-wx-freshness{margin-top:8px}

        /* ── HEALTH RECOMMENDATIONS ──────────────────────────────────────────────
           Profiles are one touch/keyboard scroll rail using the same small pill language as
           Nano Climate's other selectors. Advisory copy stays regular and muted so it does not compete with live data. */
        .vl-live-air-history-pollutant{display:inline-flex;align-items:center;gap:4px}
        .vl-live-air-health-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:var(--vl-heading-gap)}
        .vl-live-air-health-head-nav{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto}
        .vl-live-air-health-rail-shell{display:block}
        .vl-live-air-health-page{display:inline-flex;width:var(--tap-min);height:var(--tap-min);align-items:center;justify-content:center;padding:0;border:1px solid var(--lime);border-radius:50%;background:var(--lime-tint);color:var(--green)}
        .vl-live-air-health-page:hover:not(:disabled){border-color:var(--lime);background:var(--vl-hover-bg);box-shadow:var(--vl-hover-shadow)}
        .vl-live-air-health-page:disabled{opacity:.42;cursor:default}
        .vl-live-air-health-page svg{width:18px;height:18px;fill:currentColor}
        .vl-live-air-health-tabs{display:flex;align-items:center;gap:8px;overflow-x:auto;padding:0 0 8px;scroll-snap-type:x proximity;scrollbar-width:thin;white-space:nowrap;overscroll-behavior-x:contain;touch-action:pan-x}
        .vl-live-air-health-tabs::-webkit-scrollbar{height:6px}
        .vl-live-air-health-tab{display:inline-flex;flex:0 0 48px;width:48px;height:48px;min-height:48px;align-items:center;justify-content:center;padding:0;border:1px solid var(--lime);border-radius:50%;background:var(--lime-tint);color:var(--green);line-height:1;scroll-snap-align:start;transition:background-color .2s,border-color .2s}
        .vl-live-air-health-tab:hover{border-color:var(--lime);background:var(--vl-hover-bg);color:var(--green);box-shadow:var(--vl-hover-shadow)}
        .vl-live-air-health-tab.is-active{border-color:var(--lime);background:var(--lime);color:var(--green);box-shadow:none}
        .vl-live-air-health-icon-wrap{display:flex;align-items:center;justify-content:center;flex:0 0 24px;width:24px;height:24px;border:0;border-radius:inherit;background:transparent;color:inherit}
        .vl-live-air-health-icon{width:24px;height:24px;fill:currentColor}
        .vl-live-air-health-tooltip{position:absolute;z-index:4;inset-inline-start:50%;bottom:calc(100% + 7px);max-width:180px;transform:translateX(-50%) translateY(3px);padding:5px 8px;border:1px solid var(--lime);border-radius:var(--radius-md,10px);background:var(--vl-surface);color:var(--green);font-size:var(--vl-meta-size);font-weight:600;line-height:1.3;white-space:normal;opacity:0;pointer-events:none;transition:opacity .14s ease,transform .14s ease}
        .vl-live-air-health-tab{position:relative}
        :global(.vl-ui-icon-action:hover) .vl-live-air-health-tooltip,:global(.vl-ui-icon-action:focus-visible) .vl-live-air-health-tooltip{opacity:1;transform:translateX(-50%) translateY(0)}
        .vl-live-air-health-panel{margin-top:var(--vl-content-gap);padding-top:var(--vl-content-gap);border-top:1px solid var(--hair)}
        .vl-live-air-health-persona{display:block;margin:0 0 6px;color:var(--heading);font-size:var(--vl-data-size);font-weight:600;line-height:1.35;letter-spacing:-.1px}
        .vl-live-air-health-text{margin:0;color:var(--muted);font-size:var(--vl-subtext-size);font-weight:400;line-height:1.5;letter-spacing:0}

        /* ── HOURLY HISTORY (inline-SVG AQI chart) ──────────────────────────────────
           Line + area stroked from the no-red ramp via the sev-mapped class; the pinned
           bubble shows the current AQI number so meaning never rests on colour alone. */
        .vl-live-air-history-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:var(--vl-heading-gap)}
        .vl-live-air-history-head-meta{display:flex;align-items:center;gap:8px}
        .vl-live-air-history-stamp{display:flex;width:fit-content;align-items:center;gap:6px;margin:10px auto 0;padding:6px 12px;border-radius:var(--pill-r);background:var(--lime-tint);color:var(--green);font-size:var(--vl-meta-size);font-weight:700;line-height:1.4;letter-spacing:0;white-space:nowrap}
        .vl-live-air-history-stamp-icon{flex:0 0 15px;width:15px;height:15px;fill:var(--green)}
        .vl-live-air-history-empty{margin:0;color:var(--muted);font-size:var(--vl-subtext-size);font-weight:600;line-height:1.4}
        .vl-live-air-history-chart{position:relative;margin-top:0;touch-action:pan-y;cursor:crosshair}
        .vl-live-air-history-svg{display:block;width:100%;height:120px}
        .vl-live-air-history-grid{stroke:var(--hair);stroke-width:1;stroke-dasharray:2 3}
        .vl-live-air-history-day{fill:var(--muted);font-size:var(--vl-meta-size);font-weight:600}
        .vl-live-air-history-leader{stroke:var(--muted);stroke-width:1;stroke-dasharray:2 2}
        .vl-live-air-history-line{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
        .vl-live-air-history-area{fill:currentColor;opacity:.12;stroke:none}
        .vl-live-air-history-dot{stroke:#fff;stroke-width:2}
        .vl-live-air-history-inspect-line{stroke:rgba(26,26,26,.42);stroke-width:1;stroke-dasharray:2 2}
        .vl-live-air-history-inspect-dot{fill:var(--lime);stroke:var(--green);stroke-width:2}
        /* The chart colour walks the no-red ramp from the current point's severity. */
        .vl-live-air-sev-good .vl-live-air-history-line,.vl-live-air-sev-good .vl-live-air-history-dot{stroke:#1a1a1a}
        .vl-live-air-sev-good .vl-live-air-history-area{color:#1a1a1a}
        .vl-live-air-sev-sat .vl-live-air-history-line,.vl-live-air-sev-sat .vl-live-air-history-dot{stroke:#3da35a}
        .vl-live-air-sev-sat .vl-live-air-history-area{color:#3da35a}
        .vl-live-air-sev-mod .vl-live-air-history-line,.vl-live-air-sev-mod .vl-live-air-history-dot{stroke:#d1f470}
        .vl-live-air-sev-mod .vl-live-air-history-area{color:#d1f470}
        .vl-live-air-sev-poor .vl-live-air-history-line,.vl-live-air-sev-poor .vl-live-air-history-dot{stroke:#e8c547}
        .vl-live-air-sev-poor .vl-live-air-history-area{color:#e8c547}
        .vl-live-air-sev-worst .vl-live-air-history-line,.vl-live-air-sev-worst .vl-live-air-history-dot{stroke:#c98a2e}
        .vl-live-air-sev-worst .vl-live-air-history-area{color:#c98a2e}

        /* A dedicated map column preserves a real, uncropped Google Maps viewport.
           Sticky map layers align in the trailing column while the leading Air/Weather card determines
           document height and scrolls naturally with the page. Resizing reframes India. */
        .vl-live-map-shell{
          --vl-map-height:clamp(500px,calc(100svh - 112px),820px);
          position:relative;display:grid;grid-template-columns:minmax(320px,416px) minmax(0,1fr);
          column-gap:20px;grid-template-rows:auto;height:auto;
          min-height:var(--vl-map-height);max-height:none;overflow:visible;
          border-radius:var(--panel-r);background:transparent;
          isolation:isolate
        }
        .vl-live-map-canvas,.vl-live-map-placeholder{position:sticky;top:80px;grid-area:1/2;align-self:start;width:100%;height:var(--vl-map-height);border-radius:var(--panel-r);overflow:hidden}
        .vl-live-map-canvas{opacity:0;background:#fff}
        .vl-live-map-canvas.is-ready{opacity:1}
        .vl-live-weather-visual{position:sticky;top:80px;grid-area:1/2;align-self:start;height:var(--vl-map-height);z-index:5;overflow:hidden;clip-path:inset(0 0 48px 0 round var(--panel-r));border-radius:var(--panel-r);pointer-events:none}
        .vl-live-sky-wash{position:absolute;inset:0;opacity:var(--vl-sky-opacity)}
        .vl-live-weather-visual.is-day .vl-live-sky-wash{background:linear-gradient(180deg,rgba(93,173,226,.64),rgba(187,224,247,.34) 58%,rgba(255,255,255,.06))}
        .vl-live-weather-visual.is-night .vl-live-sky-wash{background:linear-gradient(180deg,rgba(17,32,61,.75),rgba(45,66,96,.46) 60%,rgba(255,255,255,.04))}
        .vl-live-weather-visual.is-cloudy .vl-live-sky-wash{background:linear-gradient(180deg,rgba(116,139,158,.58),rgba(205,216,222,.32) 62%,rgba(255,255,255,.08))}
        .vl-live-weather-visual.is-rainy .vl-live-sky-wash{background:linear-gradient(180deg,rgba(75,99,124,.66),rgba(150,170,184,.36) 62%,rgba(219,234,242,.10))}
        .vl-live-cloud-field{position:absolute;inset:-8%;opacity:var(--vl-cloud-opacity);filter:blur(11px);animation:vl-live-cloud-drift 22s ease-in-out infinite alternate}
        .vl-live-cloud-field i{position:absolute;display:block;border-radius:50%;background:radial-gradient(ellipse at center,rgba(255,255,255,.80),rgba(244,248,250,.50) 48%,rgba(224,232,236,0) 74%)}
        .vl-live-cloud-field i:nth-child(1){width:42%;height:28%;left:-4%;top:8%}.vl-live-cloud-field i:nth-child(2){width:48%;height:32%;right:-8%;top:18%}
        .vl-live-cloud-field i:nth-child(3){width:38%;height:26%;left:24%;top:44%}.vl-live-cloud-field i:nth-child(4){width:44%;height:30%;right:4%;bottom:0}
        @keyframes vl-live-cloud-drift{from{transform:translate3d(-2%,0,0)}to{transform:translate3d(3%,1.5%,0)}}
        .vl-live-map-placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:24px;text-align:center;z-index:0;background:var(--lime-tint);color:var(--green)}
        .vl-live-map-placeholder strong{font-size:var(--vl-subtext-size);letter-spacing:0}
        .vl-live-map-placeholder span{font-size:var(--vl-meta-size);color:var(--muted)}
        .vl-live-map-placeholder p{margin:4px 0 0;font-size:var(--vl-meta-size);color:var(--status)}

        .vl-live-wn3-outlook{display:flex;flex-direction:column;gap:12px;margin-top:var(--vl-section-gap);padding:18px;border:1px solid var(--hair);border-radius:var(--panel-r);background:var(--lime-tint)}
        .vl-live-wn3-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
        .vl-live-wn3-head h2{margin:0;color:var(--heading);font-size:var(--vl-card-heading-size);font-weight:700;line-height:1.35;letter-spacing:-.2px}
        .vl-live-wn3-head>span{color:var(--green);font-size:var(--vl-meta-size);font-weight:700}
        .vl-live-wn3-intro,.vl-live-wn3-provenance{margin:0;color:var(--body);font-size:var(--vl-subtext-size);line-height:1.5}
        .vl-live-wn3-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0;padding:0;list-style:none}
        .vl-live-wn3-metrics li{display:flex;min-width:0;flex-direction:column;gap:5px;padding:12px;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);background:#fff}
        .vl-live-wn3-metrics li>span{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600;line-height:1.4}
        .vl-live-wn3-metrics li>strong{color:var(--heading);font-size:var(--vl-data-size);font-weight:700;font-variant-numeric:tabular-nums}
        .vl-live-wn3-metrics li>small{color:var(--muted);font-size:var(--vl-meta-size)}
        .vl-live-wn3-provenance a{color:var(--green);text-decoration:underline;text-underline-offset:3px}
        .vl-live-wn3-provenance a:focus-visible{outline:2px solid var(--green);outline-offset:3px}
        @media(max-width:767px){.vl-live-wn3-outlook{padding:14px}.vl-live-wn3-metrics{grid-template-columns:1fr}.vl-live-wn3-metrics li{gap:3px}}
        .vl-live-map-retry{margin-top:10px}
        .vl-live-map-fallback{position:sticky;top:80px;grid-area:1/2;align-self:start;height:var(--vl-map-height);display:grid;place-items:center;z-index:0;border-radius:var(--panel-r);background:var(--lime-tint);color:var(--green);font-size:var(--vl-subtext-size)}
        .vl-live-map-loading-dot{width:9px;height:9px;border-radius:50%;background:rgba(26,26,26,.28);animation:vl-live-map-pulse 1.15s ease-in-out infinite alternate}
        @keyframes vl-live-map-pulse{to{opacity:.35;transform:scale(.72)}}
        .vl-live-map-fallback button{min-height:var(--tap-min);margin-inline-start:8px;border:1px solid var(--green);border-radius:var(--pill-r);background:#fff;color:var(--green);padding:7px 11px} .vl-live-map-fallback :global(button[data-wcs="components-vayuloklive"]){min-height:var(--tap-min);margin-inline-start:8px;border:1px solid var(--green);border-radius:var(--pill-r);background:#fff;color:var(--green);padding:7px 11px}
        /* DESTINATION SEARCH is a separate page section ABOVE the map shell. Its outer
           wrapper is deliberately invisible: the only visible field chrome is the same
           bottom hairline used by Header .nav-search and ProductBlogPanel .pbp-search. */
        .vl-live-map-search{position:relative;z-index:30;width:min(760px,calc(100% - 48px));margin:14px auto 20px;padding:0;background:transparent;border:0;border-radius:0;box-shadow:none}
        .vl-live-search{position:relative}
        /* Match Header's compact search and opt into public-interactions.css for
           the same normal-flow clear/microphone controls and narrow-width wrapping.
           The modeless place results remain independent of the Air/Weather tabs. */
        .vl-live-search-field{position:relative;margin:0}
        .vl-live-search-field input{width:100%;margin:0;min-height:var(--public-search-compact-height);box-sizing:border-box;border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);background:transparent;padding-block:0;padding-inline:10px var(--public-search-end-padding,44px);font-size:var(--public-mobile-form-font-size);font-weight:400;line-height:1.3;color:var(--public-body);font-family:inherit;outline:none;transition:border-color .2s,box-shadow .2s}
        .vl-live-search-field input:not(:placeholder-shown){padding-inline-end:90px;padding-inline-end:var(--public-search-end-padding,90px)}
        .vl-live-search-field input::placeholder{color:var(--public-muted)}
        .vl-live-search-field input::-webkit-search-cancel-button,.vl-live-search-field input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .vl-live-search-field input::-ms-clear{display:none;width:0;height:0}
        /* Hover, focus, forced-colors and reduced motion are owned by the shared search contract. */
        .vl-live-search-results{position:absolute;top:calc(100% + 8px);inset-inline:0;z-index:31;margin:0;padding:6px;list-style:none;border:1px solid var(--hair);border-radius:var(--panel-r);background:#fff;box-shadow:none}
        /* RESULT ROWS: clear hover + keyboard-selected states with a soft lime background and a
           smooth 140ms transition. A small location glyph leads each row, matching the air card's
           icon idiom; no heavy shadow, no oversized card. */
        .vl-live-search-results li{display:flex;align-items:flex-start;gap:9px;padding:10px 12px;border-radius:var(--radius-md,10px);cursor:pointer;transition:background-color .14s ease}
        .vl-live-search-results li:hover{background:var(--public-hover-surface)}
        .vl-live-search-results li[aria-selected="true"]{background:var(--public-brand-lime)}
        .vl-live-search-results li[aria-selected="true"]{box-shadow:inset 2px 0 0 var(--lime)}
        .vl-live-search-result-icon{flex:0 0 16px;width:16px;height:16px;margin-top:2px;fill:var(--green);opacity:.72}
        .vl-live-search-result-text{min-width:0}
        .vl-live-search-results strong,.vl-live-search-results span{display:block}
        .vl-live-search-results strong{font-size:var(--vl-data-size);font-weight:700;color:var(--heading);letter-spacing:-.18px}
        .vl-live-search-results span{margin-top:3px;font-size:var(--vl-subtext-size);color:var(--muted)}
        .vl-live-search-status{margin:8px 2px 0;font-size:var(--vl-meta-size);color:var(--muted)}
        /* Phones and tablets: the first grid track is the WHOLE India map and the
           second grid track contains the details. No clipping, negative margins
           or fake top-padding to simulate a map. */
        @media(max-width:1050px){
          .vl-live-map-shell{--vl-map-height:clamp(460px,77vw,720px);grid-template-columns:minmax(0,1fr);column-gap:0;grid-template-rows:var(--vl-map-height) auto;min-height:0;padding:0}
          .vl-live-map-canvas,.vl-live-map-placeholder,.vl-live-weather-visual,.vl-live-map-fallback{position:absolute;inset:0 0 auto;top:0;grid-area:1/1}
          .vl-live-air-card-wrap{grid-area:2/1;align-self:auto;justify-self:auto;width:100%;max-width:100%;max-height:none;overflow:visible;margin:16px 0 12px}
          .vl-live-mobile-snapshot{display:none}
        }
        /* A browser that exposes physical viewport segments is telling us part of the viewport
           may be occluded by a hinge. Keep the live Nano Climate application wholly inside one pane,
           matching the migrated hero. Physical margin-left/right is intentional here because
           viewport-segment-* itself describes physical screen geometry, not document direction. */
        @media(horizontal-viewport-segments:2){
          .vl-live-shell{
            width:env(viewport-segment-width 0 0);
            max-width:env(viewport-segment-width 0 0);
            margin-left:env(viewport-segment-left 0 0);
            margin-right:auto;
            box-sizing:border-box;
          }
          :global([dir='rtl']) .vl-live-shell{
            width:env(viewport-segment-width 1 0);
            max-width:env(viewport-segment-width 1 0);
            margin-left:env(viewport-segment-left 1 0);
            margin-right:0;
          }
        }
        /* Overflow safety: grid/flex children may shrink and long labels wrap instead of spilling. */
        .vl-live-wn3-outlook,.vl-live-wn3-metrics li,.vl-live-wx-grid-item,.vl-live-wx-grid-k,.vl-live-wx-grid-v,.vl-live-wx-alert-src{min-width:0;max-width:100%;overflow-wrap:break-word}
        .vl-live-wn3-metrics li>span,.vl-live-wn3-metrics li>small{min-width:0;overflow-wrap:break-word}
        /* Keep a value and its unit together; only free text wraps. */
        .vl-live-wn3-metrics li>strong,.vl-live-wx-grid-v,.vl-live-wx-daily-temp,.vl-live-daily-temps,.vl-live-open-metrics dd,.vl-live-time-difference>strong,.vl-timeline-detail li strong{min-width:0;white-space:nowrap;overflow-wrap:normal}
        /* Overflow safety for Forecast, History, 10-day strip, Day/Night, World time and Currency. */
        .vl-live-air-forecast,.vl-live-wx-history,.vl-live-wx-daily,.vl-live-selected-day,.vl-live-day-periods,.vl-live-tools,.vl-live-tools-layout,.vl-live-tools-left,.vl-live-tools-right,.vl-live-tool-panel,.vl-live-world-pair,.vl-live-world-place,.vl-live-world-datetime,.vl-live-fx-pair,.vl-live-fx-picker,.vl-live-fx-result,.vl-live-time-difference,.vl-live-time-city,.vl-live-time-date,.vl-live-reading-note,.vl-live-loading-space,.vl-live-section-title,.vl-live-air-range,.vl-live-wx-daily-list,.vl-live-wx-daily-list>li{min-width:0;max-width:100%}
        .vl-live-tools-layout{grid-template-columns:minmax(0,1fr)}
        @media(min-width:1024px){.vl-live-tools-layout{grid-template-columns:repeat(auto-fit,minmax(0,1fr))}}
        .vl-live-world-place>strong,.vl-live-world-place>b{max-width:100%;min-width:0}
        .vl-live-reading-note,.vl-live-loading-space,.vl-live-time-city,.vl-live-time-date,.vl-live-fx-result>small,.vl-live-fx-result>span,.vl-live-selected-day>h3,.vl-live-wx-daily-day{overflow-wrap:break-word}
        .vl-live-fx-result>strong{min-width:0;overflow-wrap:break-word}
        .vl-live-daily-temps{flex-wrap:wrap}
        .vl-live-wx-daily-row{grid-template-columns:minmax(0,68px) 30px minmax(0,1fr) auto auto}
        .vl-live-day-periods{grid-template-columns:repeat(2,minmax(0,1fr))}
        @media(max-width:700px){.vl-live-world-pair{grid-template-columns:minmax(0,1fr)}.vl-live-day-periods{grid-template-columns:minmax(0,1fr)}.vl-live-wx-daily-list>li{flex-basis:min(89%,320px)}}
        /* Suggestion 3: 24-hour highlights become one scrollable strip on narrow screens. */
        @media(max-width:700px){.vl-live-wn3-metrics{display:flex;gap:8px;overflow-x:auto;padding-bottom:8px;scroll-snap-type:x proximity;scrollbar-width:thin;overscroll-behavior-x:contain}.vl-live-wn3-metrics li{flex:0 0 min(78%,220px);scroll-snap-align:start}}
        /* Suggestion 4: tabular numerals for every reading. */
        .vl-live-wx-grid-v,.vl-live-wx-daily-temp,.vl-live-open-metrics dd,.vl-live-world-place>b,.vl-live-fx-result>strong{font-variant-numeric:tabular-nums}
        @media(max-width:700px){
          .vl-live-wn3-metrics{grid-template-columns:minmax(0,1fr)}
          .vl-live{--vl-hero-size:var(--public-mobile-hero-size);--vl-card-heading-size:var(--public-mobile-card-size);--vl-metric-size:var(--public-mobile-section-size);--vl-meta-size:var(--public-meta-size);--vl-compact-copy-size:var(--vl-subtext-size)}

          .vl-live-shell{padding:0 max(var(--public-mobile-page-gutter),var(--safe-right)) max(var(--public-mobile-section-gap),var(--safe-bottom)) max(var(--public-mobile-page-gutter),var(--safe-left))}
          .vl-live-map-shell{--vl-map-height:clamp(440px,112vw,640px);min-height:0;max-height:none;padding:0;background:transparent;contain:layout}
          .vl-live-map-search{width:calc(100% - 20px);margin:10px auto 16px;padding:0}
          .vl-live-mobile-snapshot{
            display:block;position:absolute;z-index:13;inset-inline:20px;top:94px;
            padding:14px;border:1px solid var(--hair);border-radius:var(--panel-r);
            background:rgba(255,255,255,.96);backdrop-filter:blur(8px);
            box-shadow:0 8px 20px rgba(26,26,26,.08)
          }
          .vl-live-mobile-snapshot-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
          .vl-live-mobile-snapshot-head>span{display:flex;min-width:0;flex-direction:column;gap:2px}
          .vl-live-mobile-snapshot-head strong{overflow:hidden;color:var(--heading);font-size:var(--vl-data-size);font-weight:700;text-overflow:ellipsis;white-space:nowrap}
          .vl-live-mobile-snapshot-head small{color:var(--muted);font-size:var(--vl-meta-size);font-weight:600}
          /* Air / Weather is a segmented MODE control, not two unexplained icon buttons.
             Keep both labels visible so the state is immediately understandable without relying
             on icon recognition or hover tooltips. The outer rail stays neutral; colour belongs
             to the selected segment only. */
          .vl-live-mobile-mode{
            position:relative;display:grid;flex:0 0 auto;grid-template-columns:1fr 1fr;gap:3px;
            width:116px;padding:3px;border:1px solid var(--hair);border-radius:var(--pill-r);
            background:rgba(255,255,255,.96);box-shadow:0 1px 3px rgba(26,26,26,.08)
          }
          .vl-live-mobile-mode-indicator{
            position:absolute;z-index:0;inset-block:3px;inset-inline-start:3px;width:calc(50% - 5px);
            border:1px solid rgba(26,26,26,.32);border-radius:var(--pill-r);background:var(--lime);
            box-shadow:0 1px 4px rgba(26,26,26,.12);pointer-events:none;box-sizing:border-box;
            transform:translateX(0);
            transition:transform .22s cubic-bezier(.16,1,.3,1),background-color .18s ease,border-color .18s ease
          }
          .vl-live-mobile-mode.is-weather .vl-live-mobile-mode-indicator{
            transform:translateX(calc(100% + 4px));background:#e8f5ff;border-color:#b9d9e8
          } :global([data-wcs="components-vayuloklive"].vl-live-mobile-mode.is-weather) .vl-live-mobile-mode-indicator{
            transform:translateX(calc(100% + 4px));background:#e8f5ff;border-color:#b9d9e8
          }
          .vl-live-mobile-mode button{
            position:relative;z-index:1;display:grid;place-items:center;
            min-width:var(--tap-min);min-height:var(--tap-min);padding:0;border:0;border-radius:var(--pill-r);
            background:transparent;color:#728079;cursor:pointer
          } .vl-live-mobile-mode :global(button[data-wcs="components-vayuloklive"]){
            position:relative;z-index:1;display:grid;place-items:center;
            min-width:var(--tap-min);min-height:var(--tap-min);padding:0;border:0;border-radius:var(--pill-r);
            background:transparent;color:#728079;cursor:pointer
          }
          .vl-live-mobile-mode button:hover{background:rgba(26,26,26,.035)} .vl-live-mobile-mode :global(button[data-wcs="components-vayuloklive"]:hover){background:rgba(26,26,26,.035)}
          .vl-live-mobile-mode .is-air[aria-pressed='true']{color:var(--green)} .vl-live-mobile-mode :global([data-wcs="components-vayuloklive"].is-air[aria-pressed='true']){color:var(--green)}
          .vl-live-mobile-mode .is-weather[aria-pressed='true']{color:#416f84} .vl-live-mobile-mode :global([data-wcs="components-vayuloklive"].is-weather[aria-pressed='true']){color:#416f84}
          .vl-live-mobile-mode button:focus-visible{outline:3px solid var(--green);outline-offset:2px} .vl-live-mobile-mode :global(button[data-wcs="components-vayuloklive"]:focus-visible){outline:3px solid var(--green);outline-offset:2px}
          .vl-live-mode-icon{
            width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;
            stroke-linecap:round;stroke-linejoin:round;pointer-events:none;
            transition:transform .18s ease
          }
          .vl-live-mobile-mode button[aria-pressed='true'] .vl-live-mode-icon{transform:scale(1.06)} .vl-live-mobile-mode :global(button[data-wcs="components-vayuloklive"][aria-pressed='true']) .vl-live-mode-icon{transform:scale(1.06)}
          @media(max-width:380px){
            .vl-live-mobile-mode{width:112px}
          }
          .vl-live-mobile-snapshot-body{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:14px;margin-top:12px;padding-top:12px;border-top:1px solid var(--hair)}
          .vl-live-mobile-primary{display:flex;min-width:74px;flex-direction:column}
          .vl-live-mobile-primary strong{color:var(--heading);font-size:var(--vl-metric-size);font-weight:var(--public-section-weight);line-height:1;letter-spacing:var(--public-section-tracking)}
          .vl-live-mobile-primary span{margin-top:4px;color:var(--muted);font-size:var(--vl-meta-size);font-weight:700}
          .vl-live-mobile-copy{display:flex;min-width:0;flex-direction:column;gap:3px;color:var(--body);font-size:var(--vl-subtext-size);line-height:1.4}
          .vl-live-mobile-copy>strong{color:var(--heading);font-size:var(--vl-data-size)}
          .vl-live-mobile-copy b{font-weight:750}
          .vl-live-mobile-copy small{margin-top:2px;color:var(--muted);font-size:var(--vl-meta-size)}
          .vl-live-mobile-empty{margin:12px 0 0;padding-top:12px;border-top:1px solid var(--hair);color:var(--muted);font-size:var(--vl-subtext-size)}
          /* Compact copy keeps the same Home/public role tokens on mobile; only the documented
             Home mobile card/metric rungs change above. There is no second phone-only type scale. */
          .vl-live-air-card-wrap{display:block;position:relative;z-index:12;width:100%;max-width:100%;min-width:0;margin:20px 0 56px;filter:none}
          .vl-live-air-card{width:100%;max-width:100%;min-width:0;padding:20px}
          .vl-live-air-panel{min-width:0;max-width:100%}
          .vl-live-air-gauge-row{
            position:relative;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto;
            align-items:center;row-gap:8px;min-width:0;max-width:100%;padding-inline:16px
          }
          .vl-live-air-aqi-spine{
            position:absolute;inset-inline-start:0;top:50%;width:4px;height:92px;min-height:92px;
            transform:translateY(-50%)
          }
          .vl-live-air-aqi-score{
            grid-column:1;grid-row:1;justify-self:center;min-width:0;
            flex-direction:row;align-items:baseline;gap:8px
          }
          .vl-live-air-aqi-unit{margin-top:0}
          .vl-live-air-gauge-meta{
            grid-column:1;grid-row:2;justify-self:stretch;min-width:0;max-width:100%;text-align:center
          }
          .vl-live-air-gauge-word{max-width:100%;font-size:var(--vl-card-heading-size);white-space:normal;overflow-wrap:anywhere;word-break:normal;text-align:center}
          .vl-live-air-summary-meta{min-width:0;max-width:100%;justify-content:center;text-align:center}
          .vl-live-air-summary-chip{min-width:0;max-width:100%;white-space:normal}
          .vl-live-air-summary-chip>span{min-width:0;overflow-wrap:anywhere}
          .vl-live-air-context{align-items:flex-start}
          .vl-live-air-context-item.is-location{max-width:56%}
          .vl-live-air-context-item.is-time{margin-inline-start:auto}
          .vl-live-air-health-tabs{scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scroll-padding-inline:2px}
          .vl-live-air-history-head,.vl-live-air-forecast-head{align-items:flex-start;flex-direction:column}
          .vl-live-wx-history .vl-live-air-forecast-head{display:block}
          /* MOBILE: STACK THE DAILY-FORECAST TABLE VERTICALLY. The desktop 5-column row
             (day / icon / condition / temp / rain) and the earlier 4-column phone fallback both
             squeezed the condition text (white-space:nowrap -> hard ellipsis) and felt cramped
             below ~400px. On a phone each day now reads top-to-bottom: a top line pairs the day
             label (with its icon) on the left against the temperature on the right, and the full
             condition text wraps underneath on its own line - and the rain% comes back (it was
             display:none only because there was no room in the squeezed 4-col layout). Named
             grid areas keep the DOM order (day, icon, cond, temp, rain) rendering as two readable
             lines without reordering the markup. The desktop base rule at ~4840 is untouched, so
             the test that pins its exact string still passes - this is a mobile-only override. */
          .vl-live-wx-daily-row{
            grid-template-columns:28px minmax(0,1fr) auto;
            grid-template-areas:'icon day temp' 'cond cond cond';
            align-items:center;row-gap:4px;column-gap:10px;padding:14px;min-height:0
          }
          .vl-live-wx-daily-icon,.vl-live-wx-daily-icon-spacer{grid-area:icon}
          .vl-live-wx-daily-day{grid-area:day}
          .vl-live-wx-daily-temp{grid-area:temp;justify-self:end}
          /* The condition sits full-width on the second line and WRAPS instead of truncating. */
          .vl-live-wx-daily-cond{grid-area:cond;white-space:normal;overflow:visible;text-overflow:clip}
          /* Rain% rides the end of the condition line, so clear the display:none fallback. */
          .vl-live-wx-daily-rain{grid-area:cond;justify-self:end;display:block}
          /* MOBILE: STACK THE AIR POLLUTANT TABLE. The desktop 3-column row
             (label / value>=118px / 36px info button) had no phone rule, so on a 320-430px screen
             the label was squeezed against a 118px value reservation. Stack it: the pollutant
             name on its own line, then the value (left-aligned now) and the info button paired on
             the line below. Base rule + the value's min-width/right-align/tabular-nums pins at
             ~4707/4712 stay as-is for desktop; these only apply under 700px. */
          .vl-live-air-pollutant-row{grid-template-columns:minmax(0,1fr) var(--vl-action-size);grid-template-areas:'label label' 'value info';row-gap:6px}
          .vl-live-air-pollutant-label{grid-area:label}
          .vl-live-air-pollutant-value{grid-area:value;justify-self:start;min-width:0;text-align:start}
          .vl-live-air-pollutant-info{grid-area:info;justify-self:end}
          /* MOBILE: the 2-up weather stat grid becomes a single column so each stat gets a full,
             uncramped line. */
          .vl-live-wx-grid{grid-template-columns:1fr}
          .vl-live-air-history-head-meta{width:100%;justify-content:space-between}
          .vl-live-air-range{max-width:100%;overflow-x:auto}
          .vl-live-air-health-tab{scroll-snap-align:start}

        }
        /* Keep India's map unobstructed: the detailed Air/Weather card below
           replaces the floating mobile summary at every narrow width. This
           override deliberately follows the phone-specific snapshot styles. */
        @media(max-width:1050px){
          .vl-live-mobile-snapshot{display:none}
        }
        /* Leave the independent location and clock full rows at narrow widths;
           the nonshrinking time glyph can overlap the location otherwise. */
        @media(max-width:360px){
          .vl-live-air-context{flex-direction:column;align-items:stretch}
          .vl-live-air-context-item.is-location{max-width:none}
          .vl-live-air-context-item.is-time{justify-content:flex-start;margin-inline-start:0;white-space:normal}
          .vl-live-air-context-item strong,.vl-live-local-datetime{min-width:0;overflow-wrap:anywhere;white-space:normal}
          .vl-live-local-datetime{align-items:flex-start}
        }
        @media(max-width:279px){.vl-live-air-card{padding-inline:12px}}
        @media(max-height:500px) and (orientation:landscape){
          .vl-live-map-shell{--vl-map-height:clamp(400px,85svh,560px);min-height:0}
        }
        @media(min-width:701px) and (max-width:900px) and (orientation:portrait){
          .vl-live-air-card-wrap{width:100%}
          .vl-live-map-search{width:min(760px,100%)}
        }
        @media(prefers-reduced-motion:reduce){
          .vl-live *{scroll-behavior:auto!important;transition:none!important}
          .vl-live-cloud-field{animation:none!important}
        }

        @media(max-width:760px){
          .vl-live-tools{margin-top:22px;padding-top:22px}
          .vl-live-tools-layout,.vl-live-tools-layout.has-route{grid-template-columns:minmax(0,1fr);align-items:start;gap:28px}
          .vl-live-tool-card{padding:20px}
          .vl-live-world-pair{grid-template-columns:1fr;gap:14px}
          .vl-live-world-pair .vl-live-tool-swap{justify-self:center;margin-top:0}
          .vl-live-fx-pair{grid-template-columns:minmax(0,1fr) var(--vl-action-size) minmax(0,1fr);gap:10px}
          .vl-live-fx-pair .vl-live-tool-swap{margin-top:8px}
          .vl-live-route-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
          .vl-live-route-metrics>div:first-child{grid-column:1/-1}
        }

        /* White public surfaces; Home typography and meaningful reading accents. */
        .vl-live-air-card,.vl-live-tool-card,.vl-live-air-toggle,.vl-live-tool-toggle{background:#fff;box-shadow:none}
        .vl-live-air-toggle-btn,.vl-live-tool-toggle-btn{border:1px solid transparent}
        .vl-live-air-toggle-btn.is-active,.vl-live-tool-toggle-btn.is-active,.vl-live-air-range button.is-active,.vl-live-air-forecast-card.is-active,.vl-live :global(.vl-ui-compact-pill.is-active),.vl-live :global(.vl-ui-data-card.is-active){background:#fff;border:1px solid var(--green);box-shadow:inset 0 -3px 0 var(--lime);color:var(--green)} .vl-live-air-range :global(button[data-wcs="components-vayuloklive"].is-active){background:#fff;border:1px solid var(--green);box-shadow:inset 0 -3px 0 var(--lime);color:var(--green)}
        .vl-live-air-context{flex-wrap:wrap}
        .vl-live-air-context-item svg{background:#fff;padding:5px;width:26px;height:26px;flex-basis:26px}
        .vl-live-air-context-item.is-location,.vl-live-air-context-item.is-time{max-width:100%;white-space:normal}
        .vl-live-air-context-item.is-time{min-width:0;flex:1 1 210px;justify-content:flex-end}
        .vl-live-local-datetime{min-width:0;overflow-wrap:anywhere;text-align:end}
        .vl-live-air-context-item time{font-size:var(--vl-meta-size);font-variant-numeric:tabular-nums}
        .vl-live-air-gauge-row{border:1px solid var(--hair);border-radius:var(--panel-r);padding:18px 14px;background:#fff}
        .vl-live-air-aqi-number{font-size:clamp(46px,4.2vw,64px);font-weight:var(--public-section-weight);font-variant-numeric:tabular-nums}
        .vl-live-air-gauge-row.is-air.vl-live-air-sev-good .vl-live-air-aqi-spine{background:#3da35a} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air.vl-live-air-sev-good) .vl-live-air-aqi-spine{background:#3da35a}
        .vl-live-air-gauge-row.is-air.vl-live-air-sev-sat .vl-live-air-aqi-spine{background:#648b3b} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air.vl-live-air-sev-sat) .vl-live-air-aqi-spine{background:#648b3b}
        .vl-live-air-gauge-row.is-air.vl-live-air-sev-mod .vl-live-air-aqi-spine{background:#b58d21} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air.vl-live-air-sev-mod) .vl-live-air-aqi-spine{background:#b58d21}
        .vl-live-air-gauge-row.is-air.vl-live-air-sev-poor .vl-live-air-aqi-spine{background:#c98a2e} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air.vl-live-air-sev-poor) .vl-live-air-aqi-spine{background:#c98a2e}
        .vl-live-air-gauge-row.is-air.vl-live-air-sev-worst .vl-live-air-aqi-spine{background:#9849e8} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air.vl-live-air-sev-worst) .vl-live-air-aqi-spine{background:#9849e8}
        .vl-live-air-gauge-row.is-weather .vl-live-air-aqi-spine{background:#2563eb} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-aqi-spine{background:#2563eb}
        .vl-live-air-summary-icon{background:#fff;padding:1px}
        .vl-live-aqi-guide{margin-top:18px}
        .vl-live-aqi-ramp{height:8px;position:relative;border-radius:6px;background:linear-gradient(to right,#3da35a 0% 10%,#95b64a 10% 20%,#e1b749 20% 40%,#bd8439 40% 60%,#9849e8 60% 80%,#374151 80% 100%)}
        .vl-live-aqi-marker{position:absolute;top:-4px;width:4px;height:16px;transform:translateX(-50%);background:var(--heading);border:1px solid #fff;border-radius:2px}
        .vl-live-aqi-scale-labels{display:flex;justify-content:space-between;font-size:var(--vl-meta-size);color:var(--muted);margin-top:8px;font-variant-numeric:tabular-nums}
        .vl-live-aqi-scale>small,.vl-live-reading-note{font-size:var(--vl-meta-size);color:var(--muted);line-height:1.5}
        .vl-live-reading-note{margin:8px 0 12px}
        .vl-live-aqi-bands{margin-top:10px}
        .vl-live-aqi-bands summary{min-height:var(--tap-min);padding-block:12px;color:var(--green);font-size:var(--vl-subtext-size);font-weight:600;cursor:pointer}
        .vl-live-aqi-band-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
        .vl-live-aqi-band{display:flex;flex-direction:column;gap:4px;border:1px solid var(--hair);border-inline-start:3px solid #3da35a;border-radius:8px;padding:9px;background:#fff;min-width:0;font-size:var(--vl-meta-size);overflow-wrap:anywhere}
        .vl-live-aqi-band small{color:var(--muted)}
        .vl-live-aqi-band.band-1{border-inline-start-color:#95b64a}.vl-live-aqi-band.band-2{border-inline-start-color:#e1b749}.vl-live-aqi-band.band-3{border-inline-start-color:#bd8439}.vl-live-aqi-band.band-4{border-inline-start-color:#9849e8}.vl-live-aqi-band.band-5{border-inline-start-color:#374151}
        .vl-live-air-pollutant-row{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'label value' 'label info';gap:4px 12px;padding:12px 14px;align-items:center}
        .vl-live-air-pollutant-label{grid-area:label;overflow-wrap:anywhere}
        .vl-live-air-pollutant-value{grid-area:value;min-width:0;text-align:end;justify-self:end}
        .vl-live-air-pollutant-info,.vl-live-air-pollutant-info:hover{grid-area:info;justify-self:end;width:auto;min-width:44px;height:44px;display:inline-flex;gap:6px;align-items:center;justify-content:flex-end;background:#fff;border:0;border-radius:6px;box-shadow:none;color:var(--green);padding:0 4px;font-size:var(--vl-meta-size);font-weight:600;cursor:pointer;transform:none}
        .vl-live-air-pollutant-row:hover,.vl-live-air-pollutant-row:focus-within{background:#fff;border-inline-start-color:var(--lime)}
        .vl-live-air-pollutant-row.is-dominant{border-inline-start-color:#9849e8}
        .vl-live-main-pollutant{display:block;color:#57317b;font-size:var(--vl-meta-size);font-weight:600;line-height:1.4;margin-top:4px}
        .vl-live-air-pollutant-details{grid-column:1/-1;font-size:var(--vl-subtext-size);color:var(--body);line-height:1.5;overflow-wrap:anywhere;padding-top:8px;border-top:1px solid var(--hair)}
        .vl-live-air-pollutant-details p{margin:6px 0}
        .vl-live-air-pollutant-details b{display:block;color:var(--heading)}
        .vl-live :global(.vl-ui-icon-action.vl-live-air-health-tab){flex:0 0 auto;width:auto;min-width:44px;min-height:44px;height:auto;border-radius:var(--pill-r);border:1px solid var(--hair);padding:9px 13px;background:#fff;font-size:var(--vl-meta-size);font-weight:600;color:var(--green);line-height:1.3;box-shadow:none}
        .vl-live :global(.vl-ui-icon-action.vl-live-air-health-tab.is-active){border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime)}
        .vl-live-air-health-text{font-size:var(--vl-subtext-size);color:var(--body);line-height:1.5}
        .vl-live-air-health-page,.vl-live-air-heatmap-switch,.vl-live-tool-swap{background:#fff;border:1px solid var(--hair);border-radius:8px}
        .vl-live-air-heatmap-switch.is-on{border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime)}
        .vl-live-freshness,.vl-live-air-forecast-detail>span,.vl-live-air-history-stamp,.vl-live-wn3-outlook,.vl-live-wx-alert,.vl-live-map-placeholder,.vl-live-map-fallback{background:#fff}
        .vl-live-time-modes{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}
        .vl-live-time-modes button{background:#fff;border:1px solid var(--hair);border-radius:8px;color:var(--green);min-height:44px;padding:8px 13px;font-size:var(--vl-meta-size);font-weight:600} .vl-live-time-modes :global(button[data-wcs="components-vayuloklive"]){background:#fff;border:1px solid var(--hair);border-radius:8px;color:var(--green);min-height:44px;padding:8px 13px;font-size:var(--vl-meta-size);font-weight:600}
        .vl-live-time-modes button[aria-pressed='true']{border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime)} .vl-live-time-modes :global(button[data-wcs="components-vayuloklive"][aria-pressed='true']){border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime)}
        .vl-live-time-input{display:flex;flex-direction:column;gap:8px;margin:14px 0;color:var(--heading);font-size:var(--vl-subtext-size);font-weight:600}
        .vl-live-time-input input{width:100%;max-width:420px;min-width:0;min-height:48px;border:1px solid var(--hair);border-radius:8px;background:#fff;padding:10px 12px;font-size:var(--public-supporting-size);color:var(--heading)}
        .vl-live-time-input input:focus-visible{outline:2px solid var(--green);outline-offset:2px}
        .vl-live-world-datetime{display:flex;flex-direction:column;gap:6px;border:1px solid var(--hair);border-top:3px solid #3da35a;border-radius:var(--panel-r);padding:16px;margin-top:10px;background:#fff;color:var(--heading);font-variant-numeric:tabular-nums}
        .vl-live-world-place:last-child .vl-live-world-datetime{border-top-color:#9849e8}
        .vl-live-world-datetime strong{font-size:var(--public-card-size);font-weight:700;line-height:1.3;overflow-wrap:break-word}
        .vl-live-world-datetime small,.vl-live-world-datetime>span{font-size:var(--vl-meta-size);font-weight:500;color:var(--muted)}
        .vl-live-time-difference{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin:16px 0 0;padding-top:14px;border-top:1px solid var(--hair);color:var(--body)}
        .vl-live-time-difference h4{margin:0;font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track);color:var(--heading)}
        .vl-live-time-difference>strong{font-size:var(--vl-metric-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--green);font-variant-numeric:tabular-nums;overflow-wrap:normal}
        .vl-live-time-city{font-size:var(--vl-body-size);font-weight:var(--vl-body-weight);line-height:var(--vl-body-lh);letter-spacing:var(--vl-body-track)}
        .vl-live-time-date{font-size:var(--vl-meta-size);font-weight:400;color:var(--muted)}
        @media(min-width:901px){.vl-live-map-shell{grid-template-columns:minmax(340px,440px) minmax(0,1fr);column-gap:24px}}
        @media(max-width:700px){.vl-live-air-gauge-row{grid-template-columns:minmax(0,1fr);padding:18px}.vl-live-air-aqi-spine{inset-inline-start:0}.vl-live-air-context-item.is-time{justify-content:flex-start}.vl-live-local-datetime{text-align:start;align-items:flex-start}.vl-live-air-pollutant-row{padding:10px}}
        @media(max-width:319px){.vl-live-air-pollutant-row{grid-template-columns:1fr auto;grid-template-areas:'label label' 'value info'}.vl-live-air-pollutant-value{justify-self:start;text-align:start}.vl-live-aqi-band-list{grid-template-columns:1fr}}

        /* Open, readable sections rather than accordions or hidden profile panels. */
        .vl-live-open-heading{margin:12px 0 10px;color:var(--heading);font-size:var(--vl-subtext-size);font-weight:700;line-height:1.4}
        .vl-live-health-scroll{margin-top:14px;min-width:0;max-width:100%;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;scrollbar-color:var(--green) #fff;scroll-snap-type:x proximity;scroll-padding-inline:2px;padding:2px 2px 10px;border-radius:var(--panel-r);background:#fff;touch-action:pan-x pan-y pinch-zoom;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch}
        .vl-live-health-scroll:focus-visible{outline:2px solid var(--green);outline-offset:2px}
        .vl-live-health-scroll::-webkit-scrollbar{height:6px}
        .vl-live-health-scroll::-webkit-scrollbar-track{background:#fff}
        .vl-live-health-scroll::-webkit-scrollbar-thumb{background:var(--green);border-radius:6px}
        .vl-live-health-list{list-style:none;margin:0;padding:0;display:flex;align-items:stretch;gap:10px;min-width:0}
        .vl-live-health-item{flex:0 0 min(86%,300px);min-width:0;box-sizing:border-box;overflow-wrap:anywhere;scroll-snap-align:start}
        .vl-live-health-item:only-child{flex-basis:100%}
        .vl-live-health-item{padding:12px 14px;border:1px solid var(--hair);border-inline-start:3px solid var(--lime);border-radius:var(--panel-r);background:#fff}
        .vl-live-health-item .vl-live-air-health-persona{margin:0 0 6px}
        .vl-live-air-pollutant-row{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'label value' 'details details';gap:8px 12px}
        .vl-live-air-pollutant-details{grid-area:details}
        .vl-live-air-pollutant-details p{margin:8px 0;line-height:1.5}
        .vl-live-air-pollutant-row:hover{border-inline-start-color:transparent}
        .vl-live-air-pollutant-row.is-dominant,.vl-live-air-pollutant-row.is-dominant:hover{border-inline-start-color:#9849e8}
        .vl-live-wx-daily-row{cursor:default;grid-template-columns:28px minmax(0,1fr) auto;grid-template-areas:'icon day temp' 'cond cond rain';gap:6px 10px}
        .vl-live-wx-daily-day{grid-area:day}.vl-live-wx-daily-icon,.vl-live-wx-daily-icon-spacer{grid-area:icon}
        .vl-live-wx-daily-cond{grid-area:cond;white-space:normal;overflow-wrap:anywhere;overflow:visible;text-overflow:clip}
        .vl-live-wx-daily-temp{grid-area:temp;justify-self:end}.vl-live-wx-daily-rain{grid-area:rain;justify-self:end}
        .vl-live-wx-daily-row:hover{border-inline-start-color:transparent}
        .vl-live-wx-daily-expand{display:grid;gap:12px}
        .vl-live-open-period{min-width:0;padding:0 0 10px;border-bottom:1px solid var(--hair)}
        .vl-live-open-period:last-child{border-bottom:0;padding-bottom:0}
        .vl-live-open-period .vl-live-open-heading{color:var(--green);border-inline-start:3px solid var(--lime);padding-inline-start:8px;margin:0 0 10px}
        .vl-live-open-period:last-child .vl-live-open-heading{border-inline-start-color:#9849e8}
        .vl-live-open-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px;margin:0}
        .vl-live-open-metrics>div{min-width:0;display:flex;flex-direction:column;gap:4px;padding:8px 0;border-top:1px solid var(--hair)}
        .vl-live-open-metrics dt{font-size:var(--vl-meta-size);color:var(--muted);line-height:1.4}
        .vl-live-open-metrics dd{margin:0;color:var(--heading);font-weight:600;font-size:var(--vl-subtext-size);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
        .vl-live-air-forecast-detail{flex-wrap:wrap;overflow:visible;touch-action:auto}
        .vl-live-air-forecast-detail>span{white-space:normal;max-width:100%;min-width:0;flex-wrap:wrap;overflow-wrap:anywhere;padding-block:8px;border-color:var(--hair)}
        .vl-live-mobile-mode{background:#fff;box-shadow:none}
        .vl-live-mobile-mode-indicator,.vl-live-mobile-mode.is-weather .vl-live-mobile-mode-indicator{background:#fff;border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime)} :global([data-wcs="components-vayuloklive"].vl-live-mobile-mode.is-weather) .vl-live-mobile-mode-indicator{background:#fff;border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime)}
        .vl-live-mobile-mode .is-weather[aria-pressed='true']{color:var(--green)} .vl-live-mobile-mode :global([data-wcs="components-vayuloklive"].is-weather[aria-pressed='true']){color:var(--green)}
        @media(max-width:319px){.vl-live-air-pollutant-row{grid-template-columns:1fr;grid-template-areas:'label' 'value' 'details'}.vl-live-air-pollutant-value{justify-self:start}.vl-live-open-metrics{grid-template-columns:1fr}.vl-live-wx-daily-row{grid-template-columns:28px minmax(0,1fr);grid-template-areas:'icon day' 'temp temp' 'cond cond' 'rain rain'}.vl-live-wx-daily-temp,.vl-live-wx-daily-rain{justify-self:start}}

        /* Reference UI parity: all values and selection controls use real returned readings. */
        [data-reading-tone='good']{--reading-tone:#1a6a3e}
        [data-reading-tone='sat']{--reading-tone:#527a32}
        [data-reading-tone='mod']{--reading-tone:#99720b}
        [data-reading-tone='poor']{--reading-tone:#a96519}
        [data-reading-tone='worst']{--reading-tone:#7844ac}
        [data-reading-tone='severe']{--reading-tone:#374151}
        [data-reading-tone='unknown']{--reading-tone:var(--heading)}
        .vl-live-air-gauge-row.is-air .vl-live-air-aqi-number,.vl-live-air-gauge-row.is-air .vl-live-air-gauge-word{color:var(--reading-tone,var(--heading))} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air) .vl-live-air-aqi-number, :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air) .vl-live-air-gauge-word{color:var(--reading-tone,var(--heading))}
        .vl-live-air-gauge-row.is-air[data-reading-tone] .vl-live-air-aqi-spine{background:var(--reading-tone)} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air[data-reading-tone]) .vl-live-air-aqi-spine{background:var(--reading-tone)}
        .vl-live-air-gauge-row.is-weather .vl-live-air-aqi-number,.vl-live-air-gauge-row.is-weather .vl-live-air-gauge-word{color:#2458a6} :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-aqi-number, :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-word{color:#2458a6}
        .vl-live-current-weather-icon{width:42px;height:42px;object-fit:contain;display:block;margin:0 0 8px auto}
        .vl-live-reading-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}
        .vl-live-reading-grid>div,.vl-live-chart-summary{display:flex;flex-direction:column;gap:5px;min-width:0;border:1px solid var(--hair);border-radius:var(--panel-r);background:#fff;padding:12px;overflow-wrap:anywhere}
        .vl-live-reading-grid span,.vl-live-reading-grid small,.vl-live-chart-summary span,.vl-live-chart-summary small{font-size:var(--vl-meta-size);color:var(--muted)}
        .vl-live-reading-grid strong,.vl-live-chart-summary strong{color:var(--reading-tone,var(--heading));font-size:var(--vl-data-size);font-weight:700;font-variant-numeric:tabular-nums}
        .vl-live-chart-summary{margin:12px 0}
        .vl-live-chart-summary small{color:var(--reading-tone,var(--muted))}
        .vl-live-quick-health{border-inline-start:3px solid #a96519;padding:8px 12px;margin-top:14px;font-size:var(--vl-subtext-size);line-height:1.5}
        .vl-live-quick-health p{margin:4px 0 0;color:var(--body)}
        .vl-live-pollutant-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
        .vl-live-pollutant-heading small{color:var(--muted);font-size:var(--vl-meta-size)}
        .vl-live-air-bar-scale{display:flex;justify-content:space-between;color:var(--muted);font-size:var(--vl-meta-size);padding:0 2px 4px;border-bottom:1px solid var(--hair)}
        .vl-live-air-bars{gap:5px;padding-top:8px}
        .vl-live-air-bar{flex:0 0 66px;min-width:66px;display:flex;flex-direction:column;align-items:stretch;gap:6px;padding:7px 4px;border:1px solid transparent;border-radius:8px;background:#fff;text-align:center;scroll-snap-align:start;color:var(--reading-tone,var(--heading));font-variant-numeric:tabular-nums;cursor:pointer}
        .vl-live-air-bar.is-active{border-color:var(--reading-tone,var(--green));box-shadow:inset 0 -3px 0 var(--lime)}
        .vl-live-air-bar strong{font-size:var(--vl-data-size)}
        .vl-live-air-bar small{font-size:var(--vl-meta-size);color:var(--muted);white-space:normal;overflow-wrap:anywhere}
        .vl-live-air-bar-track{height:94px;display:flex;align-items:flex-end;justify-content:center;background:#fff;border-bottom:1px solid var(--hair)}
        .vl-live-air-bar-track i{display:block;width:65%;background:var(--reading-tone,var(--green));border-radius:3px 3px 0 0}
        .vl-live-air-bar:focus-visible{outline:2px solid var(--green);outline-offset:-2px}
        .vl-live-air-history-chart .vl-live-air-history-line,.vl-live-air-history-chart .vl-live-air-history-dot{stroke:var(--reading-tone,var(--green))}
        .vl-live-air-history-chart .vl-live-air-history-area{color:var(--reading-tone,var(--green));opacity:.16}
        .vl-live-history-scrubber{display:grid;gap:6px;color:var(--muted);font-size:var(--vl-meta-size)}
        .vl-live-history-scrubber input{width:100%;min-width:0;min-height:44px;accent-color:var(--green)}
        .vl-live-wx-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;border:0;background:#fff;overflow:visible}
        .vl-live-wx-grid-item{flex-direction:column;align-items:flex-start;gap:5px;min-width:0;padding:12px;border:1px solid var(--hair);border-radius:8px;overflow-wrap:anywhere}
        .vl-live-wx-grid-k{color:var(--muted);font-size:var(--vl-meta-size);font-weight:500}
        .vl-live-wx-grid-v{color:var(--heading);text-align:start}
        .vl-live-alert-status{display:flex;flex-direction:column;gap:5px;border-inline-start:3px solid #a96519;padding:10px 12px;margin-top:10px;background:#fff;color:var(--heading);font-size:var(--vl-subtext-size)}
        .vl-live-alert-status small{color:var(--muted)}
        .vl-live-map-card{position:sticky;top:80px;grid-area:1/2;align-self:start;min-width:0;display:grid;gap:12px;border:1px solid var(--hair);border-radius:var(--panel-r);padding:14px;background:#fff}
        .vl-live-map-card .vl-live-card-title{margin:0}
        .vl-live-map-stage{position:relative;min-width:0;height:clamp(340px,calc(100svh - 240px),700px);border:1px solid var(--hair);border-radius:var(--panel-r);overflow:hidden;background:#fff}
        .vl-live-map-card .vl-live-map-canvas,.vl-live-map-card .vl-live-map-placeholder,.vl-live-map-card .vl-live-map-fallback{position:absolute;inset:0;top:0;width:100%;height:100%;grid-area:auto;background:#fff;border-radius:0}
        .vl-live-map-footer{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:var(--vl-meta-size);color:var(--muted)}
        .vl-live-map-footer strong{min-width:0;overflow-wrap:anywhere}
        .vl-live-map-footer .vl-live-air-range{flex-wrap:wrap}
        .vl-live-world-clockline{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
        .vl-live-world-clockline>span{color:var(--muted);font-size:var(--vl-meta-size)}
        @media(min-width:901px) and (max-width:1050px){.vl-live-map-shell{grid-template-columns:minmax(0,1fr)}}
        @media(max-width:1050px){.vl-live-map-shell{grid-template-rows:auto auto}.vl-live-map-card{position:relative;top:auto;grid-area:1/1}.vl-live-map-stage{height:var(--vl-map-height)}}
        @media(max-width:700px){.vl-live-air-gauge-row{grid-template-columns:minmax(0,auto) minmax(0,1fr);grid-template-rows:auto;column-gap:12px}.vl-live-air-aqi-score{grid-row:1;grid-column:1;justify-self:start;flex-direction:column;align-items:flex-start}.vl-live-air-gauge-meta{grid-row:1;grid-column:2;text-align:end}.vl-live-air-gauge-word{text-align:end}.vl-live-air-summary-meta{justify-content:flex-end;text-align:end}.vl-live-current-weather-icon{margin-inline-start:auto}.vl-live-air-card-wrap{margin-bottom:24px}}
        @media(max-width:350px){.vl-live-air-gauge-row{grid-template-columns:minmax(0,1fr)}.vl-live-air-gauge-meta{grid-column:1;grid-row:2;text-align:start}.vl-live-air-gauge-word{text-align:start}.vl-live-air-summary-meta{justify-content:flex-start;text-align:start}.vl-live-current-weather-icon{margin-inline-start:0}}
        @media(max-width:279px){.vl-live-wx-grid,.vl-live-reading-grid{grid-template-columns:1fr}}

        /* Refined public layout: compact hierarchy, full-text swipe rails and live-only clocks. */
        .vl-live-reading-rail-heading{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
        .vl-live-reading-rail-heading h2{min-width:0;flex:1 1 130px}
        .vl-live-rail-hint{font-size:var(--vl-meta-size);line-height:1.45;color:var(--muted);margin:6px 0 8px}
        .vl-live-health-scroll{margin-top:8px}
        .vl-live-health-item{flex-basis:min(86%,300px)}
        .vl-live-wx-daily-list{display:flex;align-items:stretch;gap:10px;max-width:100%;min-width:0;overflow-x:auto;overflow-y:hidden;padding:3px 2px 12px;scroll-snap-type:x proximity;scrollbar-width:thin;scrollbar-color:var(--green) #fff;scroll-padding-inline:2px;overscroll-behavior-x:contain;touch-action:pan-x pan-y pinch-zoom;-webkit-overflow-scrolling:touch}
        .vl-live-wx-daily-list:focus-visible{outline:2px solid var(--green);outline-offset:2px}
        .vl-live-wx-daily-list>li{flex:0 0 min(89%,320px);min-width:0;border:1px solid var(--hair);border-radius:10px;background:#fff;scroll-snap-align:start;overflow-wrap:anywhere}
        .vl-live-wx-daily-list>li:only-child{flex-basis:100%}
        .vl-live-wx-daily-row{grid-template-columns:28px minmax(0,1fr) auto;grid-template-areas:'icon day temp' 'cond cond rain';gap:7px;padding:12px;border:0;border-radius:10px 10px 0 0}
        .vl-live-wx-daily-temp{white-space:normal;text-align:end}
        .vl-live-wx-daily-cond{white-space:normal}
        .vl-live-wx-daily-expand{padding:10px 12px 14px;border-radius:0 0 10px 10px}
        .vl-live-open-metrics>div{padding:7px 0}
        .vl-live-wn3-outlook{background:#fff;box-shadow:none;padding:14px}
        .vl-live-wn3-metrics{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
        .vl-live-wn3-metrics li{padding:10px 8px;overflow-wrap:break-word}
        .vl-live-more-weather .vl-live-wx-grid{margin:12px 0 0}
        .vl-live-more-weather .vl-live-wx-grid-item:last-child:nth-child(odd){grid-column:auto}
        .vl-live-section+.vl-live-section{margin-top:20px;padding-top:18px}
        .vl-live-section-title{font-size:var(--vl-meta-size);line-height:1.4;color:var(--muted);opacity:1}
        .vl-live-section[aria-labelledby$='today-title']>.vl-live-section-title{font-size:var(--vl-card-heading-size);font-weight:700;letter-spacing:var(--vl-card-heading-track);text-transform:none;color:var(--heading);border-inline-start:3px solid var(--lime);padding-inline-start:9px}
        .vl-live-section[aria-label='Pollutants']>.vl-live-air-pollutants{margin:0;padding:0;border:0}
        .vl-live-air-pollutant-details{padding:8px 0 2px}
        .vl-live-air-pollutant-details p{margin:5px 0}
        .vl-live-air-card,.vl-live-map-card,.vl-live-tool-card{background:#fff;box-shadow:none}
        .vl-live-air-bar-track{height:112px;background:repeating-linear-gradient(to top,var(--hair) 0 1px,transparent 1px 25%)}
        .vl-live-air-bars .vl-live-air-bar{flex-basis:58px;min-width:58px}
        .vl-live-map-stage{height:clamp(330px,57vh,590px)}
        .vl-live-live-time-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px}
        .vl-live-live-time-head h3{margin:0}
        .vl-live-live-time-head>span{padding:5px 8px;border:1px solid var(--hair);border-radius:6px;color:var(--green);font-size:var(--vl-meta-size);font-weight:600;background:#fff}
        .vl-live-world-datetime strong{font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track)}
        .vl-live-world-datetime small{line-height:1.45}
        @media(min-width:861px){.vl-live-map-shell{grid-template-columns:minmax(345px,43%) minmax(0,1fr);grid-template-rows:auto;gap:24px;contain:none}.vl-live-air-card-wrap{grid-area:1/1;align-self:start;margin:0}.vl-live-map-card{position:sticky;top:80px;grid-area:1/2}}
        @media(min-width:1101px){.vl-live-map-shell{grid-template-columns:minmax(390px,460px) minmax(0,1fr)}}
        @media(max-width:860px){.vl-live-map-shell{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto;gap:18px}.vl-live-air-card-wrap{grid-area:2/1;margin:0 0 24px}.vl-live-map-card{position:relative;top:auto;grid-area:1/1}.vl-live-map-stage{height:clamp(250px,50vw,410px)}}
        @media(max-width:480px){.vl-live-air-card{padding:14px}.vl-live-wn3-metrics{gap:5px}.vl-live-health-item,.vl-live-wx-daily-list>li{flex-basis:89%}.vl-live-reading-rail-heading h2{flex-basis:120px}}
        @media(max-width:350px){.vl-live-wn3-metrics{grid-template-columns:minmax(0,1fr)}.vl-live-wn3-metrics li{padding:9px;gap:5px}.vl-live-air-card{padding:12px}.vl-live-health-item,.vl-live-wx-daily-list>li{flex-basis:91%}.vl-live-wx-daily-row{grid-template-columns:28px minmax(0,1fr);grid-template-areas:'icon day' 'temp temp' 'cond cond' 'rain rain'}.vl-live-wx-daily-temp,.vl-live-wx-daily-rain{text-align:start;justify-self:start}}

        .vl-live-clock-layout .vl-live-shell{max-width:var(--public-content-max)}
        .vl-live-clock-layout .vl-live-map-shell{display:block;contain:none;min-height:0;grid-template:none;gap:0}
        .vl-live-clock-layout .vl-live-air-card-wrap{width:100%;max-width:none;margin:0;z-index:auto}
        .vl-live-clock-layout .vl-live-mobile-snapshot{display:none}
        .vl-live-clock-layout .vl-live-air-card{border:0;border-radius:0;padding:0;background:white}
        .vl-live-clock-layout .vl-live-air-context-item strong{font-size:var(--public-section-size);font-weight:var(--public-section-weight);letter-spacing:var(--public-section-tracking);line-height:var(--public-section-leading);white-space:normal}
        .vl-live-clock-layout .vl-live-air-context-item.is-location{flex:1 1 240px;max-width:none}
        .vl-live .vl-live-air-toggle-btn.is-active,.vl-live .vl-live-tool-toggle-btn.is-active,.vl-live .vl-live-air-range button.is-active,.vl-live :global(.vl-ui-compact-pill.is-active){background:var(--lime);color:var(--green);border-color:var(--lime);box-shadow:none} .vl-live .vl-live-air-range :global(button[data-wcs="components-vayuloklive"].is-active){background:var(--lime);color:var(--green);border-color:var(--lime);box-shadow:none}
        .vl-live-clock-layout .vl-live-section-title,.vl-live-clock-layout .vl-live-section[aria-labelledby$='today-title']>.vl-live-section-title,.vl-live-clock-layout .vl-live-air-pollutants-title{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);text-transform:none;color:var(--heading);opacity:1;border-inline-start:4px solid var(--lime);padding-inline-start:12px;margin:0 0 20px}
        .vl-live-clock-layout .vl-live-air-gauge-row{border:0;padding:8px 0 14px;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:18px}
        .vl-live-clock-layout .vl-live-air-aqi-spine{display:none}
        .vl-live-clock-layout .vl-live-air-aqi-score{grid-area:auto;justify-self:start}
        .vl-live-clock-layout .vl-live-air-gauge-meta{grid-area:auto;text-align:start}
        .vl-live-clock-layout .vl-live-air-aqi-number{font-size:var(--vl-hero-size);line-height:var(--public-hero-leading);font-weight:var(--public-hero-weight);letter-spacing:var(--public-hero-tracking);color:var(--green)!important}
        .vl-live-clock-layout .vl-live-air-gauge-word{font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track)}
        .vl-live-clock-layout .vl-live-air-gauge-row.is-weather .vl-live-air-gauge-word{color:var(--green)} .vl-live-clock-layout :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-word{color:var(--green)}
        .vl-live-suggestion-panel{position:absolute;z-index:34;top:100%;inset-inline:0;background:var(--public-bg);border:1px solid var(--public-hairline);border-top:0;border-radius:0 0 var(--public-search-shell-radius) var(--public-search-shell-radius);padding:4px 6px 0;box-shadow:0 6px 18px rgba(16,32,24,.10)}
        .vl-live-suggestion-panel[hidden]{display:none}.vl-live-suggestion-panel .vl-live-search-results{position:static;max-height:min(288px,40vh);overflow-y:auto;overscroll-behavior:contain;border:0;padding:0;box-shadow:none;background:#fff}
        .vl-live-suggestion-panel li{min-height:var(--public-picker-option-height);border-radius:var(--public-picker-option-radius);padding:10px 8px;justify-content:center}.vl-live-suggestion-panel li[aria-selected=true]{background:var(--lime)}
         .vl-live-suggestion-count{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;border-top:1px solid var(--public-hairline);font-size:var(--public-meta-size);color:var(--public-muted);padding:9px 6px}.vl-live-place-credit{color:#5e5e5e;font:400 12px/1.4 Roboto,Arial,sans-serif;white-space:nowrap;max-width:100%}
        .vl-live-tool-swap,.vl-live-route-swap{background:var(--lime);color:var(--green);border:0;border-radius:50%}
        .vl-live-fx-picker{min-width:0;width:100%}
        /* Let the open currency menu use the full utility panel's space instead of
           squeezing long currency names into the narrow paired trigger. */
        @media(min-width:481px){
          .vl-live-fx-picker :global(.public-picker-panel){width:max(100%,260px);inset-inline-end:auto}
          .vl-live-fx-picker:last-child :global(.public-picker-panel){inset-inline-start:auto;inset-inline-end:0}
        }
        @media(max-width:560px){.vl-live-fx-pair{grid-template-columns:minmax(0,1fr);gap:8px}.vl-live-fx-pair .vl-live-tool-swap{justify-self:center;margin:0;transform:rotate(90deg)}}
        @media(max-width:767px){.vl-live-clock-layout .vl-live-section-title,.vl-live-clock-layout .vl-live-section[aria-labelledby$='today-title']>.vl-live-section-title,.vl-live-clock-layout .vl-live-air-pollutants-title,.vl-live-clock-layout .vl-live-air-context-item strong{font-size:var(--public-mobile-section-size)}}
        @media(max-width:279px){.vl-live-clock-layout .vl-live-air-gauge-row{grid-template-columns:1fr}}

        .vl-live-current-grid,.vl-live-trend-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:28px;padding-block:24px;border-bottom:1px solid var(--hair)}
        .vl-live-trend-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
        .vl-live-current-grid>.vl-live-section,.vl-live-trend-grid>.vl-live-section{margin:0;padding:0;min-width:0;border:0}
        .vl-live-current-grid>.vl-live-section+.vl-live-section,.vl-live-trend-grid>.vl-live-section+.vl-live-section{border-inline-start:1px solid var(--hair);padding-inline-start:28px}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section-title{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-live-dominant-summary{font-size:var(--public-supporting-size);color:var(--green);margin:14px 0}
        .vl-live-clock-layout .vl-live-air-pollutant-list,.vl-live-clock-layout .vl-live-wx-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:0;border-radius:0;gap:0;background:#fff;margin:0;overflow:visible}
        .vl-live-clock-layout .vl-live-air-pollutant-row,.vl-live-clock-layout .vl-live-wx-grid-item{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'label info' 'value value';align-content:start;align-items:center;gap:0 4px;min-width:0;border:0;border-radius:0;border-inline-start:1px solid var(--hair);padding:12px 10px;background:#fff}
        .vl-live-clock-layout .vl-live-air-pollutant-row:nth-child(3n+1),.vl-live-clock-layout .vl-live-wx-grid-item:nth-child(3n+1){border-inline-start:0;padding-inline-start:0}
        .vl-live-clock-layout .vl-live-air-pollutant-row:nth-child(n+4),.vl-live-clock-layout .vl-live-wx-grid-item:nth-child(n+4){border-top:1px solid var(--hair)}
        .vl-live-clock-layout .vl-live-air-pollutant-row.is-dominant .vl-live-air-pollutant-label{color:var(--green);text-decoration:underline;text-decoration-color:var(--lime);text-decoration-thickness:3px;text-underline-offset:4px}
        .vl-live-clock-layout .vl-live-air-pollutant-label,.vl-live-clock-layout .vl-live-wx-grid-k{grid-area:label;font-size:var(--public-supporting-size);font-weight:400;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-main-pollutant{display:none}
        .vl-live-clock-layout .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-wx-grid-v{grid-area:value;justify-self:start;text-align:start;min-width:0;font-size:var(--public-section-size);line-height:1.2;letter-spacing:var(--public-section-tracking);font-weight:600;color:var(--green);overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-air-pollutant-value small{display:block;margin:4px 0 0;font-size:var(--public-meta-size);font-weight:400;letter-spacing:0}
        .vl-live-clock-layout .vl-live-wx-grid-item:last-child:nth-child(odd){grid-column:auto}
        .vl-live-clock-layout .vl-live-wx-grid-item{grid-template-columns:minmax(0,1fr);grid-template-areas:'label' 'value';gap:8px}
        .vl-live-clock-layout .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-wx-grid-v{font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track)}
        .vl-live-clock-layout .vl-live-air-health,.vl-live-clock-layout .vl-live-more-weather{margin:0;padding-block:18px;border-top:0;border-bottom:1px solid var(--hair)}
        .vl-live-expand-label{cursor:pointer;font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track);color:var(--green);padding:8px 0;min-height:44px;display:flex;justify-content:space-between;align-items:center;gap:8px;list-style:none}.vl-live-expand-label::-webkit-details-marker{display:none}details[open]>.vl-live-expand-label :global(.public-lime-arrow svg){transform:rotate(180deg)}
        .vl-live-expand-label:focus-visible{outline:2px solid var(--green);outline-offset:2px}
        .vl-live-clock-layout .vl-live-wx-daily-list>li{flex-basis:min(85%,180px)}
        .vl-live-clock-layout .vl-live-wx-daily-list>li:has(details[open]){flex-basis:min(90%,320px)}
        @media(max-width:860px){.vl-live-current-grid,.vl-live-trend-grid{grid-template-columns:minmax(0,1fr);gap:24px}.vl-live-current-grid>.vl-live-section+.vl-live-section,.vl-live-trend-grid>.vl-live-section+.vl-live-section{border-inline-start:0;padding-inline-start:0;border-top:1px solid var(--hair);padding-top:24px}}
        @media(max-width:767px){.vl-live-clock-layout .vl-live-trend-grid .vl-live-section-title{font-size:var(--public-mobile-card-size)}}
        @media(max-width:390px){.vl-live-clock-layout .vl-live-air-pollutant-list,.vl-live-clock-layout .vl-live-wx-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.vl-live-clock-layout .vl-live-air-pollutant-row:nth-child(n),.vl-live-clock-layout .vl-live-wx-grid-item:nth-child(n){padding:10px 6px;border-inline-start:1px solid var(--hair)}.vl-live-clock-layout .vl-live-air-pollutant-row:nth-child(2n+1),.vl-live-clock-layout .vl-live-wx-grid-item:nth-child(2n+1){border-inline-start:0;padding-inline-start:0}.vl-live-clock-layout .vl-live-air-pollutant-row:nth-child(n+3),.vl-live-clock-layout .vl-live-wx-grid-item:nth-child(n+3){border-top:1px solid var(--hair)}}
        @media(max-width:279px){.vl-live-clock-layout .vl-live-air-pollutant-list,.vl-live-clock-layout .vl-live-wx-grid{grid-template-columns:1fr}.vl-live-clock-layout .vl-live-air-pollutant-row:nth-child(n),.vl-live-clock-layout .vl-live-wx-grid-item:nth-child(n){border-inline-start:0;padding-inline:0}}

        .vl-live-integrated-utilities{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:28px;align-items:start;min-width:0}
        .vl-live-integrated-utilities>.vl-live-tool-panel{margin:0;min-width:0;padding:0;border:0;background:transparent}
        .vl-live-integrated-utilities>.vl-live-tool-panel+.vl-live-tool-panel{border-inline-start:1px solid var(--hair);padding-inline-start:28px}
        .vl-live-utility-heading{display:flex;align-items:center;gap:9px;color:var(--green);margin:0 0 16px;font-size:var(--vl-card-heading-size);font-weight:var(--vl-card-heading-weight);line-height:var(--vl-card-heading-lh);letter-spacing:var(--vl-card-heading-track)}
        .vl-live-utility-heading svg,.vl-live-tool-swap svg{width:23px;height:23px;flex:0 0 23px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
        .vl-live-integrated-utilities .vl-live-world-pair,.vl-live-integrated-utilities .vl-live-fx-pair{grid-template-columns:minmax(0,1fr) var(--tap-min) minmax(0,1fr);gap:10px;align-items:start}
        .vl-live-integrated-utilities .vl-live-tool-swap{align-self:start;margin:4px 0 0;min-width:var(--tap-min);min-height:var(--tap-min)}
        .vl-live-integrated-utilities .vl-live-place-selection{font-size:var(--public-meta-size);font-weight:400;white-space:normal;overflow-wrap:anywhere}
        .vl-live-integrated-utilities .vl-live-world-datetime,.vl-live-integrated-utilities .vl-live-world-place:last-child .vl-live-world-datetime{border:0;padding:0;margin-top:12px;background:transparent;gap:5px}
        .vl-live-integrated-utilities .vl-live-world-datetime strong,.vl-live-integrated-utilities .vl-live-fx-result>strong,.vl-live-integrated-utilities .vl-live-time-difference>strong{font-size:var(--vl-metric-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--green);overflow-wrap:anywhere}
        .vl-live-integrated-utilities .vl-live-time-difference h4,.vl-live-integrated-utilities .vl-live-converted-label{font-size:var(--public-meta-size);font-weight:400;color:var(--muted);line-height:1.45;letter-spacing:0}
        .vl-live-integrated-utilities .vl-live-time-city{font-size:var(--public-supporting-size);font-weight:400;color:var(--green)}
        .vl-live-integrated-utilities .vl-live-time-difference,.vl-live-integrated-utilities .vl-live-fx-result{margin-top:24px;padding-top:16px;min-height:0;justify-content:start}
        .vl-live-integrated-utilities .vl-live-fx-result>small{font-size:var(--public-meta-size);font-weight:400;overflow-wrap:anywhere}
        .vl-live-integrated-utilities .vl-live-time-input{margin:0 0 16px;font-size:var(--public-meta-size);font-weight:400;color:var(--muted)}
        .vl-live-amount-line{display:flex;align-items:center;gap:8px;border-bottom:2px solid var(--lime);min-width:0}
        .vl-live-amount-line:focus-within{border-bottom-color:var(--green)}
        .vl-live-amount-line small{font-size:var(--public-supporting-size);color:var(--green,#1a1a1a)}
        .vl-live-integrated-utilities .vl-live-time-input input{min-height:var(--tap-min);width:100%;max-width:none;min-width:0;border:0;border-radius:0;padding:6px 0;box-shadow:none;background:transparent;font:inherit;font-size:var(--vl-metric-size);font-weight:var(--public-section-weight);letter-spacing:var(--public-section-tracking);line-height:var(--public-section-leading);color:var(--green);font-variant-numeric:tabular-nums}
        .vl-live-health-options{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 14px}
        .vl-live-health-options button{min-height:var(--tap-min);border:0;border-radius:var(--pill-r);padding:8px 14px;background:var(--public-hover-surface);color:var(--green);font-size:var(--public-supporting-size);font-weight:600;line-height:1.3} .vl-live-health-options :global(button[data-wcs="components-vayuloklive"]){min-height:var(--tap-min);border:0;border-radius:var(--pill-r);padding:8px 14px;background:var(--public-hover-surface);color:var(--green);font-size:var(--public-supporting-size);font-weight:600;line-height:1.3}
        .vl-live-health-options button[aria-pressed=true]{background:var(--lime)} .vl-live-health-options :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){background:var(--lime)}
        .vl-live-air-health .vl-live-expand-label,.vl-live-health-advice .vl-live-air-health-persona,.vl-live-health-advice .vl-live-air-health-text{color:var(--green)}
        .vl-live-health-advice{padding-bottom:8px;overflow-wrap:anywhere}
        @media(max-width:860px){.vl-live-integrated-utilities{grid-template-columns:minmax(0,1fr);gap:24px}.vl-live-integrated-utilities>.vl-live-tool-panel+.vl-live-tool-panel{border-inline-start:0;padding-inline-start:0;border-top:1px solid var(--hair);padding-top:24px}}
        @media(max-width:480px){.vl-live-integrated-utilities .vl-live-world-pair,.vl-live-integrated-utilities .vl-live-fx-pair{grid-template-columns:minmax(0,1fr);gap:12px}.vl-live-integrated-utilities .vl-live-tool-swap{justify-self:center;margin:0;transform:rotate(90deg)}}

        /* Approved final Nano Climate visual language. Keep the shared hero and
           Google search behaviour intact; scope every override to this workspace. */
        .vl-live-mode-icon{width:20px;height:20px;flex:0 0 20px;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
        .vl-live-period-label{font-size:var(--public-meta-size);color:var(--muted);margin-bottom:6px}
        /* History keeps the actual provider-supported ranges and shared pill controls. */
        .vl-live-clock-layout #vl-live-air-forecast-title,.vl-live-clock-layout #vl-live-air-history-title,.vl-live-clock-layout #vl-live-weather-history-title{border-inline-start:0;padding-inline-start:0;margin:0 0 14px;color:var(--public-heading);text-wrap:balance}
        .vl-live-clock-layout .vl-live-section[aria-labelledby="vl-live-air-history-title"] .vl-live-air-range :global(.vl-ui-compact-pill),.vl-live-clock-layout .vl-live-section[aria-labelledby="vl-live-weather-history-title"] :global(.vl-ui-compact-pill){border:0;border-radius:9999px;background:var(--public-bg);box-shadow:inset 0 0 0 1px var(--public-hairline);padding-inline:14px;min-height:var(--tap-min);font-weight:600}
        .vl-live-clock-layout .vl-live-section[aria-labelledby="vl-live-air-history-title"] .vl-live-air-range :global(.vl-ui-compact-pill.is-active){background:var(--public-brand-lime);color:var(--public-brand-green);box-shadow:none}
        .vl-live-clock-layout .vl-live-section[aria-labelledby="vl-live-air-history-title"] .vl-live-air-range :global(.vl-ui-compact-pill:not(.is-active):hover),.vl-live-clock-layout .vl-live-section[aria-labelledby="vl-live-weather-history-title"] :global(.vl-ui-compact-pill:hover){background:var(--public-hover-surface)}

        .vl-live-clock-layout .vl-live-air-range{flex-wrap:wrap;overflow:visible;gap:6px;max-width:100%}
        .vl-live-clock-layout .vl-live-air-range :global(.vl-ui-compact-pill),.vl-live-clock-layout .vl-live-health-options button{border:0;border-radius:8px;background:#f3f5f0;box-shadow:none;font-weight:600;white-space:normal;line-height:1.3;min-height:var(--tap-min)} .vl-live-clock-layout .vl-live-health-options :global(button[data-wcs="components-vayuloklive"]){border:0;border-radius:8px;background:#f3f5f0;box-shadow:none;font-weight:600;white-space:normal;line-height:1.3;min-height:var(--tap-min)}
        .vl-live-clock-layout .vl-live-air-range :global(.vl-ui-compact-pill.is-active),.vl-live-clock-layout .vl-live-health-options button[aria-pressed=true]{border:0;background:var(--lime);box-shadow:none;color:var(--green)} .vl-live-clock-layout .vl-live-health-options :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){border:0;background:var(--lime);box-shadow:none;color:var(--green)}
        .vl-live-clock-layout .vl-live-air-range :global(.vl-ui-compact-pill:not(.is-active):hover),.vl-live-clock-layout .vl-live-health-options button[aria-pressed=false]:hover{background:var(--public-hover-surface)} .vl-live-clock-layout .vl-live-health-options :global(button[data-wcs="components-vayuloklive"][aria-pressed=false]:hover){background:var(--public-hover-surface)}
        /* Optional Route uses the same shared search shell as world time. */
        .vl-live-clock-layout .vl-live-suggestion-panel{border-top:0;border-radius:0 0 var(--public-search-shell-radius) var(--public-search-shell-radius);box-shadow:var(--public-picker-panel-shadow)}
        .vl-live-clock-layout .vl-live-suggestion-count{border:0}
        .vl-live-clock-layout .vl-live-amount-line{border:0;border-radius:8px;background:#f3f5f0;padding:0 12px}
        .vl-live-clock-layout .vl-live-amount-line:focus-within{outline:2px solid var(--green);outline-offset:1px}
        .vl-live-clock-layout .vl-live-air-context,.vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-trend-grid,.vl-live-clock-layout .vl-live-air-health,.vl-live-clock-layout .vl-live-more-weather,.vl-live-clock-layout .vl-live-tools{border:0}
        .vl-live-clock-layout .vl-live-current-grid>.vl-live-section+.vl-live-section,.vl-live-clock-layout .vl-live-trend-grid>.vl-live-section+.vl-live-section,.vl-live-clock-layout .vl-live-integrated-utilities>.vl-live-tool-panel+.vl-live-tool-panel{border:0;padding-inline-start:0}
        .vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-trend-grid,.vl-live-clock-layout .vl-live-integrated-utilities{gap:40px;padding-block:28px}
        .vl-live-clock-layout .vl-live-air-pollutant-list,.vl-live-clock-layout .vl-live-wx-grid{gap:14px 20px}
        .vl-live-clock-layout .vl-live-air-pollutant-row:nth-child(n),.vl-live-clock-layout .vl-live-wx-grid-item:nth-child(n){border:0;padding:10px 0}
        .vl-live-clock-layout .vl-live-time-difference,.vl-live-clock-layout .vl-live-fx-result{border:0}
        .vl-live-clock-layout .vl-live-wx-history{margin-top:12px}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-air-forecast-head{display:block;margin-bottom:0}
        .vl-live-clock-layout .vl-live-wx-daily-list>li{border:0}
        .vl-live-clock-layout .vl-live-wx-daily-icon,.vl-live-clock-layout .vl-live-wx-daily-icon-spacer{width:42px;height:42px}
        .vl-live-clock-layout .vl-live-wx-daily-row{grid-template-columns:42px minmax(0,1fr);grid-template-areas:'icon day' 'temp temp' 'cond cond' 'rain rain';padding:10px 6px}
        .vl-live-clock-layout .vl-live-wx-daily-temp,.vl-live-clock-layout .vl-live-wx-daily-rain{justify-self:start;text-align:start}
        .vl-live-clock-layout .vl-live-wx-daily-temp{font-size:var(--vl-card-heading-size);color:var(--green)}
        @media(max-width:860px){.vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-trend-grid,.vl-live-clock-layout .vl-live-integrated-utilities{gap:28px}.vl-live-clock-layout .vl-live-current-grid>.vl-live-section+.vl-live-section,.vl-live-clock-layout .vl-live-trend-grid>.vl-live-section+.vl-live-section,.vl-live-clock-layout .vl-live-integrated-utilities>.vl-live-tool-panel+.vl-live-tool-panel{padding-top:0}}
        @media(max-width:767px){.vl-live-clock-layout .vl-live-air-pollutant-list,.vl-live-clock-layout .vl-live-wx-grid{gap:8px 12px}}
        @media(max-width:279px){.vl-live-mode-icon{width:16px;height:16px;flex-basis:16px}}
        @media(forced-colors:active){.vl-live-clock-layout .vl-live-air-toggle-btn.is-active,.vl-live-clock-layout .vl-live-air-range :global(.vl-ui-compact-pill.is-active),.vl-live-clock-layout .vl-live-health-options button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-2px}}

        /* Homepage typography and approved desktop/rail design. */
        .vl-live-shell{max-width:var(--public-content-max)}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section-title,.vl-live-utility-heading,.vl-live-clock-layout .vl-live-wx-daily>.vl-live-section-title{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading)}
        .vl-live-clock-layout .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-wx-grid-v{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-live-clock-layout .vl-live-air-pollutant-value small{font-size:var(--public-meta-size);letter-spacing:0}
        .vl-live-clock-layout .vl-live-current-weather-icon{width:64px;height:64px}
        .vl-live-index-choice{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}
        .vl-live-index-choice button{border:0;border-radius:8px;padding:8px 12px;min-height:44px;background:#f3f5f0;color:var(--green);font-size:var(--public-supporting-size);font-weight:600} .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"]){border:0;border-radius:8px;padding:8px 12px;min-height:44px;background:#f3f5f0;color:var(--green);font-size:var(--public-supporting-size);font-weight:600}
        .vl-live-index-choice button[aria-pressed=true]{background:var(--lime)} .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){background:var(--lime)}
        .vl-live-inline-guide{margin-top:16px}.vl-live-inline-guide .vl-live-aqi-bands{padding:0;border:0}
        .vl-live-inline-guide .vl-live-aqi-band-list{display:flex;flex-wrap:wrap;gap:6px 12px}
        .vl-live-inline-guide .vl-live-aqi-band{border:0;padding:4px 0;min-width:0;font-size:var(--public-meta-size)}
        .vl-live-outlook{display:flex;align-items:baseline;gap:6px 12px;flex-wrap:wrap;background:var(--public-hover-surface);border-radius:8px;padding:12px;margin-top:12px;color:var(--green)}
        .vl-live-outlook span,.vl-live-outlook small{font-size:var(--public-meta-size)}
        .vl-live-outlook strong{font-size:var(--public-card-size);font-weight:var(--public-card-weight)}
        .vl-live-loading-space{min-height:180px;display:flex;align-items:center;color:var(--muted)}
        .vl-live-clock-layout .vl-live-wx-daily-list{gap:8px;padding:4px 4px 12px}
        .vl-live-clock-layout .vl-live-wx-daily-list>li{flex:1 0 122px;min-width:122px;border:0;scroll-snap-align:start}
        .vl-live-wx-daily-choice{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;width:100%;height:100%;min-height:156px;padding:12px 8px;background:#f3f5f0;border:0;border-radius:8px;color:var(--green);text-align:center;overflow-wrap:anywhere}
        .vl-live-wx-daily-choice[aria-pressed=true]{background:var(--lime)}
        .vl-live-wx-daily-choice:not([aria-pressed=true]):hover{background:var(--public-hover-surface)}
        .vl-live-wx-daily-choice .vl-live-wx-daily-day{font-size:var(--public-supporting-size);font-weight:600}
        .vl-live-wx-daily-choice .vl-live-wx-daily-cond,.vl-live-wx-daily-choice>small{font-size:var(--public-meta-size);font-weight:400}
        .vl-live-daily-temps{display:flex;align-items:baseline;gap:8px;font-size:var(--public-card-size);font-variant-numeric:tabular-nums}
        .vl-live-daily-temps small{font-size:var(--public-data-size);color:var(--body)}
        .vl-live-selected-day{margin-top:16px}
        .vl-live-selected-day>h3{font-size:var(--public-card-size);font-weight:var(--public-card-weight);color:var(--public-heading);margin:0 0 12px}
        .vl-live-day-periods{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
        .vl-live-day-periods>.vl-live-open-period{min-width:0;background:#f3f5f0;border:0;border-radius:8px;padding:16px}
        .vl-live-day-periods .vl-live-open-metrics>div{border:0}
        .vl-live-day-periods .vl-live-open-heading{color:var(--public-heading);font-size:var(--public-card-size);line-height:var(--public-card-leading)}
        @media(max-width:767px){.vl-live-clock-layout .vl-live-trend-grid .vl-live-section-title,.vl-live-utility-heading,.vl-live-clock-layout .vl-live-wx-daily>.vl-live-section-title{font-size:var(--public-mobile-section-size)} .vl-live-clock-layout .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-wx-grid-v{font-size:var(--public-data-size)}}
        @media(max-width:560px){.vl-live-day-periods{grid-template-columns:minmax(0,1fr)}}
        @media(forced-colors:active){.vl-live-index-choice button[aria-pressed=true],.vl-live-wx-daily-choice[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-2px}}
        /* Reflow by the actual card width, not just viewport width. Homepage
           display type belongs to section titles; use its card/data roles for readings. */
        .vl-live-clock-layout .vl-live-section,.vl-live-clock-layout .vl-live-current-grid>*,.vl-live-clock-layout .vl-live-trend-grid>*,.vl-live-clock-layout .vl-live-integrated-utilities>*,.vl-live-clock-layout .vl-live-air-gauge-meta,.vl-live-clock-layout .vl-live-air-gauge-row>*,.vl-live-clock-layout .vl-live-local-datetime{min-width:0;max-width:100%}
        .vl-live-clock-layout .vl-live-section-title,.vl-live-clock-layout .vl-live-air-pollutants-title,.vl-live-clock-layout .vl-live-utility-heading,.vl-live-clock-layout .vl-live-air-context-item strong,.vl-live-clock-layout .vl-live-air-gauge-word,.vl-live-clock-layout .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-wx-grid-v,.vl-live-clock-layout .vl-live-wx-period-summary,.vl-live-clock-layout .vl-live-wn3-metrics li,.vl-live-clock-layout .vl-live-open-metrics>div,.vl-live-clock-layout .vl-live-expand-label,.vl-live-clock-layout .vl-live-air-context-item time{overflow-wrap:anywhere;white-space:normal;word-break:normal}
        .vl-live-clock-layout .vl-live-air-pollutant-list,.vl-live-clock-layout .vl-live-wx-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,136px),1fr))}
        .vl-live-clock-layout .vl-live-wn3-metrics,.vl-live-clock-layout .vl-live-open-metrics{grid-template-columns:repeat(auto-fit,minmax(min(100%,116px),1fr))}
        .vl-live-clock-layout .vl-live-air-context-item strong{overflow:visible;text-overflow:clip}
        .vl-live-clock-layout .vl-live-air-gauge-word{max-width:100%}
        .vl-live-clock-layout .vl-live-daily-temps{flex-wrap:wrap;justify-content:center;line-height:var(--public-card-leading);gap:4px 8px}
        .vl-live-clock-layout .vl-live-wx-daily-choice{max-width:100%;min-width:0;white-space:normal}
        .vl-live-clock-layout .vl-live-air-range :global(.vl-ui-compact-pill),.vl-live-clock-layout .vl-live-index-choice button{max-width:100%;overflow-wrap:anywhere} .vl-live-clock-layout .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"]){max-width:100%;overflow-wrap:anywhere}
        /* Match all visible forecast/history period selectors and chart dropdowns
           to the already approved flat search and rounded control treatment.
           The shared dropdown and legacy-map presentation remain unchanged. */
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-air-range :global(.vl-ui-compact-pill),.vl-live-clock-layout .vl-live-trend-grid .vl-live-section :global(.vl-ui-compact-pill){border:0;border-radius:9999px;background:var(--public-bg);color:var(--public-brand-green);box-shadow:inset 0 0 0 1px var(--public-hairline);padding-inline:14px;min-height:var(--tap-min);font-weight:600}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-air-range :global(.vl-ui-compact-pill.is-active){background:var(--public-brand-lime);box-shadow:none}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section :global(.vl-ui-compact-pill:not(.is-active):hover){background:var(--public-hover-surface)}
        .vl-live-clock-layout .vl-live-trend-grid :global(.public-picker-trigger){min-height:var(--public-search-compact-height);border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);background:transparent;color:var(--public-brand-green);font-size:var(--public-supporting-size);font-weight:var(--public-body-weight)}
        @media(forced-colors:active){.vl-live-clock-layout .vl-live-trend-grid :global(.public-picker-search:focus-within),.vl-live-clock-layout .vl-live-trend-grid .vl-live-air-range :global(.vl-ui-compact-pill.is-active){outline:2px solid Highlight;outline-offset:-2px}}

        .vl-live-clock-layout .vl-live-world-datetime strong,.vl-live-clock-layout .vl-live-fx-result>strong,.vl-live-clock-layout .vl-live-time-difference>strong{max-width:100%;white-space:normal;overflow-wrap:anywhere;font-size:var(--public-card-size);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        @media(max-width:480px){.vl-live-clock-layout .vl-live-air-context-item.is-location,.vl-live-clock-layout .vl-live-air-context-item.is-time{flex:1 1 auto;justify-content:flex-start}.vl-live-clock-layout .vl-live-local-datetime{align-items:flex-start;text-align:start}.vl-live-clock-layout .vl-live-air-gauge-row{grid-template-columns:minmax(0,1fr)}.vl-live-clock-layout .vl-live-air-gauge-meta{grid-area:auto;text-align:start}.vl-live-clock-layout .vl-live-air-summary-meta{justify-content:flex-start;text-align:start}}
        /* Legacy utility searches still position their mic inside the field. */
        .vl-live-map-search,.vl-live-search,.vl-live-search-field{max-width:100%;min-width:0}
        /* Currency code ("USD") never splits; the amount input shrinks instead. */
        .vl-live-amount-line>input{flex:1 1 0;width:auto;min-width:0}
        .vl-live-amount-line>small{flex:none;white-space:nowrap;overflow-wrap:normal;word-break:keep-all}
        /* Final homepage-aligned reading hierarchy. Scope to the climate content,
           never the shared hero or homepage. Narrow cards reflow by available width. */
        .vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-trend-grid,.vl-live-clock-layout .vl-live-integrated-utilities{align-items:start;gap:clamp(20px,3vw,36px);padding-block:20px}
        .vl-live-clock-layout .vl-live-current-grid>.vl-live-section,.vl-live-clock-layout .vl-live-trend-grid>.vl-live-section{align-self:start}
        .vl-live-clock-layout .vl-live-air-gauge-row.is-weather{align-items:start;gap:16px;padding:4px 0 12px} .vl-live-clock-layout :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather){align-items:start;gap:16px;padding:4px 0 12px}
        .vl-live-clock-layout .vl-live-air-gauge-row.is-weather .vl-live-air-gauge-meta{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'condition icon' 'summary summary';align-items:center;gap:8px 10px;text-align:start} .vl-live-clock-layout :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-meta{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'condition icon' 'summary summary';align-items:center;gap:8px 10px;text-align:start}
        .vl-live-clock-layout .vl-live-air-gauge-row.is-weather .vl-live-air-gauge-word{grid-area:condition;text-align:start;line-height:var(--public-card-leading)} .vl-live-clock-layout :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-word{grid-area:condition;text-align:start;line-height:var(--public-card-leading)}
        .vl-live-clock-layout .vl-live-air-gauge-row.is-weather .vl-live-current-weather-icon{grid-area:icon;width:48px;height:48px;max-width:100%;margin:0;object-fit:contain} .vl-live-clock-layout :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-current-weather-icon{grid-area:icon;width:48px;height:48px;max-width:100%;margin:0;object-fit:contain}
        .vl-live-clock-layout .vl-live-air-gauge-row.is-weather .vl-live-air-summary-meta{grid-area:summary;justify-content:flex-start;text-align:start;margin:0} .vl-live-clock-layout :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-summary-meta{grid-area:summary;justify-content:flex-start;text-align:start;margin:0}
        .vl-live-clock-layout .vl-live-air-aqi-unit{line-height:1.4;white-space:normal}
        .vl-live-clock-layout .vl-live-wx-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px 20px}
        .vl-live-clock-layout .vl-live-wx-grid-item:nth-child(n){padding:8px 0;gap:6px}
        .vl-live-clock-layout .vl-live-wx-grid-v,.vl-live-clock-layout .vl-live-air-pollutant-value{font-size:var(--public-card-size);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-live-wx-grid-detail{display:block;margin-top:3px;font-size:var(--public-meta-size);font-weight:400;line-height:1.4;letter-spacing:0;color:var(--muted)}
        .vl-live-clock-layout .vl-live-wn3-outlook{min-width:0;margin-top:0;padding:16px;border-radius:var(--public-card-radius);gap:12px}
        .vl-live-clock-layout .vl-live-wn3-head h2{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-live-clock-layout .vl-live-wn3-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));overflow:visible;gap:8px;padding:0}
        .vl-live-clock-layout .vl-live-wn3-metrics li{min-width:0;max-width:100%;white-space:normal}
        .vl-live-clock-layout .vl-live-wn3-metrics li>strong,.vl-live-clock-layout .vl-live-open-metrics dd{font-size:var(--public-data-size);line-height:1.4;white-space:normal;overflow-wrap:anywhere;letter-spacing:0}
        .vl-live-clock-layout .vl-live-open-metrics{grid-template-columns:repeat(auto-fit,minmax(min(100%,144px),1fr));gap:8px 16px}
        .vl-live-clock-layout .vl-live-day-periods .vl-live-open-heading,.vl-live-clock-layout .vl-live-selected-day>h3{line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-live-clock-layout #vl-live-weather-forecast-title{border-inline-start:0;padding-inline-start:0;margin:0 0 14px;text-wrap:balance;color:var(--public-heading)}
        /* One horizontally scrolling card per available day, with a shared
           temperature scale. Selection still owns the single day/night detail block. */
        .vl-live-clock-layout .vl-live-wx-daily{min-width:0;max-width:100%}
        .vl-live-clock-layout .vl-live-wx-daily-list{display:flex;align-items:stretch;width:max-content;max-width:none;gap:8px;overflow:visible;padding:0;margin:0;list-style:none;scroll-snap-type:none;touch-action:auto}
        .vl-live-clock-layout .vl-live-wx-daily-list>li{width:112px;min-width:0;max-width:none;flex:0 0 112px;overflow:visible;border:0;border-radius:0;scroll-snap-align:start}
        .vl-live-clock-layout .vl-live-wx-daily-choice{display:flex;flex-direction:column;justify-content:flex-start;align-items:center;gap:6px;width:100%;height:100%;min-width:0;max-width:100%;min-height:178px;padding:10px 6px;text-align:center;white-space:normal;overflow-wrap:anywhere;background:var(--public-bg);border:0;border-radius:0;color:var(--public-heading);transition:background-color .15s ease}
        .vl-live-clock-layout .vl-live-wx-daily-choice>*{min-width:0;max-width:100%}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-wx-daily-day{color:var(--public-heading);font-size:var(--public-supporting-size);font-weight:600;line-height:var(--public-body-leading);overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-wx-daily-icon,.vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-wx-daily-icon-spacer{width:32px;height:32px;flex:0 0 32px;object-fit:contain}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-wx-daily-cond{white-space:normal;overflow:visible;text-overflow:clip;font-size:var(--public-meta-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);color:var(--public-muted);overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-daily-temps{display:flex;flex-direction:column;align-items:center;gap:4px;width:100%;min-width:0;margin-top:auto;white-space:normal;font-variant-numeric:tabular-nums}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-daily-temps small{order:1;font-size:var(--public-meta-size);font-weight:var(--public-body-weight);color:var(--public-muted);overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-daily-temps strong{order:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-brand-green);overflow-wrap:anywhere}
        .vl-live-daily-range{display:block;position:relative;order:2;width:100%;height:5px;min-width:0;background:var(--public-hairline);border-radius:var(--pill-r);overflow:hidden}
        .vl-live-daily-range>span{display:block;position:absolute;inset-block:0;background:var(--public-brand-lime);border-radius:var(--pill-r)}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-wx-daily-rain-chance{font-size:var(--public-meta-size);font-weight:var(--public-body-weight);color:var(--public-muted);white-space:normal;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-wx-daily-choice[aria-pressed=true]{background:var(--public-bg);box-shadow:inset 0 -3px 0 var(--public-brand-lime)}
        .vl-live-clock-layout .vl-live-wx-daily-choice:hover{background:var(--public-hover-surface);transform:none}
        .vl-live-clock-layout .vl-live-wx-daily-choice:focus-visible{outline:2px solid var(--green);outline-offset:-2px;transform:none}
        /* Current weather only: match Home's typography, balanced columns and
           white, unboxed metrics. Independent of the Air/Weather tab styling. */
        .vl-live-clock-layout .vl-live-current-grid.vl-live-weather-reading{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:clamp(24px,4.3vw,56px)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-section[aria-labelledby$='today-title']>.vl-live-section-title,.vl-live-clock-layout .vl-live-weather-reading .vl-live-air-pollutants-title{border-inline-start:0;padding-inline-start:0;margin:0 0 14px;text-wrap:balance;color:var(--public-heading)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-gauge-row.is-weather{grid-template-columns:minmax(0,1fr);gap:12px;padding:0 0 14px} .vl-live-clock-layout .vl-live-weather-reading :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather){grid-template-columns:minmax(0,1fr);gap:12px;padding:0 0 14px}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-weather-temperature{display:flex;align-items:center;flex-wrap:wrap;gap:12px;min-width:0;max-width:100%}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-gauge-row.is-weather .vl-live-current-weather-icon{width:48px;height:48px;flex:0 0 48px;object-fit:contain;margin:0} .vl-live-clock-layout .vl-live-weather-reading :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-current-weather-icon{width:48px;height:48px;flex:0 0 48px;object-fit:contain;margin:0}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-aqi-number{font-size:var(--public-hero-size);font-weight:var(--public-hero-weight);line-height:var(--public-hero-leading);letter-spacing:var(--public-hero-tracking)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-aqi-unit{font-size:var(--public-meta-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:0;text-transform:none;color:var(--public-muted)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-gauge-row.is-weather .vl-live-air-gauge-meta{display:flex;flex-direction:column;align-items:flex-start;gap:8px;text-align:start} .vl-live-clock-layout .vl-live-weather-reading :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-meta{display:flex;flex-direction:column;align-items:flex-start;gap:8px;text-align:start}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-gauge-row.is-weather .vl-live-air-gauge-word{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading)} .vl-live-clock-layout .vl-live-weather-reading :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-word{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-summary-meta{font-size:var(--public-supporting-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);color:var(--public-body)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-summary-chip strong{font-weight:var(--public-body-weight);color:inherit}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 24px;border:0;background:var(--public-bg)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-item:nth-child(n){grid-template-columns:minmax(0,1fr);grid-template-areas:'icon' 'label' 'value';gap:4px;align-content:start;padding:0;border:0;border-radius:0;background:var(--public-bg)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-weather-metric-icon{grid-area:icon;width:22px;height:22px;fill:none;stroke:var(--public-brand-green);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;margin-bottom:4px}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-k{font-size:var(--public-supporting-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-v{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading);font-variant-numeric:tabular-nums;white-space:normal;overflow-wrap:anywhere}
        @media(max-width:860px){.vl-live-clock-layout .vl-live-current-grid.vl-live-weather-reading{grid-template-columns:minmax(0,1fr);gap:28px}}
        @media(max-width:767px){
          .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-aqi-number{font-size:var(--public-mobile-hero-size)}
          .vl-live-clock-layout .vl-live-weather-reading .vl-live-air-gauge-row.is-weather .vl-live-air-gauge-word,.vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-v{font-size:var(--public-mobile-card-size)} .vl-live-clock-layout .vl-live-weather-reading :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-word{font-size:var(--public-mobile-card-size)}
          .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid{gap:16px}
        }
        @media(max-width:319px){.vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid{grid-template-columns:minmax(0,1fr)}}

        /* Keep currency codes and dropdowns contained at hover/focus; wrap names,
           not codes, and do not use a wider floating menu outside its column. */
        .vl-live-clock-layout .vl-live-time-input .vl-live-amount-line{display:grid;grid-template-columns:minmax(0,1fr) max-content;align-items:center;gap:8px;min-width:0;max-width:100%;box-sizing:border-box}
        .vl-live-clock-layout .vl-live-time-input .vl-live-amount-line>input{width:100%;min-width:0;max-width:100%;box-sizing:border-box;font-size:var(--public-card-size);line-height:var(--public-card-leading)}
        .vl-live-clock-layout .vl-live-time-input .vl-live-amount-line>small{display:block;justify-self:end;white-space:nowrap;overflow-wrap:normal;word-break:keep-all;line-height:1.4;font-size:var(--public-supporting-size)}
        .vl-live-clock-layout .vl-live-world-datetime strong,.vl-live-clock-layout .vl-live-fx-result>strong,.vl-live-clock-layout .vl-live-time-difference>strong{font-size:var(--public-card-size);line-height:var(--public-card-leading);font-variant-numeric:tabular-nums}
        .vl-live-clock-layout .vl-live-air-summary-meta>*{max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-freshness{max-width:100%;white-space:normal;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-wx-grid-detail{white-space:normal;overflow-wrap:break-word}
        @media(max-width:279px){.vl-live-clock-layout .vl-live-time-input .vl-live-amount-line{padding-inline:6px;gap:4px}.vl-live-clock-layout .vl-live-air-gauge-row.is-weather .vl-live-air-gauge-meta{grid-template-columns:minmax(0,1fr);grid-template-areas:'icon' 'condition' 'summary'} .vl-live-clock-layout :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-gauge-meta{grid-template-columns:minmax(0,1fr);grid-template-areas:'icon' 'condition' 'summary'}}
        .vl-live-clock-layout .vl-live-fx-picker :global(.public-picker-panel){width:100%;min-width:0;max-width:100%;inset-inline:0}
        .vl-live-clock-layout .vl-live-fx-picker :global(.public-picker-list button>span){min-width:0;white-space:normal;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-fx-picker :global(.public-picker-currency-code){white-space:nowrap;flex:0 0 auto}
        /* Utilities follow Home's flat search fields and stacked, balanced pair layout.
           Scope changes to the visible time/currency tools; the optional route tool is untouched. */
        .vl-live-clock-layout .vl-live-integrated-utilities{grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(24px,4.3vw,56px);align-items:start;background:var(--public-bg)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-utility-heading{margin:0 0 24px;color:var(--public-heading);text-wrap:balance}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-utility-heading svg{color:var(--public-brand-green)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-pair,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-pair{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:16px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-place,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-side{display:flex;flex-direction:column;gap:8px;min-width:0;max-width:100%}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-swap{justify-self:center;align-self:center;margin:0;transform:rotate(90deg);background:var(--public-brand-lime);color:var(--public-brand-green);border-radius:50%}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-place:last-child .vl-live-world-datetime{margin:4px 0 0;gap:4px;padding:0;border:0;background:transparent}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result>strong{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-brand-green);font-variant-numeric:tabular-nums}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime small,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-place-selection,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result>small{font-size:var(--public-meta-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);color:var(--public-muted);overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input{margin:0;gap:4px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line{border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);padding:0 10px;background:transparent}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line:focus-within{outline:none;box-shadow:var(--public-search-focus-shadow)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line>input{min-height:var(--public-search-compact-height);font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-brand-green)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line>input:focus-visible{outline:none}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-picker :global(.public-picker-trigger){min-height:var(--public-search-compact-height);border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);background:transparent;color:var(--public-brand-green);font-size:var(--public-supporting-size);font-weight:var(--public-body-weight)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result{margin:0;padding:4px 0 0;min-height:0;gap:4px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-difference{margin:16px 0 0;padding:0;gap:4px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-difference>strong{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-brand-green)}
        @media(max-width:860px){.vl-live-clock-layout .vl-live-integrated-utilities{grid-template-columns:minmax(0,1fr);gap:40px}}
        @media(max-width:767px){.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result>strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line>input{font-size:var(--public-mobile-section-size)}}
        @media(max-width:279px){.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line{padding-inline:4px;gap:4px}.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result>strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line>input{font-size:var(--public-mobile-card-size);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}}
        @media(forced-colors:active){.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line:focus-within,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-picker :global(.public-picker-search:focus-within){outline:2px solid Highlight;outline-offset:-2px}}

        .vl-live-clock-layout .vl-live-air-pollutant-info:hover,.vl-live-clock-layout .vl-live-air-pollutant-info:focus-visible{transform:none;box-shadow:none}
        @media(max-width:767px){.vl-live-clock-layout .vl-live-wx-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,132px),1fr))}.vl-live-clock-layout .vl-live-wx-grid-v,.vl-live-clock-layout .vl-live-air-pollutant-value{font-size:var(--public-data-size);line-height:1.4}.vl-live-clock-layout .vl-live-wn3-metrics{grid-template-columns:repeat(auto-fit,minmax(min(100%,136px),1fr))}}


        /* Current-reading hierarchy uses the same type roles as Home, not
           a second display scale. Keep this isolated from trends and utilities. */
        .vl-live-clock-layout .vl-live-reading-header{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px 16px;min-width:0;margin:0 0 24px}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-context{display:block;min-width:0;margin:0;padding:0;border:0}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-context-item.is-location{display:block;min-width:0}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-context-item strong{color:var(--public-brand-green);font-size:24px;font-size:clamp(24px,6cqw,32px);font-weight:var(--public-section-weight);line-height:1.15;letter-spacing:-.025em;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-location-address{display:block;font-size:var(--public-meta-size);font-weight:var(--public-body-weight);color:var(--public-muted);line-height:var(--public-body-leading);white-space:normal;overflow-wrap:anywhere}
        /* One connected capsule with an animated selection. Keep the legacy rollback layout and shared search unchanged. */
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle{position:relative;isolation:isolate;box-sizing:border-box;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));justify-self:end;width:264px;max-width:100%;min-width:0;gap:0;padding:4px;margin:0;border:0;border-radius:999px;background:var(--public-hover-surface);box-shadow:none}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-mode-indicator{position:absolute;z-index:0;inset-block:4px;inset-inline-start:4px;width:calc((100% - 8px) / 2);border-radius:999px;background:var(--public-brand-lime);pointer-events:none;transition:inset-inline-start .2s ease}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle[data-selected-mode="weather"] .vl-live-mode-indicator{inset-inline-start:50%}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn{position:relative;z-index:1;box-sizing:border-box;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px;width:100%;height:auto;min-width:0;min-height:48px;padding:8px 6px;border:0;border-radius:999px;background:transparent;box-shadow:none;color:var(--public-brand-green);font-family:var(--font-sans);font-size:var(--public-supporting-size);font-weight:600;line-height:1.25;letter-spacing:0;white-space:normal;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn.is-active{background:transparent;color:var(--public-brand-green);border:0;box-shadow:none}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn:hover:not(.is-active){background:transparent;box-shadow:none}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-mode-icon{width:24px;height:24px;flex:0 0 24px;display:block;pointer-events:none}
        .vl-live-clock-layout .vl-live-reading-header .vl-live-mode-label{min-width:0;max-width:100%;overflow-wrap:anywhere}
        @media(prefers-reduced-motion:reduce){.vl-live-clock-layout .vl-live-reading-header .vl-live-mode-indicator{transition:none}}
        /* Ordinary media queries also cover older WebViews without container queries. */
        @media(max-width:600px){.vl-live-clock-layout .vl-live-reading-header{grid-template-columns:minmax(0,1fr);gap:8px}.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle{justify-self:start;width:100%}}
        @container(max-width:540px){.vl-live-clock-layout .vl-live-reading-header{grid-template-columns:minmax(0,1fr);gap:8px}.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle{justify-self:start;width:100%}}
        @media(max-width:252px){.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle{grid-template-columns:minmax(0,1fr)}.vl-live-clock-layout .vl-live-reading-header .vl-live-mode-indicator{display:none}.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn.is-active{background:var(--public-brand-lime)}}
        @container(max-width:220px){.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle{grid-template-columns:minmax(0,1fr)}.vl-live-clock-layout .vl-live-reading-header .vl-live-mode-indicator{display:none}.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn.is-active{background:var(--public-brand-lime)}}
        @media(forced-colors:active){.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn.is-active{outline:2px solid Highlight;outline-offset:-2px}}
        .vl-live-clock-layout .vl-live-current-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(24px,4.3vw,56px);padding-block:0 24px}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-section[aria-labelledby$='today-title']>.vl-live-section-title,.vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutants-title{border-inline-start:0;padding-inline-start:0;margin:0 0 14px;color:var(--public-heading);text-wrap:balance}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-gauge-row.is-air{grid-template-columns:minmax(0,1fr);align-items:start;gap:12px;padding:0 0 14px} .vl-live-clock-layout .vl-live-current-grid :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air){grid-template-columns:minmax(0,1fr);align-items:start;gap:12px;padding:0 0 14px}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-aqi-number{font-size:var(--public-hero-size);font-weight:var(--public-hero-weight);line-height:var(--public-hero-leading);letter-spacing:var(--public-hero-tracking)}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-aqi-unit{font-size:var(--public-meta-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:0;text-transform:none}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-gauge-word{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);text-align:start}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-summary-meta{justify-content:flex-start;text-align:start}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-list{grid-template-columns:minmax(0,1fr);gap:0}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) minmax(0,1fr) 44px;grid-template-areas:'label value info';align-items:center;gap:8px;border:0;border-bottom:1px solid var(--public-hairline);padding:8px 0;background:var(--public-bg)}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row:last-child{border-bottom:0}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-label,.vl-live-clock-layout .vl-live-current-grid .vl-live-wx-grid-k{font-size:var(--public-supporting-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body)}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-current-grid .vl-live-wx-grid-v{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value{justify-self:end;text-align:end}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value small{display:inline;margin:0;font-size:var(--public-meta-size);font-weight:var(--public-body-weight);color:var(--public-muted);letter-spacing:0}
        @media(max-width:860px){.vl-live-clock-layout .vl-live-current-grid{grid-template-columns:minmax(0,1fr);gap:28px}}
        @media(max-width:767px){
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-aqi-number{font-size:var(--public-mobile-hero-size)}
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-gauge-word,.vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-current-grid .vl-live-wx-grid-v{font-size:var(--public-mobile-card-size)}
        }
        @media(max-width:319px){
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) 44px;grid-template-areas:'label info' 'value value'}
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value{justify-self:start;text-align:start}
        }
        @media(max-width:279px){
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-aqi-number{font-size:clamp(18px,12vw,28px)}
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-current-grid .vl-live-wx-grid-v{font-size:var(--public-data-size)}
        }

        /* Standalone hero above the application. The map shares only the current-reading
           row on desktop; search, location and all later content use the full measure. */
        .vl-live-connected-workspace{display:grid;grid-template-columns:minmax(0,1fr);grid-template-areas:'search' 'location' 'current' 'map' 'details' 'content';gap:0;max-width:var(--public-content-max);width:100%;margin:0 auto;padding-inline:var(--public-safe-gutter-left) var(--public-safe-gutter-right);align-items:start;min-width:0}
        .vl-live-connected-workspace .nc-v15-hero-left>.vl-live-map-search{grid-area:search;min-width:0;width:100%;max-width:none;margin:0 0 18px}
        .vl-live-connected-workspace .nc-v15-hero-left>.vl-live-workspace-location{grid-area:location;min-width:0;max-width:100%;container-type:inline-size}
        .vl-live-connected-workspace>.vl-live-current-slot{grid-area:current;min-width:0;max-width:100%;container-type:inline-size}
        .vl-live-connected-workspace>.vl-live-shell{grid-area:content;width:100%;max-width:none;margin:0;padding:0 0 24px;min-width:0;container-type:inline-size}
        .vl-live-legacy-workspace .nc-v15-hero-left>.vl-live-workspace-location{max-width:var(--public-content-max);margin:auto;padding-inline:var(--public-safe-gutter-left) var(--public-safe-gutter-right)}
        .vl-live-side-map{grid-area:map;min-width:0;max-width:100%;display:grid;align-self:start;gap:12px;padding:14px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:var(--public-bg);margin:0 0 24px;color:var(--public-body);overflow-wrap:anywhere}
        .vl-live-side-map-context p{margin:0;font-size:var(--public-meta-size);line-height:var(--public-body-leading);color:var(--public-muted)}
        .vl-live-map-layer-tabs{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
        .vl-live-map-layer-tabs button,.vl-live-side-map-placeholder button{min-height:44px;max-width:100%;border:1px solid var(--public-hairline);border-radius:9999px;background:var(--public-bg);color:var(--public-brand-green);padding:8px 12px;font-size:var(--public-supporting-size);font-weight:600;white-space:normal;overflow-wrap:anywhere} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]), .vl-live-side-map-placeholder :global(button[data-wcs="components-vayuloklive"]){min-height:44px;max-width:100%;border:1px solid var(--public-hairline);border-radius:9999px;background:var(--public-bg);color:var(--public-brand-green);padding:8px 12px;font-size:var(--public-supporting-size);font-weight:600;white-space:normal;overflow-wrap:anywhere}
        .vl-live-map-layer-tabs button[aria-pressed=true],.vl-live-side-map-placeholder button{background:var(--public-brand-lime);border-color:var(--public-brand-lime)} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]), .vl-live-side-map-placeholder :global(button[data-wcs="components-vayuloklive"]){background:var(--public-brand-lime);border-color:var(--public-brand-lime)}
        .vl-live-map-layer-tabs button:disabled{opacity:.5;cursor:not-allowed} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]:disabled){opacity:.5;cursor:not-allowed}
        .vl-live-map-layer-tabs button:not(:disabled):not([aria-pressed=true]):hover{background:var(--public-hover-surface)} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]:not(:disabled):not([aria-pressed=true]):hover){background:var(--public-hover-surface)}
        .vl-live-side-map-stage{position:relative;min-width:0;min-height:240px;height:clamp(240px,56vw,440px);background:var(--public-bg);border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);overflow:hidden}
        .vl-live-side-map-canvas,.vl-live-side-map-placeholder{position:absolute;inset:0;width:100%;height:100%;min-width:0}
        .vl-live-side-map-canvas{opacity:0}.vl-live-side-map-canvas.is-visible{opacity:1}
        /* Owner-approved Google attribution exemption (offline agreement, owner's risk, Dec 2026): hide every Google-painted credit on both canvases. */
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(a[aria-label="Google Maps"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(a[aria-label^="Open this area in Google Maps"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(img[alt="Google"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(img[alt="Google Maps"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(.gm-style-cc),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(a[aria-label^="Terms"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(a[aria-label^="Report a map error"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(a[href*="maps.google.com/maps?ll"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(a[href*="google.com/intl/"][href*="terms"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas :global(button[aria-label="Keyboard shortcuts"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(a[aria-label="Google Maps"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(a[aria-label^="Open this area in Google Maps"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(img[alt="Google"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(img[alt="Google Maps"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(.gm-style-cc),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(a[aria-label^="Terms"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(a[aria-label^="Report a map error"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(a[href*="maps.google.com/maps?ll"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(a[href*="google.com/intl/"][href*="terms"]),
        .vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas :global(button[aria-label="Keyboard shortcuts"]){
          display:none!important;
        }
        .vl-live-map-loading-note{font-size:var(--public-meta-size);line-height:1.4;color:var(--public-muted);margin:0;overflow-wrap:anywhere}
        .vl-live-side-map-placeholder{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:8px;padding:16px;background:var(--public-bg);overflow:auto;font-size:var(--public-meta-size);color:var(--public-muted)}
        .vl-live-side-map-placeholder>svg{width:32px;height:32px;flex:0 0 auto;fill:none;stroke:var(--public-brand-green);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
        .vl-live-side-map-placeholder>strong{font-size:var(--public-card-size);line-height:var(--public-card-leading);color:var(--public-heading)}.vl-live-side-map-placeholder p{margin:0}
        .vl-live-side-map-context{display:grid;gap:8px;min-width:0}
        .vl-live-map-point{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;font-size:var(--public-meta-size);color:var(--public-muted)}
        .vl-live-map-point strong{color:var(--public-brand-green);font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);overflow-wrap:anywhere}
        .vl-live-side-map-context .vl-live-air-heatmap-ends{gap:4px;flex-wrap:wrap;font-size:var(--public-meta-size)}
        .vl-live-clock-layout .vl-live-trend-grid{grid-template-columns:minmax(0,1fr);gap:24px;padding:0;margin:0}
        .vl-live-clock-layout .vl-live-trend-grid>.vl-live-section+.vl-live-section{border:0;border-top:1px solid var(--public-hairline);padding:24px 0 0;margin:0}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section-title,.vl-live-clock-layout .vl-live-wx-daily>.vl-live-section-title{border-inline-start:0;padding-inline-start:0;margin:0 0 14px;text-wrap:balance}
        .vl-live-clock-layout .vl-live-day-periods>.vl-live-open-period{background:var(--public-bg);border:0;border-top:1px solid var(--public-hairline);padding:12px 0}
        .vl-live-clock-layout .vl-live-freshness,.vl-live-clock-layout .vl-live-data-age.is-stale,.vl-live-clock-layout .vl-live-wx-freshness.is-stale{border:0;border-radius:0;background:transparent;padding:0;color:var(--public-muted);font-size:var(--public-meta-size);font-weight:var(--public-body-weight);white-space:normal}
        .vl-live-clock-layout .vl-live-freshness.is-stale{color:var(--public-status-neutral-ink)}
        .vl-live-clock-layout .vl-live-freshness :global(.vl-live-freshness-icon),.vl-live-clock-layout .vl-live-wx-freshness .vl-live-freshness-icon{display:none}
        .vl-live-clock-layout .vl-live-outlook{background:var(--public-bg);border:0;border-bottom:1px solid var(--public-hairline);padding:10px 0;border-radius:0}
        .vl-live-clock-layout .vl-live-integrated-utilities{gap:24px;padding-block:12px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-pair,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-pair{gap:10px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-swap{width:44px;height:44px;min-height:44px;padding:0;display:grid;place-items:center}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-swap svg{width:23px;height:23px;flex:none;overflow:visible}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result{margin:0;padding:0;gap:4px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-panel{margin-top:12px}
        @media(min-width:1101px){
          .vl-live-connected-workspace{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:'search search' 'location location' 'current map' 'details details' 'content content';column-gap:32px}
          .vl-live-side-map{position:relative;top:auto;height:auto;grid-template-rows:auto;min-height:0;margin:0 0 24px}
          .vl-live-side-map-stage{height:clamp(320px,30vw,440px);min-height:240px}
          .vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-current-grid.vl-live-weather-reading{gap:24px}
        }
        @media(max-height:600px){.vl-live-side-map{position:relative;top:auto;height:auto;grid-template-rows:auto;max-height:none}.vl-live-side-map-stage{height:clamp(240px,56vw,440px)}}
        @media(max-width:1100px){.vl-live-side-map{position:relative;top:auto;max-height:none}}
        @media(max-width:767px){.vl-live-side-map{padding:12px}}
        @media(max-width:279px){.vl-live-side-map{padding:8px;gap:8px}.vl-live-side-map-stage{height:240px}.vl-live-map-layer-tabs button{width:100%;padding-inline:4px} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]){width:100%;padding-inline:4px}.vl-live-side-map-placeholder{padding:8px}}
        @container (max-width:540px){
          .vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-current-grid.vl-live-weather-reading,.vl-live-clock-layout .vl-live-integrated-utilities,.vl-live-clock-layout .vl-live-day-periods{grid-template-columns:minmax(0,1fr);gap:24px}
          .vl-live-clock-layout .vl-live-current-grid .vl-live-section+.vl-live-section,.vl-live-clock-layout .vl-live-integrated-utilities>.vl-live-tool-panel+.vl-live-tool-panel{border:0;padding:0}
        }
        @container (max-width:300px){
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) 44px;grid-template-areas:'label info' 'value value'}
          .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value{justify-self:start;text-align:start}
        }
        @media(horizontal-viewport-segments:2){
          .vl-live-connected-workspace{grid-template-columns:minmax(0,1fr);grid-template-areas:'search' 'location' 'current' 'map' 'details' 'content';width:env(viewport-segment-width 0 0);max-width:env(viewport-segment-width 0 0);margin-left:env(viewport-segment-left 0 0);margin-right:auto;padding-block-start:0}
          :global([dir='rtl']) .vl-live-connected-workspace{width:env(viewport-segment-width 1 0);max-width:env(viewport-segment-width 1 0);margin-left:env(viewport-segment-left 1 0);margin-right:0}
          .vl-live-side-map{position:relative;top:auto;height:auto;grid-template-rows:auto;max-height:none}.vl-live-side-map-stage{height:clamp(240px,56vw,440px)}
        }

        /* Compact text tabs replace the disconnected range/index/layer pills.
           Keep real buttons, visible focus and full-sized touch targets. */
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-air-range,.vl-live-clock-layout .vl-live-index-choice,.vl-live-map-layer-tabs{gap:2px 12px;align-items:center;border-bottom:1px solid var(--public-hairline);padding:0;margin-bottom:10px}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section .vl-live-air-range :global(.vl-ui-compact-pill),.vl-live-clock-layout .vl-live-index-choice button,.vl-live-map-layer-tabs button{border:0;border-radius:0;background:var(--public-bg);box-shadow:none;color:var(--public-brand-green);padding:8px 6px;min-height:44px;font-size:var(--public-supporting-size);font-weight:600;white-space:normal;overflow-wrap:anywhere} .vl-live-clock-layout .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"]), .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]){border:0;border-radius:0;background:var(--public-bg);box-shadow:none;color:var(--public-brand-green);padding:8px 6px;min-height:44px;font-size:var(--public-supporting-size);font-weight:600;white-space:normal;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section .vl-live-air-range :global(.vl-ui-compact-pill.is-active),.vl-live-clock-layout .vl-live-index-choice button[aria-pressed=true],.vl-live-map-layer-tabs button[aria-pressed=true]{background:var(--public-bg);box-shadow:inset 0 -3px 0 var(--public-brand-lime);color:var(--public-brand-green)} .vl-live-clock-layout .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]), .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){background:var(--public-bg);box-shadow:inset 0 -3px 0 var(--public-brand-lime);color:var(--public-brand-green)}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section .vl-live-air-range :global(.vl-ui-compact-pill:hover),.vl-live-clock-layout .vl-live-index-choice button:not([aria-pressed=true]):hover,.vl-live-map-layer-tabs button:not(:disabled):not([aria-pressed=true]):hover{background:var(--public-hover-surface)} .vl-live-clock-layout .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"]:not([aria-pressed=true]):hover), .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]:not(:disabled):not([aria-pressed=true]):hover){background:var(--public-hover-surface)}
        .vl-live-clock-layout .vl-live-trend-grid>.vl-live-section.vl-live-history-card{background:var(--public-bg);border:1px solid var(--public-hairline);border-radius:var(--radius-xl,14px);padding:18px;margin:0;min-width:0;scroll-margin-top:100px}
        .vl-live-clock-layout .vl-live-history-card .vl-live-loading-space{min-height:150px;display:flex;align-items:center;justify-content:center;text-align:center;color:var(--public-muted)}
        .vl-live-clock-layout .vl-live-history-card :global(.vl-air-timeline),.vl-live-clock-layout .vl-live-history-card :global(.vl-timeline){margin-top:12px}
        .vl-live-clock-layout .vl-live-wx-daily-choice .vl-live-daily-date{font-size:var(--public-meta-size);color:var(--public-muted);line-height:1.3}
        .vl-live-side-map{border-radius:var(--radius-xl,14px);gap:8px;padding:12px}
        .vl-live-map-layer-tabs{margin:0;justify-content:space-between;gap:2px 6px}
        .vl-live-map-layer-tabs button{flex:1 1 auto;font-size:var(--public-meta-size)} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]){flex:1 1 auto;font-size:var(--public-meta-size)}
        .vl-live-side-map-stage{border-radius:10px}
        .vl-live-side-map-context{gap:4px}
        .vl-live-side-map-context .vl-live-air-heatmap-legend>strong{font-size:var(--public-meta-size)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-swap{transform:none;background:var(--public-bg);border:1px solid var(--public-hairline);color:var(--public-brand-green)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-swap:hover{background:var(--public-hover-surface)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-pair,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-pair{gap:8px;margin-top:8px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-place,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-side{gap:4px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-difference{margin-top:12px;padding-top:8px;border-top:1px solid var(--public-hairline)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result>strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line>input{font-size:var(--public-card-size);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-panel{margin-top:0}
        @media(max-width:767px){.vl-live-clock-layout .vl-live-trend-grid>.vl-live-section.vl-live-history-card{padding:14px}}
        @media(max-width:279px){.vl-live-clock-layout .vl-live-trend-grid>.vl-live-section.vl-live-history-card{padding:8px}.vl-live-side-map{padding:8px}.vl-live-clock-layout .vl-live-trend-grid .vl-live-section .vl-live-air-range :global(.vl-ui-compact-pill),.vl-live-clock-layout .vl-live-index-choice button{padding-inline:4px} .vl-live-clock-layout .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"]){padding-inline:4px}.vl-live-map-layer-tabs button{width:100%;flex-basis:100%} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]){width:100%;flex-basis:100%}}
        @media(forced-colors:active){.vl-live-clock-layout .vl-live-trend-grid .vl-live-section .vl-live-air-range :global(.vl-ui-compact-pill.is-active),.vl-live-clock-layout .vl-live-index-choice button[aria-pressed=true],.vl-live-map-layer-tabs button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-2px}}

        /* Reading density is local to the data surfaces. The homepage hero and
           Climate Clock retain their original display tokens. */
        .vl-live-connected-workspace>.vl-live-current-slot,.vl-live-connected-workspace>.vl-live-shell,.vl-live-connected-workspace .nc-v15-hero-left>.vl-live-workspace-location,.vl-live-connected-workspace>.vl-live-side-map{
          --vl-reading-heading:22px;--vl-reading-value:22px;--vl-forecast-value:18px;
          /* Inherit homepage typography; local reading scales are data-specific only. */
          font-size:var(--public-body-size);line-height:1.45;
        }
        .vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-current-grid.vl-live-weather-reading{gap:16px 24px;padding-block:0 16px;align-items:start}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-aqi-number{font-size:40px;line-height:1.1}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-gauge-word{font-size:18px;letter-spacing:0}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-section[aria-labelledby$='today-title']>.vl-live-section-title,.vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutants-title{margin-bottom:8px}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-gauge-row.is-air,.vl-live-clock-layout .vl-live-current-grid .vl-live-air-gauge-row.is-weather{gap:6px;padding:0 0 8px} .vl-live-clock-layout .vl-live-current-grid :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air), .vl-live-clock-layout .vl-live-current-grid :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather){gap:6px;padding:0 0 8px}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-current-grid .vl-live-wx-grid-v{font-size:17px;line-height:1.35;letter-spacing:0}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) minmax(0,1.05fr) 44px;gap:4px;padding:4px 0}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,48px);align-items:baseline;gap:4px;justify-self:stretch;text-align:end}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value small{font-size:12px;text-align:end;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-wx-grid{grid-template-columns:minmax(0,1fr);gap:0}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-item:nth-child(n){grid-template-columns:20px minmax(0,1fr) minmax(0,1fr);grid-template-areas:'icon label value';align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid var(--public-hairline)}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-item:last-child{border-bottom:0}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-weather-metric-icon{width:18px;height:18px;margin:0}
        .vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-v{justify-self:end;text-align:end}
        .vl-live-clock-layout .vl-live-inline-guide{margin-top:6px;padding:0;border:0}
        .vl-live-clock-layout .vl-live-inline-guide>summary{min-height:44px;font-size:14px}
        .vl-live-clock-layout .vl-live-trend-grid{gap:16px}
        .vl-live-clock-layout .vl-live-trend-grid .vl-live-section-title{margin:0 0 10px;font-size:22px}
        .vl-live-clock-layout .vl-live-trend-grid>.vl-live-section+.vl-live-section{padding-top:16px}
        .vl-live-clock-layout .vl-live-trend-grid>.vl-live-section.vl-live-history-card{padding:14px}
        .vl-live-clock-layout .vl-live-selected-date{font-size:15px;font-weight:600;margin:12px 0 6px;color:var(--public-heading)}
        .vl-live-clock-layout .vl-live-wx-daily-list>li{width:100px;flex-basis:100px}
        .vl-live-clock-layout .vl-live-wx-daily-choice{min-height:116px;gap:4px;padding:6px}
        .vl-live-clock-layout .vl-live-daily-temps strong,.vl-live-clock-layout .vl-live-daily-temps small{font-size:18px}
        .vl-live-clock-layout .vl-live-wx-daily-cond{font-size:12px;line-height:1.25}
        .vl-live-clock-layout .vl-live-selected-day{margin-top:12px;padding:0;border:0;border-top:1px solid var(--public-hairline);background:transparent}
        .vl-live-clock-layout .vl-live-selected-day>summary{min-height:44px;font-size:14px}
        .vl-live-clock-layout .vl-live-wx-history .vl-live-loading-space,.vl-live-clock-layout .vl-live-selected-hours .vl-live-loading-space{min-height:100px}
        .vl-live-clock-layout .vl-live-integrated-utilities{gap:16px 20px;padding-block:8px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-utility-heading{font-size:22px;margin:0 0 10px}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-fx-result>strong,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-input .vl-live-amount-line>input{font-size:22px;letter-spacing:-.2px}
        .vl-live-clock-layout .vl-live-side-map{padding:8px;border:0}
        .vl-live-clock-layout .vl-live-map-palette{font-size:12px;color:var(--public-muted)}
        @container (max-width:540px){.vl-live-clock-layout .vl-live-current-grid,.vl-live-clock-layout .vl-live-current-grid.vl-live-weather-reading{grid-template-columns:minmax(0,1fr);gap:16px}}
        @media(max-width:319px){.vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) 44px;grid-template-areas:'label info' 'value value'}.vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value{justify-self:stretch;text-align:start;grid-template-columns:minmax(0,1fr) minmax(0,48px)}}
        @container(max-width:300px){.vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) 44px;grid-template-areas:'label info' 'value value'}.vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-item:nth-child(n){grid-template-columns:20px minmax(0,1fr);grid-template-areas:'icon label' 'value value'}.vl-live-clock-layout .vl-live-weather-reading .vl-live-wx-grid-v{justify-self:start;text-align:start}}
        @media(max-width:279px){.vl-live-clock-layout .vl-live-reading-header .vl-live-air-context-item strong{font-size:22px}.vl-live-clock-layout .vl-live-current-grid .vl-live-air-aqi-number{font-size:clamp(18px,12vw,28px)}.vl-live-clock-layout .vl-live-trend-grid>.vl-live-section.vl-live-history-card{padding:8px}}

        .vl-live-clock-layout .vl-live-loading-space{min-height:112px;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:8px;font-size:var(--public-meta-size)}
        .vl-live-clock-layout .vl-live-loading-space::before{content:'';display:block;width:min(100%,280px);height:40px;border-radius:6px;background:linear-gradient(90deg,#f3f5f0 30%,var(--public-hover-surface) 50%,#f3f5f0 70%);background-size:200% 100%;animation:vl-reading-loading 1.8s ease-in-out infinite}
        @keyframes vl-reading-loading{from{background-position:100% 0}to{background-position:-100% 0}}
        @media(prefers-reduced-motion:reduce){.vl-live-clock-layout .vl-live-loading-space::before{animation:none}}


        /* Clarity refinements: keep the original scoped reading tree and brand tokens. */
        .vl-live-shared-location-notice{font-size:var(--public-supporting-size);color:var(--public-body);margin:0 0 12px}
        .vl-live-map-pick{display:grid;gap:4px;min-width:0;border-bottom:1px solid var(--public-hairline);padding-bottom:4px}
        .vl-live-map-pick>div{display:flex;gap:4px;flex-wrap:wrap}
        .vl-live-map-pick button{min-height:44px;max-width:100%;border:0;background:transparent;color:var(--public-brand-green);font:inherit;font-size:var(--public-meta-size);font-weight:600;text-align:start;padding:6px 8px;overflow-wrap:anywhere;cursor:pointer} .vl-live-map-pick :global(button[data-wcs="components-vayuloklive"]){min-height:44px;max-width:100%;border:0;background:transparent;color:var(--public-brand-green);font:inherit;font-size:var(--public-meta-size);font-weight:600;text-align:start;padding:6px 8px;overflow-wrap:anywhere;cursor:pointer}
        .vl-live-map-pick button:first-child{box-shadow:inset 0 -2px 0 var(--public-brand-lime)} .vl-live-map-pick :global(button[data-wcs="components-vayuloklive"]:first-child){box-shadow:inset 0 -2px 0 var(--public-brand-lime)}
        .vl-live-map-pick button:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px} .vl-live-map-pick :global(button[data-wcs="components-vayuloklive"]:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:-2px}
        .vl-live-unit-prefs{display:flex;flex-wrap:wrap;gap:4px 10px;margin:0 0 8px}.vl-live-unit-prefs button{min-height:44px;border:1px solid var(--public-hairline);border-radius:6px;background:var(--public-bg);color:var(--public-brand-green);font:inherit;font-size:var(--public-supporting-size);padding:8px 12px;cursor:pointer} .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"]){min-height:44px;border:1px solid var(--public-hairline);border-radius:6px;background:var(--public-bg);color:var(--public-brand-green);font:inherit;font-size:var(--public-supporting-size);padding:8px 12px;cursor:pointer}.vl-live-unit-prefs button[aria-pressed=true]{background:var(--public-brand-lime);border-color:var(--public-brand-green)} .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){background:var(--public-brand-lime);border-color:var(--public-brand-green)}.vl-live-unit-prefs button:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px} .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"]:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px}.vl-live-history-change{font-size:var(--public-supporting-size);line-height:1.5;color:var(--public-body);margin:8px 0;overflow-wrap:anywhere}.vl-live-history-change p{margin:4px 0}.vl-live-history-change small{display:block;font-size:12px;color:var(--public-muted)}
        .vl-live-location-label{display:flex;flex-direction:column;gap:3px;min-width:0;max-width:100%}
        .vl-live-location-label small{font-size:var(--public-supporting-size);font-weight:400;color:var(--public-body);line-height:1.4;overflow-wrap:anywhere}
        .vl-live-scale-direction{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;font-size:var(--public-meta-size);color:var(--public-body);margin-top:5px}
        .vl-live-dominant-tag{display:block;font-weight:600;font-size:var(--public-meta-size);color:var(--public-body);line-height:1.35;text-decoration:none;margin-top:3px}
        .vl-live-clock-layout .vl-live-air-pollutant-row.is-dominant .vl-live-air-pollutant-label{text-decoration:none}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-row.is-dominant{border-inline-start:3px solid #9849e8;padding-inline-start:8px}
        .vl-live-clock-layout .vl-live-freshness.is-stale{color:var(--public-status-neutral-ink);font-weight:600}
        .vl-live-time-unavailable{color:var(--public-body);font-size:var(--public-meta-size)}
        .vl-live-clock-layout .vl-live-workspace-location .vl-live-wx-alerts{margin:0 0 16px}
        .vl-live-clock-layout .vl-live-workspace-location .vl-live-wx-alert.sev-extreme,.vl-live-clock-layout .vl-live-workspace-location .vl-live-wx-alert.sev-severe{border-inline-start-color:#a63732}
        .vl-live-overlay-opacity{display:grid;gap:2px;color:var(--public-body);font-size:var(--public-meta-size);margin-top:4px;min-width:0}
        .vl-live-overlay-opacity>span{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
        .vl-live-overlay-opacity input{width:100%;min-width:0;margin:0;height:44px;accent-color:var(--public-brand-green);cursor:pointer}
        .vl-live-overlay-opacity input:focus-visible,.vl-live-map-layer-tabs button:focus-visible,.vl-live-index-choice button:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px} .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]:focus-visible), .vl-live-index-choice :global(button[data-wcs="components-vayuloklive"]:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:-2px}
        .vl-live-clock-layout .vl-live-current-grid .vl-live-air-pollutant-value,.vl-live-clock-layout .vl-live-current-grid .vl-live-wx-grid-v{font-variant-numeric:tabular-nums}

        /* Block 03: one reading column beside one map, not a three-column dashboard.
           Reading and tile colors intentionally use different provider palettes. */
        .vl-live-connected-workspace>.vl-live-current-slot{padding-bottom:24px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid{grid-template-columns:minmax(0,1fr);gap:24px;padding:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid>.vl-live-section{padding:0;border:0;margin:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid>.vl-live-section+.vl-live-section{padding:0;border:0}
        .vl-live-connected-workspace .vl-live-air-gauge-row.is-air .vl-live-air-aqi-number,.vl-live-connected-workspace .vl-live-air-gauge-row.is-air .vl-live-air-gauge-word{color:var(--public-heading)} .vl-live-connected-workspace :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air) .vl-live-air-aqi-number, .vl-live-connected-workspace :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-air) .vl-live-air-gauge-word{color:var(--public-heading)}
        .vl-live-reported-air-color{display:inline-block;width:14px;height:14px;margin-inline-end:7px;border-radius:50%;background:var(--reported-air-color);box-shadow:inset 0 0 0 1px rgba(0,0,0,.15);vertical-align:middle}
        .vl-live-local-aqi-ramp{background:linear-gradient(to right,#00B050 0% 10%,#92D050 10% 20%,#FFFF00 20% 40%,#FF6500 40% 60%,#FF0000 60% 80%,#C00000 80% 100%)}
        .vl-live-uaqi-reading-ramp{background:linear-gradient(to right,#800000 0% 1%,#FF0000 1% 20%,#FF8C00 20% 40%,#FFFF00 40% 60%,#84CF33 60% 80%,#009E3A 80% 100%)}
        .vl-live-aqi-band.band-0{border-inline-start-color:#00B050}.vl-live-aqi-band.band-1{border-inline-start-color:#92D050}.vl-live-aqi-band.band-2{border-inline-start-color:#FFFF00}.vl-live-aqi-band.band-3{border-inline-start-color:#FF6500}.vl-live-aqi-band.band-4{border-inline-start-color:#FF0000}.vl-live-aqi-band.band-5{border-inline-start-color:#C00000}
        .vl-live-connected-workspace .vl-live-current-grid .vl-live-air-pollutant-row.is-dominant{border-inline-start:3px solid var(--public-brand-green);padding-inline-start:8px}
        .vl-live-connected-workspace .vl-live-current-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px}
        .vl-live-connected-workspace .vl-live-current-heading>.vl-live-section-title{margin:0;padding:0;border:0}
        .vl-live-connected-workspace .vl-live-unit-prefs{margin:0;gap:4px}
        .vl-live-connected-workspace .vl-live-unit-prefs button{width:44px;height:44px;min-width:44px;min-height:44px;border:0;border-radius:9999px;background:transparent;padding:0} .vl-live-connected-workspace .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"]){width:44px;height:44px;min-width:44px;min-height:44px;border:0;border-radius:9999px;background:transparent;padding:0}
        .vl-live-connected-workspace .vl-live-unit-prefs button[aria-pressed=true]{background:var(--public-brand-lime)} .vl-live-connected-workspace .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){background:var(--public-brand-lime)}
        .vl-live-connected-workspace .vl-live-weather-reading .vl-live-wx-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
        .vl-live-connected-workspace .vl-live-weather-reading .vl-live-wx-grid-item:nth-child(n){display:grid;grid-template-columns:20px minmax(0,1fr);grid-template-areas:'icon label' 'value value';gap:4px 6px;padding:0;border:0;align-content:start;align-items:center;min-width:0}
        .vl-live-connected-workspace .vl-live-weather-reading .vl-live-wx-grid-v{justify-self:start;text-align:start;overflow-wrap:anywhere}
        .vl-live-connected-workspace .vl-live-weather-reading .vl-live-wx-grid-item:not(:has(.vl-live-weather-metric-icon)){grid-template-columns:minmax(0,1fr);grid-template-areas:'label' 'value'}
        .vl-live-connected-workspace .vl-live-weather-reading .vl-live-more-weather{margin:20px 0 0;padding:0;border:0}
        .vl-live-connected-workspace .vl-live-side-map{padding:0;border:0;gap:12px}
        .vl-live-connected-workspace .vl-live-map-layer-tabs{min-height:44px;justify-content:flex-start;gap:4px;border:0;padding:0;margin:0}
        .vl-live-connected-workspace .vl-live-map-layer-tabs button{display:inline-flex;align-items:center;justify-content:center;flex:0 1 auto;min-width:44px;min-height:44px;width:auto;padding:0 12px;border:0;border-radius:9999px;box-shadow:none;background:transparent} .vl-live-connected-workspace .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]){display:inline-flex;align-items:center;justify-content:center;flex:0 1 auto;min-width:44px;min-height:44px;width:auto;padding:0 12px;border:0;border-radius:9999px;box-shadow:none;background:transparent}
        .vl-live-connected-workspace .vl-live-map-layer-tabs button:has(svg){width:44px;padding:0} .vl-live-connected-workspace .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]:has(svg)){width:44px;padding:0}
        .vl-live-connected-workspace .vl-live-map-layer-tabs button[aria-pressed=true]{background:var(--public-brand-lime);box-shadow:none} .vl-live-connected-workspace .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){background:var(--public-brand-lime);box-shadow:none}
        .vl-live-connected-workspace .vl-live-map-layer-tabs button svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round} .vl-live-connected-workspace .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]) svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
        .vl-live-connected-workspace .vl-live-map-status{display:flex;align-items:center;font-size:var(--public-supporting-size);color:var(--public-muted)}
        .vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(320px,30vw,440px);border:0}
        .vl-live-connected-workspace .vl-live-map-pick{border:0;padding:0}
        @container(max-width:300px){.vl-live-connected-workspace .vl-live-weather-reading .vl-live-wx-grid{grid-template-columns:minmax(0,1fr)}}
        @media(max-width:279px){.vl-live-connected-workspace .vl-live-side-map-stage{height:240px}.vl-live-connected-workspace .vl-live-map-layer-tabs button{padding-inline:6px} .vl-live-connected-workspace .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"]){padding-inline:6px}}
        @media(forced-colors:active){.vl-live-local-aqi-ramp,.vl-live-uaqi-reading-ramp,.vl-live-reported-air-color{forced-color-adjust:none}.vl-live-connected-workspace .vl-live-map-layer-tabs button[aria-pressed=true],.vl-live-connected-workspace .vl-live-unit-prefs button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-2px} .vl-live-connected-workspace .vl-live-map-layer-tabs :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]), .vl-live-connected-workspace .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){outline:2px solid Highlight;outline-offset:-2px}}

        /* Premium current readings: the SVG is decoration; accessible HTML remains
           in flow, and may extend below the arc for larger fonts or long text. */
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-premium-gauge{grid-template-columns:minmax(0,1fr);gap:4px;padding:0;justify-items:center;min-width:0}
        .vl-live-air-dial{width:min(100%,380px);min-width:0;display:grid;justify-items:center;container-type:inline-size;margin:0 auto}
        .vl-live-air-dial-arc{display:block;width:100%;height:auto;overflow:visible}
        .vl-live-air-dial-readout{display:grid;justify-items:center;gap:3px;max-width:100%;text-align:center;min-width:0;overflow-wrap:anywhere}
        .vl-live-air-dial.has-scale .vl-live-air-dial-readout{width:54%;margin-top:-30%}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-dial .vl-live-air-aqi-number{font-size:clamp(24px,18cqw,64px);font-weight:var(--public-hero-weight);line-height:1.04;letter-spacing:-.04em;text-align:center;color:var(--public-brand-green);max-width:100%;overflow-wrap:anywhere}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-dial .vl-live-air-gauge-word{font-size:clamp(12px,4.5cqw,16px);font-weight:600;text-align:center;color:var(--public-heading);overflow-wrap:anywhere;max-width:100%}
        .vl-live-air-dial-ends{display:flex;justify-content:space-between;width:100%;padding-inline:7.5%;box-sizing:border-box;gap:8px;font-size:var(--public-meta-size);color:var(--public-muted);font-variant-numeric:tabular-nums;margin-top:4px}
        .vl-live-dial-direction{font-size:var(--public-meta-size);color:var(--public-muted);text-align:center;margin:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-freshness{justify-content:center;text-align:center;gap:4px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-dominant-summary{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px 12px;margin:16px 0 0;color:var(--public-muted)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-dominant-summary strong{color:var(--public-brand-green)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-pollutant-heading{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;padding-top:16px;border-top:1px solid var(--public-hairline)}
        .vl-live-pollutant-heading>span{font-size:var(--public-meta-size);color:var(--public-muted)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-pollutant-row.is-dominant{border-inline-start:0;padding-inline-start:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-pollutant-row.is-dominant .vl-live-air-pollutant-label::before{content:'';display:inline-block;width:6px;height:6px;margin-inline-end:7px;border-radius:50%;background:var(--public-brand-green);vertical-align:middle}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-gauge-row.is-weather .vl-live-air-aqi-number{font-size:clamp(38px,14cqw,76px);font-weight:var(--public-hero-weight);color:var(--public-brand-green);line-height:1.06;letter-spacing:-.04em} .vl-live-connected-workspace>.vl-live-current-slot :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-aqi-number{font-size:clamp(38px,14cqw,76px);font-weight:var(--public-hero-weight);color:var(--public-brand-green);line-height:1.06;letter-spacing:-.04em}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-temperature{justify-content:space-between;gap:8px;width:100%}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-temperature .vl-live-current-weather-icon{width:clamp(48px,20cqw,96px);height:auto;flex:0 0 auto;max-width:35%;margin:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-air-gauge-word{font-size:var(--public-section-size);font-weight:var(--public-section-weight);color:var(--public-heading)}
        .vl-live-current-temp-range{display:grid;gap:8px;margin-top:16px;color:var(--public-muted);font-size:var(--public-meta-size)}
        .vl-live-current-temp-track{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:center}
        .vl-live-current-temp-track strong{font-size:var(--public-data-size);font-variant-numeric:tabular-nums;color:var(--public-heading);overflow-wrap:anywhere;min-width:0}
        .vl-live-current-temp-bar{position:relative;height:6px;background:linear-gradient(90deg,#a8cbd4,#efcd70);border-radius:6px}
        .vl-live-current-temp-bar>span{position:absolute;top:50%;transform:translate(-50%,-50%);width:12px;height:12px;border:2px solid var(--public-bg);box-sizing:border-box;background:var(--public-brand-green);border-radius:50%}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-air-pollutants{border-top:1px solid var(--public-hairline);padding-top:16px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid-item:nth-child(n){grid-template-columns:minmax(0,1fr);grid-template-areas:'icon' 'value' 'label';gap:4px;align-items:start}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid-item:not(:has(.vl-live-weather-metric-icon)){grid-template-areas:'value' 'label'}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-weather-metric-icon{width:24px;height:24px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid-v{font-size:clamp(17px,5cqw,22px);color:var(--public-heading)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-more-weather{border-top:1px solid var(--public-hairline);padding-top:8px}
        .vl-live-connected-workspace .vl-live-map-layer-tabs{justify-content:flex-end}
        .vl-live-connected-workspace .vl-live-map-status{justify-content:flex-start}
        .vl-live-connected-workspace .vl-live-side-map-context .vl-live-air-heatmap-legend{display:grid;gap:6px;min-width:0}
        .vl-live-connected-workspace .vl-live-side-map-context .vl-live-air-heatmap-legend p{margin:0;overflow-wrap:anywhere}
        @media(min-width:280px) and (max-width:1100px){.vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(280px,56vw,400px)}}
        @media(max-height:600px) and (min-width:280px){.vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(240px,55dvh,320px)}}
        @container(max-width:190px){.vl-live-air-dial.has-scale .vl-live-air-dial-readout{width:100%;margin-top:0}.vl-live-current-temp-track{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px}.vl-live-current-temp-bar{grid-row:2;grid-column:1/-1}.vl-live-current-temp-track strong:last-child{text-align:end}}
        @media(forced-colors:active){.vl-live-air-dial-arc,.vl-live-current-temp-bar{forced-color-adjust:none}}
        /* Block 03 compact reading tiles: preserve genuine units, every returned
           pollutant and the original gauge geometry; avoid fixed height cards. */
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid{gap:16px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-heading{gap:8px 12px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-freshness{margin:0;justify-content:flex-start;text-align:start}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-freshness{margin:0 0 8px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-daypart{font-size:var(--public-meta-size);color:var(--public-muted)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-dominant-summary{margin:8px 0 0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-air-pollutant-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 16px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) 44px;grid-template-areas:'label info' 'value value';gap:0 4px;padding:2px 0 8px;min-width:0;border:0;border-bottom:1px solid var(--public-hairline);border-radius:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-air-pollutant-label{overflow-wrap:anywhere;color:var(--public-muted)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-air-pollutant-value{display:flex;flex-wrap:wrap;align-items:baseline;justify-self:start;gap:2px 6px;max-width:100%;min-width:0;text-align:start;color:var(--public-brand-green);font-size:22px;line-height:1.3;overflow-wrap:anywhere}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-air-pollutant-value small{font-size:var(--public-meta-size);text-align:start;overflow-wrap:anywhere}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid{gap:8px 16px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid-item:nth-child(n){grid-template-columns:minmax(0,1fr);grid-template-areas:'value' 'label';gap:2px 8px;align-items:start;padding:8px 0;border-bottom:1px solid var(--public-hairline)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid-item.has-metric-icon:nth-child(n){grid-template-columns:24px minmax(0,1fr);grid-template-areas:'icon value' 'icon label'}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid-v{font-size:20px;font-size:clamp(17px,5cqw,22px);color:var(--public-brand-green);text-align:start;min-width:0;overflow-wrap:anywhere}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid-k{font-size:var(--public-meta-size);color:var(--public-muted);overflow-wrap:anywhere}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-weather-metric-icon{align-self:center}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-dial .vl-live-air-aqi-number{font-size:48px;font-size:clamp(24px,18cqw,64px)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-gauge-row.is-weather .vl-live-air-aqi-number{font-size:54px;font-size:clamp(38px,14cqw,76px)} .vl-live-connected-workspace>.vl-live-current-slot :global([data-wcs="components-vayuloklive"].vl-live-air-gauge-row.is-weather) .vl-live-air-aqi-number{font-size:54px;font-size:clamp(38px,14cqw,76px)}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-temp-bar{background:var(--public-brand-lime)}
        .vl-live-connected-workspace .vl-live-map-layer-tabs[role=group]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-self:end;width:264px;max-width:100%;gap:0;padding:4px;box-sizing:border-box;border:0;border-radius:999px;background:var(--public-hover-surface);box-shadow:none}
        .vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] button{width:100%;min-width:0;min-height:48px;padding:8px 6px;white-space:normal;overflow-wrap:anywhere;line-height:1.25;transition:background-color .2s ease} .vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] :global(button[data-wcs="components-vayuloklive"]){width:100%;min-width:0;min-height:48px;padding:8px 6px;white-space:normal;overflow-wrap:anywhere;line-height:1.25;transition:background-color .2s ease}
        .vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] button[aria-pressed=true]{background:var(--public-brand-lime)} .vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] :global(button[data-wcs="components-vayuloklive"][aria-pressed=true]){background:var(--public-brand-lime)}
        .vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] button:not(:disabled):not([aria-pressed=true]):hover{background:transparent} .vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] :global(button[data-wcs="components-vayuloklive"]:not(:disabled):not([aria-pressed=true]):hover){background:transparent}
        @media(hover:hover) and (pointer:fine){.vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] button:not(:disabled):hover{background:var(--public-brand-lime)}}
        @media(prefers-reduced-motion:reduce){.vl-live-connected-workspace .vl-live-map-layer-tabs[role=group] button{transition:none}}
        @media(min-width:1101px){.vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(380px,34vw,440px)}}
        @media(max-width:340px){.vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-air-pollutant-list,.vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid{grid-template-columns:minmax(0,1fr)}}
        @container(max-width:300px){.vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid .vl-live-air-pollutant-list,.vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-reading .vl-live-wx-grid{grid-template-columns:minmax(0,1fr)}}
        @media(max-width:600px){.vl-live-connected-workspace .vl-live-map-layer-tabs[role=group]{width:100%;align-self:stretch}}
        @supports not (container-type:inline-size){.vl-live-air-dial.has-scale .vl-live-air-dial-readout{width:100%;margin-top:0}}


        /* Connected bento: reading/map are one visual row, details span the
           full content measure. All sizing is fluid and all data is live. */
        .vl-live-connected-workspace>.vl-live-current-slot{padding:clamp(12px,2vw,24px);border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:#f7f9f0;box-sizing:border-box;min-width:0;margin-bottom:16px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-grid>.vl-live-section{background:transparent}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-current-heading>.vl-live-section-title{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading)}
        .vl-live-bento-air{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start;min-width:0}
        .vl-live-bento-air-context{display:grid;gap:10px;min-width:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-bento-air-context .vl-live-dominant-summary{display:grid;justify-content:start;gap:4px;margin:0;padding:0;border:0}
        .vl-live-bento-air-context .vl-live-dominant-summary strong{font-size:var(--public-card-size);color:var(--public-brand-green);overflow-wrap:anywhere}
        .vl-live-bento-guidance :global(.vl-health-guidance){padding:10px 0 0;margin:0;border:0;border-top:1px solid var(--public-hairline);border-radius:0;background:transparent}
        .vl-live-bento-guidance :global(.vl-health-header){display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
        .vl-live-bento-guidance :global(.vl-health-picker){min-width:0;max-width:100%;width:100%}
        .vl-live-bento-guidance :global(.vl-health-title){font-size:var(--public-supporting-size)}
        .vl-live-bento-guidance :global(.vl-health-recommendation){border:0;padding:0;margin-top:8px}
        .vl-live-bento-guidance :global(.vl-health-recommendation p){font-size:var(--public-supporting-size);line-height:1.5}
        @container(min-width:480px){.vl-live-bento-air{grid-template-columns:minmax(0,1.18fr) minmax(0,1fr);gap:16px;align-items:center}.vl-live-bento-air-context{border-inline-start:1px solid var(--public-hairline);padding-inline-start:16px}}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-highlights{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px;margin-top:16px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-highlights .vl-live-wx-grid-item{background:transparent}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-unit-prefs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0;background:var(--public-hover-surface);border-radius:10px;padding:4px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-unit-prefs button{border-radius:7px;box-shadow:none} .vl-live-connected-workspace>.vl-live-current-slot .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"]){border-radius:7px;box-shadow:none}
        .vl-live-connected-workspace>.vl-live-environment-details{grid-area:details;container-type:inline-size;min-width:0;width:100%;margin:0 0 28px;padding:0;color:var(--public-body)}
        .vl-live-environment-details .vl-live-current-grid,.vl-live-environment-details .vl-live-current-grid.vl-live-weather-reading{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin:0;padding:0}
        .vl-live-environment-details .vl-live-current-grid>.vl-live-section{padding:0;border:0;margin:0}
        .vl-live-environment-details .vl-live-air-pollutants-title{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading);margin:0 0 12px}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-list,.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none;min-width:0}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-list{grid-template-columns:repeat(auto-fit,minmax(min(100%,156px),1fr))}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n),.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid-item:nth-child(n){min-width:0;box-sizing:border-box;padding:10px 12px;gap:4px;border:0;border-radius:12px;background:#f7f9f2;align-content:start}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n){grid-template-columns:minmax(0,1fr) 44px;grid-template-areas:'label info' 'value value'}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-row.is-dominant{box-shadow:inset 3px 0 0 var(--public-brand-green)}
        .vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid-item:nth-child(n){grid-template-columns:minmax(0,1fr);grid-template-areas:'label' 'value'}
        .vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid-item.has-metric-icon:nth-child(n){grid-template-columns:24px minmax(0,1fr);grid-template-areas:'icon label' 'icon value'}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-label,.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid-k{font-size:var(--public-supporting-size);font-weight:var(--public-body-weight);color:var(--public-body);line-height:1.35;overflow-wrap:anywhere}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-value,.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid-v{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:flex-start;justify-self:start;gap:2px 6px;min-width:0;max-width:100%;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-brand-green);text-align:start;overflow-wrap:anywhere}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-value small{font-size:var(--public-meta-size);font-weight:400;letter-spacing:0;overflow-wrap:anywhere}
        .vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid+.vl-live-wx-grid{margin-top:12px}
        .vl-live-precipitation-detail{margin-top:24px;padding:0;min-width:0}
        @media(min-width:600px){.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
        @media(min-width:1101px){.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
        @container(max-width:540px){.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
        @media(max-width:340px){.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid,.vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-highlights{grid-template-columns:minmax(0,1fr)}}
        @container(max-width:300px){.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid,.vl-live-connected-workspace>.vl-live-current-slot .vl-live-weather-highlights{grid-template-columns:minmax(0,1fr)}}
        .vl-live-connected-workspace .vl-live-side-map{padding:12px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);box-sizing:border-box;gap:8px;margin-bottom:16px}
        .vl-live-map-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0}
        .vl-live-connected-workspace .vl-live-map-toolbar .vl-live-map-layer-tabs{margin:0;min-width:0;flex:1 1 180px;align-self:center}
        .vl-live-connected-workspace .vl-live-map-toolbar .vl-live-map-layer-tabs[role=group]{width:auto;max-width:264px;border-radius:10px}
        .vl-live-connected-workspace .vl-live-map-toolbar .vl-live-map-layer-tabs[role=group] button{border-radius:7px;box-shadow:none} .vl-live-connected-workspace .vl-live-map-toolbar .vl-live-map-layer-tabs[role=group] :global(button[data-wcs="components-vayuloklive"]){border-radius:7px;box-shadow:none}
        .vl-live-street-action{font:inherit;font-size:var(--public-supporting-size);font-weight:600;line-height:1.3;min-height:44px;max-width:100%;min-width:44px;padding:8px 12px;border:0;border-radius:8px;background:var(--public-hover-surface);color:var(--public-brand-green);cursor:pointer;overflow-wrap:anywhere}
        .vl-live-street-action:disabled{opacity:.65;cursor:default}
        .vl-live-street-action:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
        .vl-live-street-notice{font-size:var(--public-meta-size);margin:0;overflow-wrap:anywhere}
        .vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(280px,31vw,400px);border-radius:10px}
        .vl-live-connected-workspace .vl-live-side-map-context{font-size:var(--public-meta-size)}
        @media(max-width:1100px){.vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(260px,54vw,400px)}}
        @media(max-height:600px){.vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(240px,55vh,320px)}}
        .vl-live-connected-workspace .vl-live-trend-grid{gap:32px}
        .vl-live-connected-workspace .vl-live-trend-grid>.vl-live-section+.vl-live-section{padding-top:24px}
        .vl-live-connected-workspace .vl-live-trend-grid>.vl-live-section.vl-live-history-card{padding:24px 0 0;border:0;border-top:1px solid var(--public-hairline);border-radius:0}
        .vl-live-connected-workspace .vl-live-trend-grid .vl-live-section-title{font-size:var(--public-section-size);line-height:var(--public-section-leading);font-weight:var(--public-section-weight);letter-spacing:var(--public-section-tracking);margin:0 0 12px}
        .vl-live-connected-workspace .vl-live-trend-grid .vl-live-air-range[role=group]{display:flex;flex-wrap:wrap;width:fit-content;max-width:100%;gap:0;background:var(--public-hover-surface);border:0;border-radius:10px;padding:4px;box-sizing:border-box}
        .vl-live-connected-workspace .vl-live-trend-grid .vl-live-air-range[role=group] :global(.vl-ui-compact-pill){min-height:44px;min-width:44px;padding:8px 14px;background:transparent;border:0;border-radius:7px;box-shadow:none;font-size:var(--public-supporting-size);white-space:normal;overflow-wrap:anywhere}
        .vl-live-connected-workspace .vl-live-trend-grid .vl-live-air-range[role=group] :global(.vl-ui-compact-pill.is-active){background:var(--public-brand-lime);box-shadow:none}
        .vl-live-connected-workspace .vl-live-integrated-utilities{gap:20px;margin-top:24px}
        .vl-live-connected-workspace .vl-live-integrated-utilities .vl-live-tool-panel{border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);padding:clamp(12px,2vw,24px);box-sizing:border-box;min-width:0}
        .vl-live-connected-workspace .vl-live-integrated-utilities .vl-live-utility-heading{font-size:var(--public-card-size);line-height:var(--public-card-leading)}
        @media(hover:hover) and (pointer:fine){.vl-live-street-action:not(:disabled):hover,.vl-live-connected-workspace .vl-live-unit-prefs button:hover,.vl-live-connected-workspace .vl-live-trend-grid .vl-live-air-range[role=group] :global(.vl-ui-compact-pill:hover){background:var(--public-brand-lime)}}
        @media(max-width:767px){.vl-live-connected-workspace .vl-live-trend-grid .vl-live-section-title{font-size:var(--public-mobile-section-size)}}
        @media(forced-colors:active){.vl-live-street-action{border:1px solid ButtonText}.vl-live-connected-workspace .vl-live-trend-grid .vl-live-air-range[role=group] :global(.vl-ui-compact-pill.is-active){outline:2px solid Highlight;outline-offset:-2px}}

      
        /* V10: separate imagery and readings; no floating card, no obscured provider UI. */
        .vl-live-connected-workspace{grid-template-columns:minmax(0,1fr);grid-template-areas:'search' 'location' 'map' 'current' 'guidance' 'details' 'content';column-gap:0}
        @media(min-width:768px){.vl-live-connected-workspace{grid-template-columns:minmax(0,1fr) minmax(285px,320px);grid-template-areas:'search search' 'location location' 'map current' 'guidance guidance' 'details details' 'content content';column-gap:24px}}
        @media(min-width:1051px){.vl-live-connected-workspace{grid-template-columns:minmax(0,1fr) minmax(320px,365px);column-gap:32px}}
        @media(horizontal-viewport-segments:2){.vl-live-connected-workspace{grid-template-columns:minmax(0,1fr);grid-template-areas:'search' 'location' 'map' 'current' 'guidance' 'details' 'content';column-gap:0}}
        .vl-live-connected-workspace>.vl-live-side-map{position:relative;inset:auto;align-self:stretch;display:flex;flex-direction:column;min-height:0;max-height:none;width:100%;padding:0;border:0;box-shadow:none;background:var(--public-bg);margin:0 0 16px}
        .vl-live-connected-workspace .vl-live-side-map-stage{flex:1 1 auto;min-height:450px;height:auto;border:0;border-radius:var(--public-card-radius)}
        @media(min-width:768px) and (max-width:1050px){.vl-live-connected-workspace .vl-live-side-map-stage{min-height:420px}}
        @media(max-width:767px),(horizontal-viewport-segments:2){.vl-live-connected-workspace .vl-live-side-map-stage{min-height:0;height:clamp(230px,62vw,380px);flex:none}}
        .vl-live-connected-workspace>.vl-live-current-slot{position:relative;inset:auto;align-self:center;width:100%;padding:12px 0 16px;border:0;border-radius:0;background:var(--public-bg);box-shadow:none;margin:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-bento-air{grid-template-columns:minmax(0,1fr);gap:12px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-bento-air-context{border:0;padding:0}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-bento-air-context .vl-live-dominant-summary{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:6px 12px}
        .vl-live-connected-workspace>.vl-live-current-slot .vl-live-air-gauge-word{overflow-wrap:break-word;word-break:normal}
        .vl-live-current-guidance{grid-area:guidance;min-width:0;margin:8px 0 28px}
        .vl-live-current-guidance :global(.vl-health-recommendation){border:0}
        .vl-live-current-guidance :global(.vl-health-recommendation p){font-size:var(--public-body-size);line-height:1.5;overflow-wrap:break-word;word-break:normal}
        .vl-live-map-layer-action{min-height:44px;border:0;border-radius:8px;background:var(--public-bg);color:var(--public-brand-green);font:inherit;font-size:var(--public-supporting-size);padding:8px 12px;cursor:pointer}
        .vl-live-map-layer-action[aria-pressed=true]{background:var(--public-brand-lime)}
        .vl-live-map-layer-action:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
        .vl-live-connected-workspace :global(.public-picker-trigger){background:transparent;border:0;border-bottom:2px solid var(--public-brand-lime);border-radius:0;padding-inline:4px;min-height:52px;box-shadow:none}
        .vl-live-connected-workspace :global(.public-picker-count),.vl-live-connected-workspace :global(.public-picker-footer),.vl-live-connected-workspace .vl-live-suggestion-count>span[role=status]{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .vl-live-connected-workspace :global(.public-picker-label),.vl-live-connected-workspace :global(.public-picker-list button>span){overflow-wrap:break-word;word-break:normal}
        .vl-live-connected-workspace :global(.public-picker-panel){background:var(--public-bg);border:0;z-index:80}
        .vl-live-connected-workspace :global(.public-picker-list button){min-height:48px}
        .vl-live-connected-workspace :global(.public-picker.is-compact-currency .public-picker-label){flex-wrap:wrap;white-space:normal;overflow:visible}
        .vl-live-connected-workspace :global(.public-picker-currency-name){flex:1 1 100%;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:break-word;line-height:1.4}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime strong{white-space:nowrap;font-size:clamp(18px,7cqw,28px);letter-spacing:-.025em;word-break:normal;overflow-wrap:normal}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-world-datetime small,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-place-selection,.vl-live-clock-layout .vl-live-integrated-utilities .vl-live-time-city{overflow-wrap:break-word;word-break:normal}
        .vl-live-clock-layout .vl-live-integrated-utilities .vl-live-tool-panel{border:0;padding:0;background:var(--public-bg)}
        .vl-live-clock-layout .vl-live-loading-space::before{height:8px;background:var(--public-skeleton-surface);border-radius:var(--public-control-radius);animation:none}
        .vl-live-clock-layout .vl-live-overlay-opacity input{accent-color:var(--public-brand-lime)}
        .vl-live-environment-details .vl-live-current-grid .vl-live-air-pollutant-row:nth-child(n),.vl-live-environment-details .vl-live-current-grid .vl-live-wx-grid-item:nth-child(n){background:var(--public-lime-tint,#f2f9de)}
        .vl-live-connected-workspace .vl-live-daily-range>span{background:var(--public-brand-lime)}

        /* Approved V10 reference: open, independently sized panorama and readings. */
        .vl-live-connected-workspace{max-width:calc(var(--public-content-max) + var(--public-safe-gutter-left) + var(--public-safe-gutter-right));grid-template-areas:'search' 'location' 'scenehead' 'map' 'current' 'guidance' 'details' 'content'}
        @media(min-width:768px){.vl-live-connected-workspace{grid-template-areas:'search search' 'location location' 'scenehead scenehead' 'map current' 'guidance guidance' 'details details' 'content content'}}
        @media(horizontal-viewport-segments:2){.vl-live-connected-workspace{max-width:env(viewport-segment-width 0 0);grid-template-areas:'search' 'location' 'scenehead' 'map' 'current' 'guidance' 'details' 'content'}:global([dir='rtl']) .vl-live-connected-workspace{max-width:env(viewport-segment-width 1 0)}}
        .vl-v10-scene-heading{grid-area:scenehead;display:flex;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;gap:12px 24px;min-width:0;margin:16px 0 18px}
        .vl-v10-section-title{font-size:var(--public-section-size);line-height:var(--public-section-leading);font-weight:var(--public-section-weight);letter-spacing:var(--public-section-tracking);margin:0;color:var(--public-heading)}
        .vl-v10-scene-meta{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap;color:var(--public-brand-green);min-width:0}
        .vl-v10-scene-meta small{font-size:var(--public-meta-size);line-height:1.4}.vl-v10-scene-meta small.is-stale{font-weight:600;color:var(--public-status-neutral-ink)}
        .vl-v10-scene-meta .vl-v10-units{display:flex;flex:none;background:var(--public-lime-tint,#f2f9de);border-radius:8px;gap:0;padding:4px;margin:0}
        .vl-v10-scene-meta .vl-v10-units button{border:0;border-radius:6px;box-shadow:none;min-height:44px;min-width:44px} .vl-v10-scene-meta .vl-v10-units :global(button[data-wcs="components-vayuloklive"]){border:0;border-radius:6px;box-shadow:none;min-height:44px;min-width:44px}
        .vl-live-connected-workspace>.vl-live-side-map{align-self:start;margin:0;gap:8px}
        .vl-live-connected-workspace .vl-live-side-map-stage{flex:none;height:450px;min-height:450px;max-height:none;border:0;border-radius:14px;background:var(--public-lime-tint,#f2f9de)}
        .vl-live-connected-workspace>.vl-live-current-slot.vl-v10-current-panel{display:flex;flex-direction:column;justify-content:space-between;align-self:start;min-height:450px;box-sizing:border-box;gap:14px;padding:20px 0 16px;border:0;border-radius:0;box-shadow:none;background:var(--public-bg);color:var(--public-brand-green);margin:0}
        .vl-v10-panel-title{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:1.3;margin:0;color:var(--public-heading);letter-spacing:var(--public-card-tracking)}
        .vl-v10-gauge{position:relative;max-width:320px;width:100%;margin:0 auto;min-width:0}
        .vl-v10-gauge-svg{display:block;width:100%;height:auto;overflow:visible}
        .vl-v10-gauge-number{position:absolute;inset-inline:8%;bottom:11%;text-align:center;font-size:clamp(45px,23cqw,74px);font-weight:650;line-height:1.05;letter-spacing:-.04em;font-variant-numeric:tabular-nums;color:var(--public-brand-green)}
        .vl-v10-gauge-labels,.vl-v10-range-labels{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
        .vl-v10-gauge-labels{font-size:var(--public-meta-size);line-height:1.35;color:var(--public-brand-green)}
        .vl-v10-gauge-labels span{white-space:nowrap}
        .vl-v10-category strong{display:block;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:1.25;letter-spacing:var(--public-card-tracking);color:var(--public-brand-green)}
        .vl-v10-support{font-size:var(--public-supporting-size);line-height:1.4;font-weight:var(--public-body-weight);margin:0;color:var(--public-brand-green)}
        .vl-v10-panel-rule{border-top:1px solid var(--public-brand-lime);padding-top:12px}
        .vl-v10-measure{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;font-size:24px;font-weight:650;line-height:1.3;letter-spacing:-.025em;color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-v10-measure span{font-size:var(--public-supporting-size);font-weight:400;letter-spacing:0;white-space:nowrap}
        .vl-v10-temperature{display:flex;align-items:center;gap:15px;flex-wrap:wrap;min-width:0}
        .vl-v10-temperature img{width:52px;height:52px;object-fit:contain;flex:none}
        .vl-v10-big-number{font-size:clamp(42px,22cqw,72px);line-height:1.05;font-weight:650;letter-spacing:-.04em;color:var(--public-brand-green);font-variant-numeric:tabular-nums;white-space:nowrap;min-width:0}
        .vl-v10-range-labels{font-size:var(--public-supporting-size)}
        .vl-v10-range-track{min-width:0}
        .vl-v10-current-panel .vl-v10-panel-title,.vl-v10-current-panel .vl-v10-support,.vl-v10-current-panel .vl-v10-category,.vl-v10-current-panel .vl-v10-measure{word-break:normal;overflow-wrap:break-word;hyphens:none}
        .vl-live-current-guidance{margin:22px 0 28px}
        .vl-live-connected-workspace .vl-live-map-toolbar{justify-content:flex-end}
        .vl-live-connected-workspace .vl-live-side-map .vl-live-map-layer-action{padding:0 8px}
        @media(min-width:768px) and (max-width:1050px){.vl-live-connected-workspace .vl-live-side-map-stage{height:420px;min-height:420px}.vl-live-connected-workspace>.vl-live-current-slot.vl-v10-current-panel{min-height:420px}}
        @media(max-width:767px),(horizontal-viewport-segments:2){.vl-live-connected-workspace .vl-live-side-map-stage{height:clamp(230px,62vw,380px);min-height:0}.vl-live-connected-workspace>.vl-live-current-slot.vl-v10-current-panel{min-height:0;padding:8px 0 0;gap:16px}.vl-v10-section-title{font-size:var(--public-mobile-section-size)}.vl-v10-gauge-number{font-size:clamp(42px,20cqw,64px)}}
        @media(max-width:360px){.vl-v10-big-number{font-size:clamp(36px,17cqw,56px)}.vl-v10-temperature{gap:8px}.vl-v10-gauge-number{font-size:clamp(40px,20cqw,53px)}}
        @media(forced-colors:active){.vl-v10-gauge-svg,.vl-v10-range-track{forced-color-adjust:none}}

        .vl-live-connected-workspace .nc-v10-trend-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:80px;margin:80px 0 0;min-width:0}
        .vl-live-connected-workspace .nc-v10-trend-grid>.vl-live-section{min-width:0;max-width:none;margin:0;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none}
        .vl-live-connected-workspace .nc-v10-trend-grid .vl-live-section-title{font-size:var(--public-section-size);line-height:var(--public-section-leading);font-weight:var(--public-section-weight);letter-spacing:var(--public-section-tracking);margin:0 0 22px;color:var(--public-heading)}
        .vl-live-connected-workspace .nc-v10-trend-grid .vl-live-wx-history{margin:0;padding:0;border:0;background:transparent}
        @media(max-width:767px){.vl-live-connected-workspace .nc-v10-trend-grid{gap:64px;margin-top:64px}.vl-live-connected-workspace .nc-v10-trend-grid .vl-live-section-title{font-size:var(--public-mobile-section-size)}}

        .vl-live-current-guidance{margin:26px 0 0;min-width:0}
        .vl-live-connected-workspace>.nc-v10-measurements{margin:30px 0 0;padding:0;min-width:0;border:0;background:transparent}
        .nc-v10-measure-title{font-size:22px;font-weight:700;line-height:1.27;letter-spacing:-.25px;color:var(--public-heading);margin:0}
        .nc-v10-measure-grid{list-style:none;padding:0;margin:16px 0 0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0 28px;min-width:0}
        .nc-v10-measure{min-width:0;padding:15px 0 17px;border-bottom:1px solid #e0edc6;background:transparent}
        .nc-v10-measure-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:17px;font-weight:600;line-height:1.4;color:var(--public-brand-green);min-width:0}
        .nc-v10-measure-head span{min-width:0;overflow-wrap:break-word}
        .nc-v10-measure-value{font-size:var(--public-measure-size);font-weight:650;line-height:1.25;color:var(--public-heading);font-variant-numeric:tabular-nums;overflow-wrap:break-word}
        .nc-v10-measure-value small{font-size:16px;font-weight:400;color:var(--public-brand-green);margin-inline-start:5px;white-space:normal}
        .nc-v10-measure-desc{font-size:16px;line-height:1.4;color:var(--public-brand-green);margin-top:5px;overflow-wrap:break-word}
        @media(max-width:1050px){.nc-v10-measure-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
        @media(max-width:767px){.nc-v10-measure-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px}}
        @media(max-width:360px){.nc-v10-measure-grid{grid-template-columns:minmax(0,1fr)}}

        .nc-v10-utility-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:56px;align-items:start;margin:80px 0 0;min-width:0;width:100%}
        .nc-v10-utility{min-width:0;width:100%;padding:0;border:0;background:transparent;color:var(--public-brand-green)}
        .nc-v10-utility-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0}
        .nc-v10-utility-head h2{font-size:var(--public-section-size);line-height:var(--public-section-leading);font-weight:700;letter-spacing:var(--public-section-tracking);margin:0;color:var(--public-heading)}
        .nc-v10-utility-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;align-items:start;margin-top:20px;min-width:0}
        .nc-v10-utility-pane{min-width:0;position:relative}
        .nc-v10-world-datetime{display:block;margin-top:20px;min-width:0}
        .nc-v10-world-datetime strong{display:flex;align-items:baseline;gap:6px;flex-wrap:nowrap;white-space:nowrap;font-size:clamp(25px,2.45vw,36px);font-weight:650;line-height:1.2;letter-spacing:-.035em;font-variant-numeric:tabular-nums;color:var(--public-brand-green)}
        .nc-v10-world-datetime strong span{font-size:15px;font-weight:600;letter-spacing:0;white-space:nowrap}
        .nc-v10-world-datetime small{display:block;font-size:16px;line-height:1.45;margin-top:4px;color:var(--public-brand-green);overflow-wrap:break-word;word-break:normal}
        .nc-v10-world-datetime small:last-child,.nc-v10-world-address{font-size:14px;line-height:1.45;color:var(--public-brand-green);display:block;margin-top:2px;overflow-wrap:break-word;word-break:normal}
        .nc-v10-fx-picker :global(.public-picker-trigger){min-height:72px}
        .nc-v10-amount-field{display:block;margin-top:18px;min-width:0;font-size:16px;line-height:1.4}
        .nc-v10-amount-line{display:flex;align-items:baseline;gap:8px;min-height:52px;border-bottom:2px solid var(--public-brand-lime)}
        .nc-v10-amount-line input{width:100%;min-width:0;border:0;background:transparent;font-size:30px;line-height:1.3;font-weight:600;color:var(--public-brand-green);padding:8px 0;font-variant-numeric:tabular-nums}
        .nc-v10-amount-line small{font-size:14px;flex:none;white-space:nowrap}
        .nc-v10-fx-result{display:flex;flex-direction:column;gap:0;margin-top:18px;min-width:0}
        .nc-v10-fx-result>strong{font-size:30px;line-height:1.3;font-weight:600;min-height:52px;padding:8px 0;border-bottom:2px solid var(--public-brand-lime);color:var(--public-brand-green);overflow-wrap:break-word;font-variant-numeric:tabular-nums}
        .nc-v10-fx-result small{font-size:14px;line-height:1.45;margin-top:12px;overflow-wrap:break-word}
        .nc-v10-fx-result>span{font-size:16px;line-height:1.4}
        .nc-v10-utility-result{border-top:1px solid #e0edc6;padding-top:12px;margin-top:18px;font-size:17px;line-height:1.45;min-width:0}
        .nc-v10-utility-result h3{font-size:16px;font-weight:600;line-height:1.45;margin:0;color:var(--public-brand-green)}
        .nc-v10-utility-result strong{font-size:24px;line-height:1.25;font-weight:650;display:block;color:var(--public-heading)}
        .vl-live-tools:has(.nc-v10-utility-grid){margin:0;padding:0;border:0;background:transparent}
        .vl-live-tools-layout:has(>.nc-v10-utility-grid){display:block;width:100%;min-width:0;margin:0;padding:0}
        @media(max-width:1120px){.nc-v10-utility-grid{grid-template-columns:minmax(0,1fr);gap:64px}.nc-v10-world-datetime strong{font-size:36px}.nc-v10-utility-pair{gap:28px}}
        @media(max-width:767px){.nc-v10-utility-head h2{font-size:var(--public-mobile-section-size)}.nc-v10-utility-grid{gap:56px;margin-top:64px}.nc-v10-utility-pair{gap:16px}.nc-v10-world-datetime strong{font-size:32px}}
        @media(max-width:540px){.nc-v10-utility-pair{grid-template-columns:minmax(0,1fr);gap:24px;margin-top:16px}.nc-v10-fx-picker :global(.public-picker-trigger){min-height:60px}.nc-v10-world-datetime{margin-top:12px}.nc-v10-world-datetime strong{font-size:36px}.nc-v10-amount-field,.nc-v10-fx-result{margin-top:12px}}
        @media(max-width:360px){.nc-v10-world-datetime strong{font-size:32px}}

        /* V13 Light Observatory, scoped to the connected Nano Climate route.
           Same card proportions as the locked reference; the illustration is replaced by the live roadmap. */
        .vl-live-connected-workspace[data-v13-mode]{--nc-gutter:clamp(16px,2.3vw,30px);--public-responsive-gutter:var(--nc-gutter);--public-safe-gutter-left:max(var(--nc-gutter),var(--safe-left,0px));--public-safe-gutter-right:max(var(--nc-gutter),var(--safe-right,0px));box-sizing:border-box;--nc-ink:var(--public-heading);--nc-body:var(--public-body);--nc-radius:var(--nc-card-radius,var(--public-card-radius));--nc-line:#e3e9d7;max-width:calc(var(--public-content-max) + var(--public-safe-gutter-left) + var(--public-safe-gutter-right));padding-inline:var(--public-responsive-gutter);padding-left:var(--public-safe-gutter-left);padding-right:var(--public-safe-gutter-right);grid-template-columns:minmax(0,1.05fr) minmax(0,1fr) minmax(0,.91fr) minmax(0,.91fr);grid-template-areas:'search search search search' 'location location location location' 'current map guidance context' 'details details details details' 'content content content content';gap:16px;align-items:stretch;color:var(--nc-body)}
        .vl-live-connected-workspace[data-v13-mode=weather]{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) minmax(0,1fr);grid-template-areas:'search search search' 'location location location' 'current map context' 'details details details' 'content content content'}
        .vl-live-connected-workspace[data-v13-hero=true]{grid-template-areas:'ncHero ncHero ncHero ncHero' 'current map guidance context' 'details details details details' 'content content content content';padding-top:36px}
        .vl-live-connected-workspace[data-v13-hero=true][data-v13-mode=weather]{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) minmax(0,1fr);grid-template-areas:'ncHero ncHero ncHero' 'current map context' 'details details details' 'content content content'}
        .nc-v15-hero-frame,.nc-v15-hero-left{display:contents}
        .vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame{grid-area:ncHero;display:grid;grid-template-columns:minmax(0,1.06fr) minmax(0,.98fr);gap:clamp(28px,4vw,64px);align-items:center;min-width:0;position:relative;isolation:isolate;margin:0 -2px 8px;padding:0 15px 42px}
        .vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame:after{content:"";position:absolute;z-index:-1;bottom:0;inset-inline-start:-25px;inset-inline-end:40%;height:49px;background:radial-gradient(ellipse at 18% 100%,#edf1db 0 47%,transparent 48%),radial-gradient(ellipse at 54% 100%,#e7efd0 0 55%,transparent 56%);opacity:.82;pointer-events:none}
        .vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left{display:flex;flex-direction:column;align-items:stretch;min-width:0}
        .nc-v13-hero-copy{min-width:0;margin:0}
        .nc-v13-hero-clock{min-width:0;align-self:center;margin:0}
        .vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left>.vl-live-map-search{align-self:stretch;margin:28px 0 0;width:100%;max-width:none}
        .vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left>.vl-live-workspace-location{margin:17px 0 0;align-self:stretch;width:100%;min-width:0;max-width:100%;container-type:inline-size}
        .vl-live-connected-workspace[data-v13-mode] .nc-v15-hero-left>.vl-live-map-search .vl-live-search-field{min-height:var(--public-search-compact-height)}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input{font-size:var(--public-mobile-form-font-size);font-weight:400;color:var(--nc-body)}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-reading-header{margin:0;padding:0;gap:12px}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-location-label strong{font-size:25px;font-weight:700;letter-spacing:-.6px;color:var(--nc-ink)}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-air-toggle{background:var(--public-control-surface);width:auto;min-width:0;border:0;border-radius:var(--public-choice-radius)}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-air-toggle-btn{min-width:96px;min-height:47px;font-size:16px;font-weight:600;color:var(--public-brand-green)}
        .vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:310px;align-self:stretch;padding:22px 23px;margin:0;border-radius:var(--nc-radius);border:1px solid #e8eed9;background:var(--nc-air-surface,#f2f9de);color:var(--nc-body);box-shadow:none;justify-content:flex-start}
        .vl-live-connected-workspace[data-v13-mode]>.nc-v13-context{grid-area:context;background:#fff;border-color:var(--nc-card-border,var(--public-card-hairline));box-shadow:none}
        .vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{grid-area:guidance;background:var(--nc-health-surface,#f2f7e1);border-color:var(--nc-health-line,#e8eed9);padding:22px 21px;gap:9px}
        .nc-v13-card-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap}
        .nc-v13-card-heading h2,.nc-v13-health>h2{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:-.25px;margin:0;color:var(--nc-ink)}
        .nc-v13-card-heading small,.nc-v13-card-date{font-size:var(--public-meta-size);line-height:1.35;color:var(--public-body)}
        .nc-v13-card-date{font-size:var(--public-meta-size);margin-top:auto}
        .nc-v13-reading-line{display:flex;align-items:baseline;gap:9px;flex-wrap:wrap;line-height:1;margin:3px 0}
        .nc-v13-reading-line .nc-v13-reading-number,.nc-v13-current .nc-v13-reading-number{position:static;inset:auto;text-align:start;display:inline-block;font-size:var(--public-reading-size);font-variant-numeric:tabular-nums;color:var(--nc-ink);font-weight:730;letter-spacing:-.06em;line-height:.98}
        .nc-v13-current .vl-v10-temperature .nc-v13-reading-number{font-size:var(--public-temperature-size)}
        .nc-v13-reading-line>b{font-size:17px;color:var(--nc-ink)}
        .nc-v13-current .nc-v13-category strong{display:inline-flex;border-radius:99px;background:#f9e5ad;color:#3c3119;font-size:16px;line-height:1.35;padding:6px 13px;font-weight:650}
        .nc-v13-current .vl-v10-support{color:var(--nc-body);font-size:var(--public-supporting-size);line-height:1.42;margin:0}
        .nc-v13-current .vl-v10-measure{font-size:26px;color:var(--nc-ink);font-weight:700}
        .nc-v13-current .vl-v10-panel-rule{border-top:1px solid #e1e7d5;padding-top:12px}
        .nc-v13-current .vl-v10-measure span{font-size:14px;color:var(--nc-body);font-weight:400}
        .nc-v13-scale{margin-top:auto;min-width:0;color:#536259;font-size:11px}
        .nc-v13-scale svg{display:block;width:100%;height:16px;overflow:visible}
        .nc-v13-scale .vl-v10-gauge-labels{font-size:10px;margin-top:6px;color:#536259;gap:3px}
        .nc-v13-weather-temp{font-size:var(--public-temperature-size);font-variant-numeric:tabular-nums;font-weight:730;letter-spacing:-.04em;line-height:1.05;color:var(--nc-ink);margin:12px 0 0;overflow-wrap:break-word}
        .nc-v13-weather-condition{font-size:13px;line-height:1.45;color:var(--nc-body)}
        .nc-v13-context-rows{border-top:1px solid #e5e8de;margin-top:2px}
        .nc-v13-context-rows>div{display:flex;align-items:center;gap:8px;min-height:46px;font-size:14px;line-height:1.35;border-bottom:1px solid #eceee5;min-width:0;flex-wrap:wrap}
        .nc-v13-context-rows>div:last-child{border:0}
        .nc-v13-context-rows>div b{margin-inline-start:auto;font-weight:650;color:var(--nc-ink);text-align:end;white-space:normal}
        .nc-v13-context-rows svg{width:20px;height:20px;flex:none;fill:none;stroke:#49614d;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
        .vl-live-connected-workspace[data-v13-mode]>.vl-live-side-map{grid-area:map;display:flex;align-self:stretch;justify-content:stretch;min-height:310px;max-width:none;width:100%;margin:0;padding:0;border:0;background:transparent;box-shadow:none;border-radius:var(--nc-radius);gap:5px}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-side-map-stage{flex:1 1 auto;min-height:280px;height:auto;max-height:none;border-radius:var(--nc-radius);border:0;overflow:hidden}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-map-toolbar{justify-content:center;flex-wrap:wrap}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-map-layer-action{min-height:44px;font-size:13px;background:#fff;color:var(--nc-ink);border-radius:9px;border:1px solid #e3e9d7}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-map-layer-action[aria-pressed=true]{background:var(--public-brand-lime)}
        .nc-v13-unitbar{grid-area:scenehead;justify-content:flex-end!important;margin:0!important;min-height:0}
        .vl-live-connected-workspace[data-v13-mode]>.nc-v10-measurements{margin:16px 0 0}
        .nc-v13-section-head{display:flex;align-items:baseline;gap:18px;flex-wrap:wrap;margin-bottom:18px}
        .nc-v13-section-head .nc-v10-measure-title{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:1.15;letter-spacing:-.8px;color:var(--nc-ink)}
        .nc-v13-section-head p{font-size:16px;color:#56635a;margin:0}
        .nc-v13-pollutant-layout{display:grid;grid-template-columns:minmax(0,.72fr) minmax(0,2.05fr);gap:12px;align-items:stretch}
        .nc-v13-dominant{padding:24px;border-radius:var(--nc-radius);background:var(--nc-air-surface,#f2f9de);border:1px solid #e8eed9;position:relative;isolation:isolate;overflow:hidden;color:var(--nc-ink);min-width:0}
        .nc-v13-dominant:after{content:"";position:absolute;z-index:-1;bottom:-30px;right:-25px;width:190px;height:110px;background:radial-gradient(ellipse at 62% 80%,#dceab7 0 45%,transparent 46%),radial-gradient(ellipse at 18% 100%,#e6efcc 0 62%,transparent 63%);opacity:.7}
        .nc-v13-dominant>span{font-size:17px;font-weight:650}
        .nc-v13-dominant h3{font-size:clamp(34px,3.5vw,49px);font-weight:730;line-height:1.1;letter-spacing:-.04em;margin:20px 0 3px;color:var(--nc-ink)}
        .nc-v13-dominant-value{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;font-size:clamp(29px,3vw,44px);font-weight:700;line-height:1.15;letter-spacing:-.04em;overflow-wrap:break-word}
        .nc-v13-dominant-value small{font-size:17px;font-weight:400;letter-spacing:0}
        .nc-v13-dominant p{font-size:16px;color:var(--nc-body);margin:12px 0 0}
        .nc-v13-measure-table{min-width:0;border:1px solid var(--public-card-hairline);border-radius:var(--nc-radius);padding:10px 18px 12px;background:var(--public-bg);box-shadow:none}
        .nc-v13-measure-table .nc-v10-measure-grid{display:grid;grid-template-columns:1fr;margin:0;gap:0}
        .nc-v13-table-head,.nc-v13-measure-table .nc-v10-measure{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.95fr) minmax(0,1fr) minmax(0,.8fr);align-items:center;gap:13px;padding:6px 4px}
        .nc-v13-table-head{font-size:12px;line-height:1.3;color:#68736b;align-items:end}
        .nc-v13-measure-table .nc-v10-measure{min-height:44px;border:0;border-top:1px solid #e9ebe1}
        .nc-v13-measure-table .nc-v10-measure-head{justify-content:flex-start;gap:2px;font-size:16px;font-weight:650;color:var(--nc-ink);line-height:1.3}
        .nc-v13-measure-head span,.nc-v13-measure-table .nc-v10-measure-head>span{display:flex;gap:10px;align-items:center;min-width:0}
        .nc-v13-measure-table .nc-v10-measure-head i{width:10px;height:10px;flex:none;border-radius:50%;background:#a7c742}
        .nc-v13-is-dominant .nc-v10-measure-head i{background:#e5974c}
        .nc-v13-measure-table .nc-v10-measure-value{font-size:18px;font-weight:680;line-height:1.35;display:flex;gap:4px;align-items:baseline;flex-wrap:wrap;color:var(--nc-ink)}
        .nc-v13-measure-table .nc-v10-measure-value small{font-size:12px;color:#536259;font-weight:400;margin:0}
        .nc-v13-measure-table .nc-v10-measure-desc{font-size:13px;line-height:1.4;margin:0;color:#536259}
        .nc-v13-pollutant-bar{min-width:0}
        .nc-v13-peak-missing,.nc-v13-table-note{font-size:11px;line-height:1.4;color:#58645b}
        .nc-v13-table-note{margin:9px 4px 0}
        .nc-v13-weather-table .nc-v10-measure-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:0 24px}
        .nc-v13-weather-table .nc-v10-measure{display:flex;flex-direction:column;align-items:flex-start;gap:5px;padding:14px 0;border-top:0;border-bottom:1px solid #e5e8de}
        .nc-v13-weather-table .nc-v10-measure-value{font-size:24px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-trend-grid{margin:38px 0 0;gap:38px}
        /* Status and incomplete readings must remain readable on the shared light card surfaces. */
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-trend-grid p[role='status'],.vl-live-connected-workspace[data-v13-mode] .nc-v10-trend-grid .vl-live-reading-note{color:var(--public-heading);opacity:1}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-trend-grid .vl-live-section-title{font-size:var(--public-section-size);font-weight:var(--public-section-weight);margin:0 0 18px;color:var(--nc-ink)}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:38px 0 0;align-items:stretch}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility{padding:var(--space-5) var(--space-6);border:1px solid var(--public-card-hairline);border-radius:var(--nc-radius);background:var(--public-bg);box-shadow:none;color:var(--nc-body)}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head h2{font-size:26px;line-height:1.2;letter-spacing:-.6px;font-weight:var(--public-card-weight);color:var(--nc-ink)}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{gap:18px;margin-top:16px;align-items:start}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane+.nc-v10-utility-pane{border-inline-start:1px solid #e1e7d3;padding-inline-start:18px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-world-datetime strong{font-size:clamp(24px,2.65vw,38px);color:var(--nc-ink);font-weight:720}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-result{padding:10px 13px;background:#eff5dd;border:0;border-radius:12px;margin-top:15px;font-size:14px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-fx-result>strong,.vl-live-connected-workspace[data-v13-mode] .nc-v10-amount-line input{font-size:29px;color:var(--nc-ink)}
        @media(max-width:900px){.vl-live-connected-workspace[data-v13-mode],.vl-live-connected-workspace[data-v13-mode=weather]{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:'search search' 'location location' 'current map' 'guidance context' 'details details' 'content content';gap:14px}.vl-live-connected-workspace[data-v13-hero=true],.vl-live-connected-workspace[data-v13-hero=true][data-v13-mode=weather]{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:'ncHero ncHero' 'current map' 'guidance context' 'details details' 'content content'}.vl-live-connected-workspace[data-v13-hero=true][data-v13-mode=weather]{grid-template-areas:'ncHero ncHero' 'current map' 'context context' 'details details' 'content content'}.nc-v13-hero-copy,.nc-v13-hero-clock{margin-inline:0}.vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left>.vl-live-map-search,.vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left>.vl-live-workspace-location{margin-inline:0}.nc-v13-pollutant-layout{grid-template-columns:minmax(0,.85fr) minmax(0,2fr)}.nc-v13-table-head{display:none}.nc-v13-measure-table .nc-v10-measure{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:6px 12px;padding:12px 0}.nc-v13-measure-table .nc-v10-measure-value{justify-content:flex-end}.nc-v13-measure-table .nc-v10-measure-desc{text-align:end}.nc-v13-measure-table .nc-v10-measure:first-child{border-top:0}.nc-v13-weather-table .nc-v10-measure-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility{padding:17px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{gap:11px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane+.nc-v10-utility-pane{padding-inline-start:11px}}
        @media(max-width:640px),(horizontal-viewport-segments:2){.vl-live-connected-workspace[data-v13-mode],.vl-live-connected-workspace[data-v13-hero=true],.vl-live-connected-workspace[data-v13-hero=true][data-v13-mode=weather]{grid-template-columns:minmax(0,1fr);grid-template-areas:'ncHero' 'current' 'map' 'guidance' 'context' 'details' 'content';gap:12px;padding-top:20px}.vl-live-connected-workspace[data-v13-hero=true][data-v13-mode=weather]{grid-template-areas:'ncHero' 'current' 'map' 'context' 'details' 'content'}.nc-v13-hero-clock{margin:0 0 15px}.vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left>.vl-live-workspace-location{margin:0 0 10px}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{min-height:0;padding:20px;gap:12px}.vl-live-connected-workspace[data-v13-mode]>.vl-live-side-map{min-height:235px}.vl-live-connected-workspace[data-v13-mode] .vl-live-side-map-stage{min-height:235px;height:235px;flex:none}.nc-v13-card-heading h2{font-size:var(--public-card-size)}.nc-v13-current .nc-v13-reading-number{font-size:68px}.nc-v13-current .vl-v10-temperature .nc-v13-reading-number{font-size:44px}.nc-v13-pollutant-layout{grid-template-columns:minmax(0,1fr)}.nc-v13-section-head{gap:5px;align-items:start;flex-direction:column}.nc-v13-measure-table{padding:8px 13px 11px}.nc-v13-dominant{padding:19px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-trend-grid{margin-top:28px;gap:28px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-grid{grid-template-columns:minmax(0,1fr);gap:12px;margin-top:26px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{grid-template-columns:repeat(2,minmax(0,1fr))}.vl-live-connected-workspace[data-v13-mode] .nc-v10-world-datetime strong{font-size:26px}.vl-live-connected-workspace[data-v13-mode] .vl-live-air-toggle-btn{min-width:78px;min-height:44px;font-size:13px}.vl-live-connected-workspace[data-v13-mode] .vl-live-location-label strong{font-size:22px}}
        @media(max-width:340px){.vl-live-connected-workspace[data-v13-mode]{padding-inline:var(--public-responsive-gutter)}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{grid-template-columns:minmax(0,1fr)}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane+.nc-v10-utility-pane{border-inline-start:0;border-top:1px solid #e1e7d3;padding:10px 0 0}.nc-v13-measure-table .nc-v10-measure-value{font-size:16px}.nc-v13-measure-table .nc-v10-measure-head{font-size:14px}}

        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head{align-items:center}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head h2{display:flex;align-items:center;gap:10px}.nc-v10-utility-head h2 svg{width:24px;height:24px;flex:none;fill:none;stroke:var(--public-brand-green);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane{container-type:inline-size}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-world-datetime strong{font-size:clamp(22px,14cqw,38px)}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-world-datetime strong span{font-size:13px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head small{font-size:13px;color:#536259;font-weight:400}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-fx-result>small{font-size:12px;color:#536259}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-amount-field{margin-top:8px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-fx-result{margin-top:8px}
        @media(min-width:641px) and (max-width:900px){.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head h2{font-size:22px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-fx-result>strong,.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-amount-line input{font-size:24px}}
        @media(max-width:340px){.vl-live-connected-workspace[data-v13-mode] .nc-v10-world-datetime strong{font-size:32px}}

        /* V13.1: semantic surfaces and homepage-scale headings, without changing provider data. */
        .vl-live-connected-workspace[data-v13-mode=weather]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode=air]>.nc-v13-context{background:var(--nc-weather-surface,#eff6ff);border-color:var(--nc-weather-line,#d6e3f5)}
        .vl-live-connected-workspace[data-v13-mode=weather]>.nc-v13-current .vl-v10-panel-rule,.vl-live-connected-workspace[data-v13-mode=air]>.nc-v13-context .nc-v13-context-rows,.vl-live-connected-workspace[data-v13-mode=air]>.nc-v13-context .nc-v13-context-rows>div{border-color:var(--nc-weather-line,#d6e3f5)}
        .vl-live-connected-workspace[data-v13-mode] .nc-v13-card-heading .vl-live-unit-prefs{display:flex;gap:0;flex-wrap:nowrap;background:#fff;border-radius:999px;padding:0}
        .vl-live-connected-workspace[data-v13-mode] .nc-v13-card-heading .vl-live-unit-prefs button{border-radius:999px;font-size:14px} .vl-live-connected-workspace[data-v13-mode] .nc-v13-card-heading .vl-live-unit-prefs :global(button[data-wcs="components-vayuloklive"]){border-radius:999px;font-size:14px}
        .nc-v13-weather-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;min-width:0}
        .nc-v14-reading-change{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;margin:0;color:#536259;font-size:12px;line-height:1.4}.nc-v14-reading-change strong{color:var(--nc-ink);font-weight:650;font-size:14px;font-variant-numeric:tabular-nums}
        .nc-v14-humidity-track{display:block;width:100%;max-width:210px;margin:6px 0 0}.nc-v14-uv-track{display:block;position:relative;width:100%;height:8px;border-radius:99px;max-width:210px;margin:6px 0 0}
        .nc-v14-uv{display:flex;flex-direction:column;gap:4px;width:100%;max-width:210px;font-size:13px;color:#536259}.nc-v14-uv-track{background:linear-gradient(to right,#6ba557 0 20%,#d4cc48 20% 40%,#e9a743 40% 60%,#d46a51 60% 80%,#9464aa 80% 100%);margin:9px 0 0}.nc-v14-uv-track:dir(rtl){background:linear-gradient(to left,#6ba557 0 20%,#d4cc48 20% 40%,#e9a743 40% 60%,#d46a51 60% 80%,#9464aa 80% 100%)}
        .nc-v14-uv-track i{position:absolute;top:-5px;width:3px;height:17px;background:#1a1a1a;border-radius:2px;transform:translateX(-50%)}.nc-v14-uv-track:dir(rtl) i{transform:translateX(50%)}.nc-v14-uv-labels{display:flex;justify-content:space-between}
        .nc-v14-wind-compass{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:#40584a}.nc-v14-wind-compass svg{width:82px;height:82px;max-width:100%;flex:none}.nc-v14-wind-compass small{font-size:12px;color:#536259}
        @media(forced-colors:active){.nc-v14-uv-track{border:1px solid CanvasText}.nc-v14-uv-track i{background:Highlight}}
        .nc-v13-weather-group-title{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);color:var(--public-heading);margin:8px 0 12px}
        .nc-v13-weather-groups .nc-v13-weather-table .nc-v10-measure-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:0 20px}
        .nc-v13-weather-groups .nc-v10-measure-head{font-size:var(--public-supporting-size)}
        .nc-v13-weather-groups .nc-v10-measure-value{font-size:22px}
        .nc-v13-weather-groups .nc-v10-measure-value,.nc-v13-current .vl-v10-big-number{overflow-wrap:normal;word-break:normal}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility{background:var(--public-bg);border-color:var(--nc-card-border,var(--public-card-hairline))}
        .vl-live-connected-workspace[data-v13-mode=weather]>.nc-v13-context{background:var(--nc-air-surface,#f2f9de);border-color:#e8eed9}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]{min-height:var(--public-search-compact-height);border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);background:transparent;padding-block:0;padding-inline:10px 10px;box-shadow:none;font-size:var(--public-mobile-form-font-size);font-weight:400}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]:focus{outline:none;box-shadow:var(--public-search-focus-shadow)}
        @media(hover:hover) and (pointer:fine){.vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]:hover{background:var(--public-hover-surface)}}
        @media(forced-colors:active){.vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]:focus{outline:2px solid Highlight}}
        @media(min-width:901px) and (max-width:1120px){.vl-live-connected-workspace[data-v13-mode]{gap:11px}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{padding:15px;gap:9px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{gap:12px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane+.nc-v10-utility-pane{padding-inline-start:12px}}
        @media(max-width:767px){.nc-v13-weather-groups{grid-template-columns:minmax(0,1fr);gap:12px}.vl-live-connected-workspace[data-v13-mode] .nc-v13-section-head .nc-v10-measure-title,.vl-live-connected-workspace[data-v13-mode] .nc-v10-trend-grid .vl-live-section-title{font-size:var(--public-mobile-section-size)}}
        @media(max-width:340px){.nc-v13-weather-groups .nc-v13-weather-table .nc-v10-measure-grid{grid-template-columns:minmax(0,1fr)}}

        /* V13.5 approved reference: independent hero, exact utility and responsive dimensions. */
        .vl-live-connected-workspace[data-v13-mode] .nc-v13-card-heading h2,.vl-live-connected-workspace[data-v13-mode] .nc-v13-health>h2{font-size:clamp(15px,1.38vw,19px);font-weight:700;line-height:1.35}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-fx-picker :global(.public-picker-trigger){min-height:58px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-fx-result>strong,.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-amount-line input{font-size:clamp(23px,2.2vw,30px);line-height:1.3;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-fx-result{min-height:54px;min-width:0;overflow-wrap:anywhere}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-fx-result[aria-busy=true]{background:linear-gradient(90deg,#f2f5eb 20%,#f9faf6 50%,#f2f5eb 80%);border-radius:8px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-result,.vl-live-connected-workspace[data-v13-mode] .nc-v10-world-datetime strong{font-variant-numeric:tabular-nums}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head h2 svg{stroke:#40584a}
        @media(min-width:901px) and (max-width:1120px){.vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame{gap:28px;padding-inline:8px}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{padding:16px 15px}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context{gap:12px}}
        @media(max-width:1100px){.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-grid{grid-template-columns:minmax(0,1fr);gap:16px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{gap:18px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane+.nc-v10-utility-pane{padding-inline-start:18px}}
        @media(max-width:900px){.vl-live-connected-workspace[data-v13-mode=weather]:not([data-v13-hero=true]){grid-template-areas:'search search' 'location location' 'current map' 'context context' 'details details' 'content content'}.vl-live-connected-workspace[data-v13-hero=true]{padding-top:25px}.vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame{grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;padding:0 0 30px}.vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left>.vl-live-map-search{margin-top:20px}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{padding:20px;min-height:260px}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{gap:9px}.vl-live-connected-workspace[data-v13-mode]>.vl-live-side-map{min-height:300px}.vl-live-connected-workspace[data-v13-mode] .vl-live-side-map-stage{min-height:280px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility{padding:18px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head h2{font-size:26px}}
        @media(max-width:640px),(horizontal-viewport-segments:2){.vl-live-connected-workspace[data-v13-mode]{--nc-gutter:16px}.vl-live-connected-workspace[data-v13-mode]:not([data-v13-hero=true]){grid-template-areas:'search' 'location' 'current' 'map' 'guidance' 'context' 'details' 'content'}.vl-live-connected-workspace[data-v13-mode=weather]:not([data-v13-hero=true]){grid-template-areas:'search' 'location' 'current' 'map' 'context' 'details' 'content'}.vl-live-connected-workspace[data-v13-hero=true]{padding-top:17px}.vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame{grid-template-columns:minmax(0,1fr);gap:22px;margin:0;padding:0 0 14px}.vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame:after{display:none}.vl-live-connected-workspace[data-v13-hero=true] .nc-v15-hero-left>.vl-live-workspace-location{margin:14px 0 0}.nc-v13-hero-clock{margin:0}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{min-height:0}.vl-live-connected-workspace[data-v13-mode]>.vl-live-side-map{min-height:235px}.vl-live-connected-workspace[data-v13-mode] .vl-live-side-map-stage{min-height:235px;height:235px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-grid{gap:12px;margin-top:32px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{gap:12px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane+.nc-v10-utility-pane{padding-inline-start:12px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-head h2{font-size:25px}.vl-live-connected-workspace[data-v13-mode] .nc-v10-world-datetime strong{font-size:clamp(21px,6.4vw,30px);white-space:normal}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-fx-result>strong,.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .nc-v10-amount-line input{font-size:24px}}
        @media(max-width:360px){.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pair{grid-template-columns:minmax(0,1fr)}.vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane+.nc-v10-utility-pane{border-inline-start:0;border-top:1px solid #e1e7d3;padding:10px 0 0}.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-context,.vl-live-connected-workspace[data-v13-mode]>.nc-v13-health{padding:17px}}
        /* Reserve the mobile current-card footprint while its first live readings arrive. */
        @media(max-width:640px),(horizontal-viewport-segments:2){.vl-live-connected-workspace[data-v13-mode]>.nc-v13-current{min-block-size:300px}}
`}</style>
      {/* SearchableLocationField renders outside this component's styled-jsx scope, so its
          Nano Climate paint is global and keyed to the classes passed to the field. */}
      <style jsx global>{`
        .vl-live .ui-location-field,.vl-live .ui-location-field *{box-sizing:border-box}
        .vl-live .ui-location-field input{font:inherit}
        .vl-live .ui-location-field input:focus-visible{outline:none}
        .vl-live-utility-search{position:relative;min-width:0;min-height:var(--public-search-height);margin-top:2px}
        .vl-live-utility-search>input{width:auto;min-height:var(--public-search-height);min-width:0;padding-block:0;padding-inline:10px var(--public-search-end-padding,2px);border:0;border-radius:var(--public-search-field-radius);background:transparent;color:var(--public-text);font-size:var(--public-mobile-form-font-size);font-weight:400;font-family:inherit;outline:none;transition:border-color .2s,box-shadow .2s}
        .vl-live-utility-search>input:not(:placeholder-shown){padding-inline-end:var(--public-search-end-padding,2px)}
        .vl-live-utility-search>input::placeholder{color:var(--public-muted);font-weight:400}
        .vl-live-utility-search>input::-webkit-search-cancel-button,.vl-live-utility-search>input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .vl-live-utility-search>input::-ms-clear{display:none;width:0;height:0}
        .vl-live-utility-search>input:focus{outline:none;box-shadow:var(--public-search-focus-shadow)}
        @media (forced-colors:active){.vl-live-utility-search>input:focus{outline:2px solid Highlight;outline-offset:-2px}}
        .ui-location-results{position:absolute;z-index:34;top:calc(100% + 7px);inset-inline:0;margin:0;padding:6px;list-style:none;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);background:#fff;box-shadow:none}
        .ui-location-results li{display:flex;flex-direction:column;gap:2px;padding:10px 11px;border-radius:var(--radius-md,10px);cursor:pointer}
        .ui-location-results li.is-active,.ui-location-results li:hover{background:var(--lime-tint)}
        .ui-location-results strong{color:var(--heading);font-size:var(--vl-data-size);font-weight:700}
        .ui-location-results small{color:var(--muted);font-size:var(--vl-subtext-size)}
        .ui-location-empty{position:absolute;top:calc(100% + 7px);inset-inline:0;z-index:33;padding:10px 12px;border:1px solid var(--hair);border-radius:var(--radius-lg,12px);background:#fff;color:var(--muted);font-size:var(--vl-subtext-size);box-shadow:none}
        .vl-live-search-field{position:relative;margin:0}
        .vl-live-search-field input{width:100%;margin:0;min-height:var(--public-search-compact-height);box-sizing:border-box;border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);background:transparent;padding-block:0;padding-inline:10px var(--public-search-end-padding,44px);font-size:var(--public-mobile-form-font-size);font-weight:400;line-height:1.3;color:var(--public-body);font-family:inherit;outline:none;transition:border-color .2s,box-shadow .2s}
        .vl-live-search-field input:not(:placeholder-shown){padding-inline-end:90px;padding-inline-end:var(--public-search-end-padding,90px)}
        .vl-live-search-field input::placeholder{color:var(--public-muted)}
        .vl-live-search-field input::-webkit-search-cancel-button,.vl-live-search-field input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .vl-live-search-field input::-ms-clear{display:none;width:0;height:0}
        .ui-location-panel{position:absolute;z-index:34;top:100%;inset-inline:0;background:var(--public-bg);border:1px solid var(--public-hairline);border-top:0;border-radius:0 0 var(--public-search-shell-radius) var(--public-search-shell-radius);padding:4px 6px 0;box-shadow:0 6px 18px rgba(16,32,24,.10)}
        .ui-location-panel[hidden]{display:none}
        .ui-location-panel .ui-location-results{position:static;max-height:min(288px,40vh);overflow-y:auto;overscroll-behavior:contain;border:0;padding:0;box-shadow:none;background:#fff}
        .ui-location-panel li{min-height:var(--public-picker-option-height);border-radius:var(--public-picker-option-radius);padding:10px 8px;justify-content:center}
        .ui-location-panel li[aria-selected=true]{background:var(--lime)}
        .ui-location-count{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;border-top:1px solid var(--public-hairline);font-size:var(--public-meta-size);color:var(--public-muted);padding:9px 6px}
        .ui-location-credit{color:#5e5e5e;font:400 12px/1.4 Roboto,Arial,sans-serif;white-space:nowrap;max-width:100%}
        .vl-live-clock-layout .ui-location-panel{border-top:0;border-radius:0 0 var(--public-search-shell-radius) var(--public-search-shell-radius);box-shadow:var(--public-picker-panel-shadow)}
        .vl-live-clock-layout .ui-location-count{border:0}
        .vl-live-utility-search .voice-search-mic{inset-inline-end:0}
        .vl-live-search-field,.vl-live-utility-search{max-width:100%;min-width:0}
        .vl-live-clock-layout .vl-live-world-search .ui-location-empty{position:static;flex:1 0 100%;min-width:0;max-width:100%;padding:4px 0;border:0;border-radius:0;background:transparent;overflow-wrap:anywhere}
        .vl-live-clock-layout .vl-live-world-search input::placeholder{color:var(--public-muted);font-weight:var(--public-body-weight)}
        .vl-live-clock-layout .vl-live-world-search input:focus::placeholder{opacity:0}
        .vl-live-connected-workspace .ui-location-count>span[role=status]{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .nc-v10-utility-pane .vl-live-world-search{min-height:72px}
        .nc-v10-utility-pane .vl-live-world-search input{font-size:18px;font-weight:650;min-width:0;color:var(--public-brand-green)}
        @media(max-width:540px){.nc-v10-utility-pane .vl-live-world-search{min-height:60px}}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input{font-size:var(--public-mobile-form-font-size);font-weight:400;color:var(--nc-body)}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .vl-live-world-search{min-height:53px}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .vl-live-world-search input{font-size:var(--public-mobile-form-font-size)}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]{min-height:var(--public-search-compact-height);border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);background:transparent;padding-block:0;padding-inline:10px 10px;box-shadow:none;font-size:var(--public-mobile-form-font-size);font-weight:400}
        .vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]:focus{outline:none;box-shadow:var(--public-search-focus-shadow)}
        @media(hover:hover) and (pointer:fine){.vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]:hover{background:var(--public-hover-surface)}}
        @media(forced-colors:active){.vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input[type=search]:focus{outline:2px solid Highlight}}
        .vl-live-connected-workspace[data-v13-mode] .nc-v10-utility-pane .vl-live-world-search{min-height:58px}
`}</style>
    </section>
  );
};

export default VayuLokLive;
