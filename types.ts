
export interface SummaryStats {
  totalDistance: string;
  estimatedDuration: string;
  mandatoryBreak: string;
  breakNote: string;
  mapsDuration?: string;
  drivingDuration?: string;
  breakDuration?: string;
  /** Number of 10 h driving days the plan relies on (EU 561/2006 allows two a week). */
  extendedDrivingDays?: number;
  /** Rests placed at CEVA safe rest areas (GV F 34). */
  cevaRestAreaCount?: number;
  /** Planned 45 min breaks. */
  shortBreakCount?: number;
  /** Planned 11 h daily rests (overnight). */
  dailyRestCount?: number;
  /** ISO times; set when the departure time is known. */
  departureTime?: string;
  arrivalTime?: string;
  durationLabel?: string;
  routeNotice?: string;
  sourceCoverage?: 'unverified' | 'verified';
  incidentProviderCoverage?: 'available' | 'partial' | 'unknown' | 'unavailable';
  mapboxTrafficCoverage?: {
    routeDistanceKm: number;
    knownDistanceKm: number;
    knownPercent: number;
    moderateDistanceKm: number;
    heavyDistanceKm: number;
  };
  omittedUnsourcedPoints?: number;
  omittedUngroundedPoints?: number;
  omittedMalformedPoints?: number;
  generatedAt?: string;
}

export interface RiskSegment {
  name: string;
  value: number;
  color: string;
  eventCount?: number;
  distanceKm?: number;
}

export interface RiskType {
  category: string;
  value: number;
  description: string;
}

export interface TimelineEvent {
  id: string;
  title: string;
  description: string;
  type: 'start' | 'info' | 'warning' | 'danger' | 'break' | 'end' | 'stop';
  icon?: string; // e.g., 'wind', 'traffic', 'descent'
}

export interface GroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
  maps?: {
    uri?: string;
    title?: string;
    placeId?: string;
  };
}

export interface WeatherInfo {
  location: string;
  temp: string;
  condition: string;
  icon: 'sunny' | 'cloudy' | 'rainy' | 'storm' | 'snow' | 'fog' | 'unknown';
  source?: 'google_weather' | 'gemini_search' | 'ai_unverified' | 'unavailable';
  forecastTime?: string;
  passageTime?: string;
  sourceUrl?: string;
}

export interface RouteAnalysis {
  summary: SummaryStats;
  weather: {
    origin: WeatherInfo;
    destination: WeatherInfo;
    waypoints?: WeatherInfo[];
  };
  riskIntensity: RiskSegment[];
  riskTypes: RiskType[];
  timeline: TimelineEvent[];
  criticalPoints?: CriticalPoint[];
  routeSchematic?: RouteSchematic;
  groundingMetadata?: GroundingChunk[];
  /** First route-shaping waypoint ("X üzerinden"). Kept for older readers; see `vias`. Not a delivery stop. */
  via?: ViaPoint;
  /** All route-shaping waypoints in driving order (max 2). Older reports only have `via`. */
  vias?: ViaPoint[];
  /** Gemini model that wrote the AI sections (missing on older reports). */
  model?: string;
  /** Set when the weather step used a different model than `model`. */
  weatherModel?: string;
  /** False when the operator said the driver has no 10 h extension left this week. */
  driverHasExtension?: boolean;
}

export interface CriticalPoint {
  id: string;
  coordinate: string; // lat,lng
  provenance?: {
    provider: 'mapbox' | 'tomtom' | 'gemini_search';
    fetchedAt?: string;
    recordId?: string;
    status: 'provider_event' | 'source_candidate';
  };
  /** Proximity to the in-memory Maps line is not proof of the place name or an incident. */
  routeVerification?: {
    status: 'corridor_candidate' | 'off_corridor' | 'unverified';
    distanceKm?: number;
    progress?: number;
  };
  timeOffsetHours?: number; // Estimated hours from start to reach this point
  weather: WeatherInfo;
  traffic: {
    status: 'fluid' | 'moderate' | 'heavy' | 'stopped' | 'unknown';
    description: string;
    tollInfo?: string;
  };
  incident: {
    type: 'accident' | 'roadwork' | 'none' | 'weather' | 'break' | 'traffic' | 'hazard' | 'closure' | 'speed' | 'tunnel' | 'info' | 'warning';
    rawType?: string;
    description: string;
    source?: string;
  };
}

export interface RouteSegmentNode {
  name: string;
  type: 'origin' | 'destination' | 'stop' | 'break' | 'critical';
  rawType?: string;
  /** Extra line for the timeline, e.g. a rest area's address. */
  detail?: string;
  distanceFromStart: string; // e.g. "270 km"
  timeFromStart: string; // e.g. "3s 15dk"
}

export interface RouteSchematic {
  nodes: RouteSegmentNode[];
  totalDistance: string;
  totalDuration: string;
}

export interface Warehouse {
  id: string;
  name: string;
  city: string;
  coordinates: string; // "lat,lng"
}

/** Route-shaping waypoint ("X üzerinden"). Not a delivery stop. */
export interface ViaPoint { name: string; lat: number; lng: number }

/** Max route-shaping waypoints per report. */
export const MAX_VIA_POINTS = 2;

/** All via points of a saved analysis, in order; handles reports saved before `vias` existed. */
export const analysisVias = (analysis?: { via?: ViaPoint; vias?: ViaPoint[] } | null): ViaPoint[] =>
  analysis?.vias?.length ? analysis.vias : analysis?.via ? [analysis.via] : [];

export interface RouteOptions {
  useTolls: boolean;
  /** Legacy single via stop. Prefer `vias`. */
  stopName?: string;
  stopCoords?: string;
  /** Route-shaping waypoints in driving order (max 2). Wins over stopName/stopCoords. */
  vias?: ViaPoint[];
  departureTime?: string; // ISO string
  /** 10 h driving days the plan may use (0–2). Omit for the weekly maximum (2). */
  maxExtendedDays?: number;
  /** CEVA safe rest areas; omit to load them from Supabase. Pass [] to plan without them. */
  restAreas?: Array<{ id: string; name: string; lat: number; lng: number; address?: string | null; city?: string | null; phone?: string | null }>;
  /** Approved Gemini model identifier. Omit to use the default model. */
  model?: string;
  /** Optional separate model for the weather step ("karma": e.g. Hydrogen for road warnings, Flash for weather). */
  weatherModel?: string;
  /** Receives one sanitized metering event for each provider attempt. */
  onUsage?: (event: GenerationEvent) => Promise<void> | void;
}

export type GenerationProvider = 'gemini' | 'maps';
export type GenerationStage = 'route' | 'critical' | 'weather' | 'directions';
export type GenerationOutcome = 'success' | 'error';
export type RouteSource = 'maps' | 'gemini_fallback' | 'unavailable';

export interface GenerationTokens {
  prompt?: number;
  candidate?: number;
  thoughts?: number;
  cached?: number;
  toolUse?: number;
  total?: number;
}

export interface EstimatedUsageCost {
  currency: 'USD';
  pricingVersion: string;
  tokenUsd?: number | null;
  searchUsd?: number | null;
  directionsUsd?: number | null;
  totalUsd?: number | null;
  assumption?: string;
}

/** Sanitized provider metering. It intentionally never contains credentials or request bodies. */
export interface GenerationEvent {
  [key: string]: unknown;
  provider: GenerationProvider;
  stage: GenerationStage;
  model?: string;
  outcome: GenerationOutcome;
  durationMs: number;
  tokens?: GenerationTokens;
  searchQueryCount?: number;
  sourceCount?: number;
  estimatedCost: EstimatedUsageCost;
  routeSource?: RouteSource;
  error?: string;
  errorCode?: string;
  /** Flat compatibility projection for persistence consumers. */
  promptTokens?: number;
  candidateTokens?: number;
  thoughtsTokens?: number;
  cachedTokens?: number;
  toolPromptTokens?: number;
  tokenCostUsd?: number | null;
  searchCostUsd?: number | null;
  mapsCostUsd?: number | null;
}

export interface BatchItem {
  id: string;
  origin: string;
  destination: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
  result?: RouteAnalysis;
  errorMsg?: string;
}

// Saved report that can be shared as a read-only link
export interface SavedReport {
  id: string;
  createdAt: string;
  origin: string;
  originCoords?: string; // "lat,lng"
  destination: string;
  destinationCoords?: string; // "lat,lng"
  stop?: string;
  stopCoords?: string; // "lat,lng"
  useTolls: boolean;
  analysis: RouteAnalysis;
}

export const INITIAL_ANALYSIS: RouteAnalysis = {
  summary: {
    totalDistance: "0 km",
    estimatedDuration: "0 Saat",
    mandatoryBreak: "-",
    breakNote: "-"
  },
  weather: {
    origin: { location: "-", temp: "-", condition: "-", icon: "cloudy" },
    destination: { location: "-", temp: "-", condition: "-", icon: "cloudy" },
    waypoints: []
  },
  riskIntensity: [],
  riskTypes: [],
  timeline: [],
  criticalPoints: [],
  routeSchematic: { nodes: [], totalDistance: "-", totalDuration: "-" }
};
