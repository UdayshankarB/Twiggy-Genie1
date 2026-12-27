import { DELIVERY_SPEED_KMH } from "./constants";

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Calculates great-circle distance in kilometres between two lat/lng points
 * using the Haversine formula.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

/**
 * ETA formula (documented in README & ARCHITECTURE):
 *   travel_minutes = ceil((distance_km / 25 km/h) * 60)
 *   eta_minutes    = prep_minutes + travel_minutes
 */
export function calculateTravelMinutes(
  distanceKm: number,
  speedKmh: number = DELIVERY_SPEED_KMH
): number {
  if (distanceKm <= 0) return 0;
  return Math.ceil((distanceKm / speedKmh) * 60);
}

export function calculateEtaMinutes(
  prepMinutes: number,
  distanceKm: number,
  speedKmh: number = DELIVERY_SPEED_KMH
): number {
  return prepMinutes + calculateTravelMinutes(distanceKm, speedKmh);
}
