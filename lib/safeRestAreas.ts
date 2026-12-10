import { getSupabaseAdmin } from './supabaseAdmin';
import type { SafeRestArea } from './restAreaMatching';

/**
 * Server-only loader for CEVA's safe rest areas (Supabase `safe_rest_areas`, RLS on, read with
 * the service role). Cached in memory; any failure returns an empty list so reports fall back
 * to computed rest points instead of failing.
 */
const TTL_MS = 60 * 60 * 1000;
const PAGE = 1000;
let cache: { at: number; areas: SafeRestArea[] } | null = null;
let warned = false;

export async function loadSafeRestAreas(): Promise<SafeRestArea[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.areas;
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
    // The API caps each response (1000 rows by default), so read in pages until a short page.
    const rows: Array<{ id: number; name: string; lat: number; lng: number; address: string | null; city: string | null; phone: string | null }> = [];
    for (let from = 0; from < 20_000; from += PAGE) {
      const { data, error } = await getSupabaseAdmin()
        .from('safe_rest_areas')
        .select('id, name, lat, lng, address, city, phone')
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    const areas: SafeRestArea[] = rows.flatMap(row => Number.isFinite(row.lat) && Number.isFinite(row.lng)
      ? [{ id: String(row.id), name: String(row.name), lat: Number(row.lat), lng: Number(row.lng), address: row.address, city: row.city, phone: row.phone }]
      : []);
    cache = { at: Date.now(), areas };
    return areas;
  } catch (error) {
    if (!warned) {
      warned = true;
      console.warn('[safe-rest-areas] list unavailable; rests use computed points.', error instanceof Error ? error.message : error);
    }
    return [];
  }
}

/** Tests only. */
export function resetSafeRestAreaCacheForTests() {
  cache = null;
  warned = false;
}
