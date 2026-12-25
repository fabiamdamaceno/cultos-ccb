// Public drop-in API for embedding the CCB Map Module inside any React / WebView host app
export { ChurchMapModule } from './components/ChurchMapModule';
export { ChurchDetailSheet } from './components/ChurchDetailSheet';
export { UrgencyBadge } from './components/UrgencyBadge';
export { defaultChurchProvider, CompositeChurchProvider, mergeChurches } from './data/compositeProvider';
export { CURATED_CHURCHES, BRAZIL_CITY_PRESETS } from './data/curatedChurches';
export {
  loadUserOverrides,
  saveUserOverride,
  saveBulkOverrides,
  loadFavorites,
  saveFavorites,
  loadLastKnownLocation,
  saveLastKnownLocation,
  parseImportedChurches,
} from './data/localStore';
export { fetchCCBChurchesByBounds, geocodePlaceBrazil } from './data/overpassProvider';
export {
  initRustWasmEngine,
  isRustWasmReady,
  getLastRustEvalMs,
  evaluateChurchesWithRust,
  searchTodayIdsWithRust,
} from './engine/rustEngine';
export {
  createScheduleTimeContext,
  DAY_SHORT_LABELS,
  evaluateChurchSchedules,
  getScheduleForDays,
  matchesFilterPreset,
  summarizeSchedulesCompact,
  formatDaysList,
  SERVICE_TYPE_LABELS,
  SERVICE_TYPE_SHORT,
  URGENCY_PRIORITY,
} from './engine/scheduleEngine';
export {
  haversineMeters,
  formatDistance,
  evaluatePointAlongCorridor,
  buildGoogleMapsLink,
  buildCorridorStopoverMapsLink,
  buildTransitLegLink,
  buildUberReturnLink,
  buildWazeLink,
} from './engine/geoEngine';
export {
  openNativeGpsRoute,
  buildChurchShareText,
  shareChurchInfo,
} from './engine/nativeActions';
export {
  buildReturnHomeCheck,
  fetchLiveNearbyTransit,
} from './engine/transitCheck';
export type {
  NearbyTransitStop,
  ReturnFeasibility,
  ReturnHomeCheck,
} from './engine/transitCheck';
export type {
  Church,
  ChurchDataProvider,
  ChurchMapModuleProps,
  DayOfWeek,
  EvaluatedChurch,
  GeoPoint,
  MapFilterPreset,
  NextServiceEvaluation,
  RegionalCluster,
  RouteCorridor,
  ServiceSchedule,
  ServiceType,
  UrgencyLevel,
  ViewportFetchResult,
} from './types';
