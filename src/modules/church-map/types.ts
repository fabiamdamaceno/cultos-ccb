export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Domingo, 6 = Sábado

export type ServiceType =
  | 'culto_oficial'
  | 'rjm'
  | 'mocidade'
  | 'ensaio_local'
  | 'ensaio_regional'
  | 'libras'
  | 'batismo';

export interface ServiceSchedule {
  id: string;
  type: ServiceType;
  /** Days of week (0=Dom..6=Sáb) */
  days: DayOfWeek[];
  /** Start time in 24h "HH:MM" format */
  startTime: string;
  /** Approximate duration in minutes (default 75 min) */
  durationMinutes?: number;
  /** Optional recurrence note, e.g. "1º Sábado", "Último Domingo" */
  recurrenceNote?: string;
}

export type DataSourceKind = 'relatorio_curado' | 'openstreetmap' | 'usuario';

export interface Church {
  id: string;
  name: string;
  neighborhood: string;
  city: string;
  state: string;
  address: string;
  lat: number;
  lng: number;
  schedules: ServiceSchedule[];
  /** Indicates whether schedules came from official/curated report, user edit, or OSM without confirmed schedule */
  source: DataSourceKind;
  schedulesConfirmed: boolean;
  notes?: string;
  /** Regional administration or common reference */
  administration?: string;
  updatedAt?: string;
}

export type UrgencyLevel = 'live' | 'soon' | 'today' | 'tomorrow' | 'later' | 'unconfirmed';

export interface NextServiceEvaluation {
  urgency: UrgencyLevel;
  schedule: ServiceSchedule | null;
  /** Minutes until start (negative if currently live) */
  minutesUntilStart: number | null;
  /** Minutes remaining if live */
  minutesRemaining: number | null;
  /** Exact Date of the next occurrence */
  nextDate: Date | null;
  /** Compact pin badge text: "AGORA", "em 45m", "19:30", "Amanhã", null */
  pinBadgeText: string | null;
  /** Human-readable status sentence */
  statusLabel: string;
  /** All services happening today */
  todayServices: ServiceSchedule[];
  /** All services happening tomorrow */
  tomorrowServices: ServiceSchedule[];
}

export interface EvaluatedChurch {
  church: Church;
  evaluation: NextServiceEvaluation;
  distanceMeters: number | null;
  /** Populated when "No meu caminho" corridor mode is active */
  corridorInfo?: {
    distanceToRouteMeters: number;
    estimatedDetourMinutes: number;
    progressAlongRoute: number; // 0..1
  };
}

export interface GeoPoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface RouteCorridor {
  origin: GeoPoint;
  destination: GeoPoint;
  maxDetourMeters: number;
}

export type MapFilterPreset = 'all' | 'now_or_soon' | 'today' | 'days' | 'tomorrow' | 'rjm' | 'ensaio';

export interface BoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface RegionalCluster {
  id: string;
  state: string;
  label?: string;
  level?: 'state' | 'city';
  lat: number;
  lng: number;
  count: number;
}

export interface ViewportFetchResult {
  churches: Church[];
  tooWide: boolean;
  fetchedNew: boolean;
}

/**
 * Pluggable Data Provider Contract — allows dropping this module into
 * an existing CCB Relatório Digital app or swapping in an official API.
 */
export interface ChurchDataProvider {
  getInitialChurches(): Promise<Church[]>;
  getInitialChurchesForLocation?(center: GeoPoint): Promise<Church[]>;
  fetchByBounds?(bounds: BoundingBox): Promise<Church[]>;
  fetchTilesForViewport?(
    bounds: BoundingBox,
    motion?: { dLat: number; dLng: number } | null,
    anchor?: GeoPoint | null
  ): Promise<ViewportFetchResult>;
  fetchRegionalClusters?(level?: 'state' | 'city'): Promise<RegionalCluster[]>;
  saveUserOverride?(church: Church): Promise<void>;
}

export interface ChurchMapModuleProps {
  /** Data provider (defaults to CompositeChurchProvider: curated + local edits + live OSM) */
  provider?: ChurchDataProvider;
  /** Pre-loaded churches when controlled by a host app */
  churches?: Church[];
  /** Optional pre-evaluated & sorted churches from host app (avoids double evaluation) */
  evaluatedChurches?: EvaluatedChurch[];
  /** Hint when module stays mounted across tab switches (calls invalidateSize when visible) */
  isVisible?: boolean;
  /** Responsive layout mode: 'mobile' shows bottom sheet + preview card; 'desktop' lets host render sidebar */
  layoutMode?: 'mobile' | 'desktop';
  /** Shows a subtle loading chip on first visit while API populates */
  isLoading?: boolean;
  /** Callback when user updates/adds a church schedule */
  onSaveChurch?: (church: Church) => void;
  /** Reference clock (defaults to live Date, overridable for preview/testing) */
  referenceNow?: Date;
  /** User current coordinates */
  userLocation?: GeoPoint | null;
  /** Request fresh GPS from host */
  onRequestLocation?: () => void;
  /** Externally selected church ID (e.g. from host list view) */
  selectedChurchId?: string | null;
  onSelectChurch?: (churchId: string | null) => void;
  /** Optional controlled map filter synchronized with host list view */
  filter?: MapFilterPreset;
  onFilterChange?: (filter: MapFilterPreset) => void;
  selectedDays?: DayOfWeek[];
  onSelectedDaysChange?: (days: DayOfWeek[]) => void;
  /** Optional favorites set */
  favoriteIds?: Set<string>;
  onToggleFavorite?: (churchId: string) => void;
  /** Optional text scale controls rendered inside mobile floating bar (Proposta 2) */
  textScale?: 'normal' | 'maior' | 'grande';
  onDecreaseText?: () => void;
  onIncreaseText?: () => void;
  /** Opens the full Today list drawer when user taps or pulls up the mobile bottom bar */
  onOpenTodayList?: () => void;
  /** Notifies host when user navigates to another city so Today list sorts near explored city */
  onFocusLocationChange?: (point: GeoPoint) => void;
  /** Optional calm feedback toast from host (e.g. GPS denied) */
  statusNotice?: string | null;
  /** Height mode when embedded in another app */
  height?: string;
}
