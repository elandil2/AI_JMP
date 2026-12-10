import type { RouteAnalysis } from '../types';
import { analysisVias } from '../types';

/** Rows for the short, signable trip document (2–3 A4 pages). Pure, so it can be unit tested. */

export type DocRest = { no: number; place: string; kind: string; afterDriving: string; km: string; plannedAt?: string };
export type DocWarning = { no: number; at?: string; place: string; type: string; text: string; source: string };
export type DocWeather = { place: string; at?: string; temp: string; condition: string };

const TYPE_LABEL: Record<string, string> = {
  weather: 'Hava', roadwork: 'Yol çalışması', accident: 'Kaza', hazard: 'Tehlike', warning: 'Uyarı',
  closure: 'Kapanma', tunnel: 'Tünel', traffic: 'Trafik', info: 'Bilgi', break: 'Mola'
};

const SOURCE_LABEL: Record<string, string> = { gemini_search: 'Yapay zekâ araması', mapbox: 'Mapbox', tomtom: 'TomTom' };

/** "5 sa 9 dk" (or the older "5s 9dk") → hours. */
export const parseDurationHours = (text?: string): number | undefined => {
  const hours = (text ?? '').match(/(\d+)\s*sa?\b/)?.[1];
  const minutes = (text ?? '').match(/(\d+)\s*dk\b/)?.[1];
  if (hours === undefined && minutes === undefined) return undefined;
  return Number(hours ?? 0) + Number(minutes ?? 0) / 60;
};

export const formatClock = (iso?: string) => iso
  ? new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '—';

const addHours = (departure: string | undefined, hours: number | undefined) => {
  if (!departure || hours === undefined) return undefined;
  const ms = new Date(departure).getTime();
  return Number.isFinite(ms) ? new Date(ms + hours * 3_600_000).toISOString() : undefined;
};

export function buildTripDocument(analysis: RouteAnalysis) {
  const summary = analysis.summary;
  const departure = summary.departureTime;
  const nodes = analysis.routeSchematic?.nodes ?? [];

  const rests: DocRest[] = nodes.filter(node => node.type === 'break').map((node, index) => {
    // Engine names look like "Place, City · 45 dk Mola (4 sa 24 dk sürüşten sonra)".
    const [placePart, ...rest] = node.name.split(' · ');
    const label = rest.join(' · ');
    const kind = /11 sa/.test(label) ? '11 sa günlük dinlenme' : /45 dk/.test(label) ? '45 dk mola' : label || 'Mola';
    const afterDriving = label.match(/\(([^)]*sürüşten sonra)\)/)?.[1]?.replace(' sürüşten sonra', '') ?? '—';
    return { no: index + 1, place: placePart.trim(), kind, afterDriving, km: node.distanceFromStart ?? '—',
      plannedAt: addHours(departure, parseDurationHours(node.timeFromStart)) };
  });

  const warnings: DocWarning[] = [...(analysis.criticalPoints ?? [])]
    .sort((a, b) => (a.timeOffsetHours ?? 0) - (b.timeOffsetHours ?? 0))
    .map((point, index) => ({
      no: index + 1,
      at: addHours(departure, point.timeOffsetHours),
      place: point.weather?.location || '—',
      type: TYPE_LABEL[point.incident?.type ?? ''] ?? 'Uyarı',
      text: point.incident?.description ?? '',
      source: SOURCE_LABEL[point.provenance?.provider ?? ''] ?? '—'
    }));

  const w = analysis.weather;
  const weather: DocWeather[] = (w ? [w.origin, ...(w.waypoints ?? []), w.destination] : [])
    .filter(Boolean)
    .map(item => ({ place: item.location, at: item.passageTime, temp: item.temp || '—', condition: item.condition || '—' }));

  return {
    vias: analysisVias(analysis).map(v => v.name),
    rests, warnings, weather,
    facts: {
      distance: summary.totalDistance,
      driving: summary.drivingDuration ?? summary.mapsDuration,
      restTotal: summary.breakDuration,
      total: summary.estimatedDuration,
      departure,
      arrival: summary.arrivalTime,
      shortBreaks: summary.shortBreakCount,
      dailyRests: summary.dailyRestCount,
      extendedDays: summary.extendedDrivingDays,
      driverHasExtension: analysis.driverHasExtension !== false
    }
  };
}

/**
 * Center and zoom so every given point fits in a w×h px map with padding (Web Mercator).
 * `topCropPx` hides that many px at the top of a taller map (e.g. Google's directions card); the center is
 * shifted so the route stays centered in the visible part.
 */
export function fitMapView(points: Array<{ lat: number; lng: number }>, w: number, h: number, padding = 36, topCropPx = 0) {
  const valid = points.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!valid.length) return undefined;
  const toY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const fromY = (y: number) => (Math.atan(Math.exp(y)) - Math.PI / 4) * 360 / Math.PI;
  const lngs = valid.map(p => p.lng), ys = valid.map(p => toY(p.lat));
  const [minX, maxX] = [Math.min(...lngs), Math.max(...lngs)];
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  let zoom = 3;
  for (let z = 12; z >= 3; z--) {
    const pxPerRad = (256 * 2 ** z) / (2 * Math.PI);
    if (((maxX - minX) * Math.PI) / 180 * pxPerRad <= w - 2 * padding && (maxY - minY) * pxPerRad <= h - 2 * padding) { zoom = z; break; }
  }
  const pxPerRad = (256 * 2 ** zoom) / (2 * Math.PI);
  const centerY = (minY + maxY) / 2 + (topCropPx / 2) / pxPerRad;
  return { lat: Number(fromY(centerY).toFixed(4)), lng: Number(((minX + maxX) / 2).toFixed(4)), zoom };
}

/**
 * Browser "Save as PDF" uses the page title as the file name:
 * "Güvenli Sürüş - <varış yeri> - <yyyyAAggSSdd>" (Turkey time of `iso`).
 */
export function pdfFileTitle(destinationCity: string, destinationCounty: string | undefined, iso: string | undefined | null) {
  const cap = (text: string) => text.charAt(0).toLocaleUpperCase('tr-TR') + text.slice(1);
  const place = [cap(destinationCity.trim()), (destinationCounty ?? '').trim()].filter(Boolean).join(' ')
    .replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const date = iso ? new Date(iso) : new Date();
  const valid = Number.isFinite(date.getTime()) ? date : new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(valid).map(p => [p.type, p.value]));
  return `Güvenli Sürüş - ${place} - ${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}`;
}
