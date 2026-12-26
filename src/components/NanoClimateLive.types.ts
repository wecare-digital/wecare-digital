/**
 * Shared type/interface declarations for NanoClimateLive.
 *
 * These were extracted VERBATIM from src/components/NanoClimateLive.tsx as part of a pure
 * structural refactor (no behaviour change). The component file re-exports
 * NanoClimateExternalLocation so its public type surface is unchanged for importers.
 */

export type CurrencySide = 'base' | 'quote';

export interface PlaceState {
  name: string;
  addr: string;
  lat: number;
  lng: number;
  placeId?: string;
  viewport?: { north: number; south: number; east: number; west: number };
  regionCode?: string;
}

export interface SearchResult {
  name: string;
  addr: string;
  place?: PlaceState;
  prediction?: {
    placeId?: string;
    toPlace?: () => { id?: string };
  };
}

/* ---- AQI category + severity-form mapping ------------------------------------------
   India AQI (CPCB) bands. Severity is encoded by FORM (dot/bar class) AND the category
   WORD in text, never colour alone (WCAG 1.4.1). NO red anywhere - the ramp walks dark
   green -> lime -> amber, matching the mock's severity ramp. */
export type Sev = 'good' | 'sat' | 'mod' | 'poor' | 'worst' | 'unknown';

/* ---- Health recommendation personas -------------------------------------------------
   Google Air Quality currentConditions returns tailored guidance for seven supported
   populations. These definitions contain LABEL + API KEY + Google Material Symbol only:
   recommendation copy always comes from Google's response, never from static fallback text. */
export type HealthRecommendationKey =
  | 'generalPopulation'
  | 'elderly'
  | 'lungDiseasePopulation'
  | 'heartDiseasePopulation'
  | 'athletes'
  | 'pregnantWomen'
  | 'children';

export type HealthPersonaIcon =
  | 'general'
  | 'elderly'
  | 'respiratory'
  | 'heart'
  | 'athletes'
  | 'pregnant'
  | 'children';

export interface HealthPersonaDefinition {
  id: string;
  label: string;
  apiKey: HealthRecommendationKey;
  icon: HealthPersonaIcon;
}

/* ---- live data shapes ---------------------------------------------------------------
   Every field is optional: a value only enters state once it actually arrived, so the
   markup renders only the fields that are present and never a placeholder. */
export interface AirIndexInfo {
  code: string;
  displayName?: string;
  aqi: number;
  aqiDisplay?: string;
  category?: string;
  dominantPollutant?: string;
  regionCode?: string;
  color?: { red?: number; green?: number; blue?: number; alpha?: number };
}

export interface AirState {
  aqi: number;
  word: string;
  sev: Sev;
  indexName?: string;
  indexCode?: string;
  aqiDisplay?: string;
  regionCode?: string;
  indexes?: AirIndexInfo[];
  universalIndex?: AirIndexInfo;
  localIndex?: AirIndexInfo;
  dominant?: string;
  pollutants: {
    code: string;
    label: string;
    fullName?: string;
    value: number;
    unit: string;
    sources?: string;
    effects?: string;
  }[];
  healthRecommendations?: Partial<Record<HealthRecommendationKey, string>>;
  advisory?: string;
  updatedAt?: string;
}

export interface LocationTimeState {
  timeZoneId: string;
  timeZoneName: string;
  shortLabel: string;
  source: 'default' | 'google' | 'fixed' | 'pending' | 'unavailable';
}

export interface RouteResultState {
  durationSeconds: number;
  distanceMeters: number;
  encodedPolyline?: string;
}

export interface FxRateState {
  base: string;
  quote: string;
  rate: number;
  date: string;
  ts: number;
}

export interface WeatherState {
  temp?: number;
  feelsLike?: number;
  humidity?: number;
  windSpeed?: number;
  windUnit?: string;
  windDir?: string;
  windDeg?: number;
  windGust?: number;
  windGustUnit?: string;
  /** Total liquid-water equivalent precipitation over the past hour (mm). */
  rainMm?: number;
  /** Actual snow amount over the past hour (mm). */
  snowMm?: number;
  rainProb?: number;
  stormProb?: number;
  uv?: number;
  visibilityKm?: number;
  pressureHpa?: number;
  dewPoint?: number;
  heatIndex?: number;
  wetBulb?: number;
  cloudCover?: number;
  condition?: string;
  conditionCode?: string;
  timeZoneId?: string;
  currentTime?: string;
  // Added for the Weather tab: Google returns these on currentConditions and in its
  // currentConditionsHistory block (no extra API call needed).
  icon?: string;
  isDaytime?: boolean;
  windChill?: number;
  precipitationType?: string;
  temperatureChange?: number;
  dayMin?: number;
  dayMax?: number;
  recentQpf?: number;
  recentSnowMm?: number;
}
export interface WeatherHour {
  time: number;
  isDaytime?: boolean;
  snowMm?: number;
  windGustUnit?: string;
  temp?: number;
  feelsLike?: number;
  rainProb?: number;
  rainMm?: number;
  stormProb?: number;
  uv?: number;
  windSpeed?: number;
  windUnit?: string;
  windDir?: string;
  windDeg?: number;
  condition?: string;
  icon?: string;
  // Added for the hourly detail panel: the richer dimensions Google already returns per hour.
  humidity?: number;
  dewPoint?: number;
  heatIndex?: number;
  windChill?: number;
  wetBulb?: number;
  windGust?: number;
  visibilityKm?: number;
  pressureHpa?: number;
  cloudCover?: number;
  precipitationType?: string;
  iceThicknessMm?: number;
}
export interface WeatherDay {
  time: number;
  label: string;
  dateLabel: string;
  min?: number;
  max?: number;
  rainProb?: number;
  condition?: string;
  icon?: string;
  sunrise?: string;
  sunset?: string;
  // Added for the daily detail panel.
  nightCondition?: string;
  nightIcon?: string;
  dayDetails?: WeatherPeriodDetail;
  nightDetails?: WeatherPeriodDetail;
  feelsLikeMin?: number;
  feelsLikeMax?: number;
  humidity?: number;
  uv?: number;
  rainMm?: number;
  stormProb?: number;
  windSpeed?: number;
  windUnit?: string;
  windDir?: string;
  windGust?: number;
  precipitationType?: string;
  pressureHpa?: number;
  cloudCover?: number;
  visibilityKm?: number;
  heatIndex?: number;
  windChill?: number;
  iceThicknessMm?: number;
  moonrise?: string;
  moonset?: string;
  moonPhase?: string;
}
export interface WeatherPeriodDetail {
  condition?: string;
  icon?: string;
  humidity?: number;
  uv?: number;
  rainProb?: number;
  rainMm?: number;
  stormProb?: number;
  windSpeed?: number;
  windUnit?: string;
  windDir?: string;
  windGust?: number;
  precipitationType?: string;
  pressureHpa?: number;
  cloudCover?: number;
  visibilityKm?: number;
  heatIndex?: number;
  windChill?: number;
}
export interface AirPoint {
  time: number;
  aqi: number;
  word: string;
  pm25?: number;
  dominant?: string;
  indexCode?: string;
  localAqi?: number;
  universalAqi?: number;
  healthRecommendations?: Partial<Record<HealthRecommendationKey, string>>;
  pollutants?: {
    code: string;
    label?: string;
    fullName?: string;
    value: number;
    unit: string;
    sources?: string;
    effects?: string;
  }[];
}
export interface WeatherAlertRow {
  id: string;
  title: string;
  eventType?: string;
  description?: string;
  area?: string;
  polygon?: string;
  severity?: string;
  certainty?: string;
  urgency?: string;
  instruction?: string[];
  safetyRecommendations?: { directive: string; subtext?: string }[];
  startTime?: string;
  expires?: string;
  timezoneOffset?: string;
  // Google requires the originating authority to be attributed when an alert is shown.
  source?: string;
  sourcePublisher?: string;
  sourceUrl?: string;
}

export interface WeatherMinuteSegment {
  startTime: string;
  endTime: string;
  type: string;
  probability: number;
  qpfMm: number;
  intensity: string;
}

export interface NanoClimateExternalLocation {
  name: string;
  addr?: string;
  lat: number;
  lng: number;
  regionCode?: string;
}

export interface ClimateClockSnapshot {
  regionCode?: string;
  moonPhase?: string;
  moonrise?: string;
  moonset?: string;
  nextSunrise?: string;
  placeName: string;
  now: number | null;
  timeZoneId?: string;
  zoneLabel?: string;
  sunrise?: string;
  sunset?: string;
}
export interface NanoClimateLiveProps {
  /** Optional leading hero for other callers; rendered outside the environmental grid. */
  hero?: import('react').ReactNode;
  /** Optional visual for the connected V13 hero grid. */
  heroClock?: import('react').ReactNode;
  onClimateClockChange?: ( snapshot: ClimateClockSnapshot ) => void;
  externalLocation?: NanoClimateExternalLocation | null;
  /** Opt-in location-reading reset for the development preview; never alters layout. */
  atlas?: boolean;
}

export type PollenKind = 'GRASS' | 'TREE' | 'WEED';
export interface PollenTypeReading {
  kind: PollenKind;
  label: string;
  value: number | null;
  category: string;
  inSeason: boolean;
  advice: string[];
}
export interface PollenDay {
  /** ISO calendar date (YYYY-MM-DD) in the location's own calendar. */
  date: string;
  types: PollenTypeReading[];
}
