import { GeoPoint } from '../types';

const EARTH_RADIUS_M = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Haversine distance in meters between two coordinates */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistance(meters: number | null): string {
  if (meters === null) return '';
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

/**
 * Computes perpendicular distance from `point` to the straight corridor segment
 * between `origin` and `destination`, plus normalized progress (0..1) and detour estimate.
 * Uses local equirectangular projection (high accuracy within city/metro corridors).
 */
export function evaluatePointAlongCorridor(
  point: GeoPoint,
  origin: GeoPoint,
  destination: GeoPoint
): {
  distanceToRouteMeters: number;
  estimatedDetourMinutes: number;
  progressAlongRoute: number;
} {
  const midLatRad = toRad((origin.lat + destination.lat) / 2);
  const mPerDegLat = 111132;
  const mPerDegLng = 111320 * Math.cos(midLatRad);

  const ax = 0;
  const ay = 0;
  const bx = (destination.lng - origin.lng) * mPerDegLng;
  const by = (destination.lat - origin.lat) * mPerDegLat;
  const px = (point.lng - origin.lng) * mPerDegLng;
  const py = (point.lat - origin.lat) * mPerDegLat;

  const abLenSq = bx * bx + by * by;
  let t = 0;
  if (abLenSq > 0) {
    t = Math.max(0, Math.min(1, (px * bx + py * by) / abLenSq));
  }

  const projX = ax + t * bx;
  const projY = ay + t * by;
  const dx = px - projX;
  const dy = py - projY;
  const perpMeters = Math.sqrt(dx * dx + dy * dy);

  // Detour overhead: extra distance going origin -> point -> dest vs direct
  const direct = Math.sqrt(abLenSq);
  const viaPoint =
    Math.sqrt(px * px + py * py) + Math.sqrt((bx - px) * (bx - px) + (by - py) * (by - py));
  const extraMeters = Math.max(0, viaPoint - direct);
  // Assume ~24 km/h urban average (400 m/min) + 1 min minimum
  const estimatedDetourMinutes = Math.max(1, Math.round(extraMeters / 350));

  return {
    distanceToRouteMeters: Math.round(perpMeters),
    estimatedDetourMinutes,
    progressAlongRoute: t,
  };
}

/** Builds a Google Maps navigation deep link directly to a church */
export function buildGoogleMapsLink(church: GeoPoint, origin?: GeoPoint | null): string {
  const dest = `${church.lat},${church.lng}`;
  if (origin) {
    return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${dest}&travelmode=transit`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
}

/** Builds a Google Maps route deep link with the church as an intermediate stopover ("No meu caminho") */
export function buildCorridorStopoverMapsLink(
  origin: GeoPoint,
  churchStop: GeoPoint,
  destination: GeoPoint
): string {
  return (
    `https://www.google.com/maps/dir/?api=1` +
    `&origin=${origin.lat},${origin.lng}` +
    `&waypoints=${churchStop.lat},${churchStop.lng}` +
    `&destination=${destination.lat},${destination.lng}`
  );
}

/** Builds a Google Maps transit or walking link for a single leg (Google Maps transit does not support waypoints) */
export function buildTransitLegLink(
  from: GeoPoint,
  to: GeoPoint,
  mode: 'transit' | 'walking' | 'driving' = 'transit'
): string {
  return (
    `https://www.google.com/maps/dir/?api=1` +
    `&origin=${from.lat},${from.lng}` +
    `&destination=${to.lat},${to.lng}` +
    `&travelmode=${mode}`
  );
}

/** Builds an Uber deep link to return home directly from the church after culto */
export function buildUberReturnLink(
  churchPickup: GeoPoint,
  homeDropoff?: GeoPoint | null
): string {
  const base =
    `https://m.uber.com/ul/?action=setPickup` +
    `&pickup[latitude]=${churchPickup.lat}` +
    `&pickup[longitude]=${churchPickup.lng}` +
    `&pickup[nickname]=${encodeURIComponent(churchPickup.label || 'Casa de Oração CCB')}`;
  if (!homeDropoff) return base;
  return (
    base +
    `&dropoff[latitude]=${homeDropoff.lat}` +
    `&dropoff[longitude]=${homeDropoff.lng}` +
    `&dropoff[nickname]=${encodeURIComponent(homeDropoff.label || 'Casa')}`
  );
}

/** Builds a Waze navigation deep link */
export function buildWazeLink(church: GeoPoint): string {
  return `https://waze.com/ul?ll=${church.lat},${church.lng}&navigate=yes`;
}
