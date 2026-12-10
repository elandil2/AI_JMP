/**
 * Loads CEVA safe rest areas (GV F 34) into Supabase `safe_rest_areas`.
 * Input: data/private/safe_rest_areas.json (gitignored; exported from the Excel list).
 * Upserts on source_row, so running it again refreshes rows instead of duplicating them.
 *
 *   npx tsx --env-file=.env.local scripts/load-safe-rest-areas.ts
 */
import { readFileSync } from 'node:fs';

type Row = { source_row: number; name: string; lat: number; lng: number; address?: string; city?: string; phone?: string | null; note?: string | null };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');

const rows = JSON.parse(readFileSync('data/private/safe_rest_areas.json', 'utf8')) as Row[];
const invalid = rows.filter(r => !r.name || !Number.isFinite(r.lat) || !Number.isFinite(r.lng));
if (invalid.length) throw new Error(`${invalid.length} rows have no name or coordinate.`);

const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' };
for (let i = 0; i < rows.length; i += 500) {
  const chunk = rows.slice(i, i + 500).map(({ source_row, name, lat, lng, address, city, phone, note }) => ({ source_row, name, lat, lng, address: address || null, city: city || null, phone: phone || null, note: note || null }));
  const response = await fetch(`${url}/rest/v1/safe_rest_areas?on_conflict=source_row`, { method: 'POST', headers, body: JSON.stringify(chunk) });
  if (!response.ok) throw new Error(`Insert failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  console.log(`upserted ${Math.min(i + 500, rows.length)}/${rows.length}`);
}
const count = await fetch(`${url}/rest/v1/safe_rest_areas?select=id`, { headers: { ...headers, Prefer: 'count=exact', Range: '0-0' } });
console.log('rows in table:', count.headers.get('content-range'));
