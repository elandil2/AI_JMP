import type { DirectionsResult } from './googleMaps';
import { decodeEncodedPolyline, haversineKm, type RouteCoordinate } from './routeGeometry';

/** A truck rest area from CEVA's safe rest area list (GV F 34). */
export interface SafeRestArea {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
}

export interface RestAreaOnRoute {
  area: SafeRestArea;
  /** Position along the Maps route, on the same scaled axis as routeAxis (metres from the start). */
  alongMeters: number;
  /** Distance from the route line. */
  offRouteKm: number;
}

/** Rest areas this close to the route line count as on the route (truck parks sit beside the road). */
export const REST_AREA_CORRIDOR_KM = 1.5;

/**
 * Rest areas lying along the Google route, ordered by route position.
 * Direction of travel cannot be told from a point, so areas on either side of a divided
 * road both match; the report asks the driver to confirm the side and entrance.
 */
export function restAreasAlongRoute(maps: DirectionsResult, areas: SafeRestArea[], corridorKm = REST_AREA_CORRIDOR_KM): RestAreaOnRoute[] {
  const path = decodeEncodedPolyline(maps.polyline);
  if (path.length < 2 || !areas.length || !(maps.distance?.value > 0)) return [];

  const cumulativeKm = [0];
  for (let i = 1; i < path.length; i++) cumulativeKm.push(cumulativeKm[i - 1] + haversineKm(path[i - 1], path[i]));
  const geometricKm = cumulativeKm[cumulativeKm.length - 1];
  if (!(geometricKm > 0)) return [];
  const scale = maps.distance.value / (geometricKm * 1000); // same scaling as routeAxis

  const pad = corridorKm / 111 + 0.01;
  const lats = path.map(p => p.lat);
  const lngs = path.map(p => p.lng);
  const box = { minLat: Math.min(...lats) - pad, maxLat: Math.max(...lats) + pad, minLng: Math.min(...lngs) - pad * 1.4, maxLng: Math.max(...lngs) + pad * 1.4 };

  const matches: RestAreaOnRoute[] = [];
  for (const area of areas) {
    if (!Number.isFinite(area.lat) || !Number.isFinite(area.lng)) continue;
    if (area.lat < box.minLat || area.lat > box.maxLat || area.lng < box.minLng || area.lng > box.maxLng) continue;
    const projection = projectOntoPath(path, cumulativeKm, { lat: area.lat, lng: area.lng });
    if (projection.offRouteKm <= corridorKm) {
      matches.push({ area, alongMeters: projection.alongKm * 1000 * scale, offRouteKm: projection.offRouteKm });
    }
  }
  return matches.sort((a, b) => a.alongMeters - b.alongMeters);
}

function projectOntoPath(path: RouteCoordinate[], cumulativeKm: number[], point: RouteCoordinate): { offRouteKm: number; alongKm: number } {
  let best = { offRouteKm: Number.POSITIVE_INFINITY, alongKm: 0 };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const meanLat = (a.lat + b.lat + point.lat) / 3 * Math.PI / 180;
    const xScale = 111.32 * Math.cos(meanLat);
    const ax = a.lng * xScale, ay = a.lat * 110.57;
    const bx = b.lng * xScale, by = b.lat * 110.57;
    const px = point.lng * xScale, py = point.lat * 110.57;
    const dx = bx - ax, dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0;
    const cx = ax + t * dx, cy = ay + t * dy;
    const distance = Math.hypot(px - cx, py - cy);
    if (distance < best.offRouteKm) {
      best = { offRouteKm: distance, alongKm: cumulativeKm[i] + (cumulativeKm[i + 1] - cumulativeKm[i]) * t };
    }
  }
  return best;
}
