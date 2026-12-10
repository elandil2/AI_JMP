/**
 * Loads customer delivery points into Supabase `delivery_points`.
 * Input: data/private/delivery_points.json (gitignored; exported from the customer list).
 * Upserts on source_key, so running it again refreshes rows instead of duplicating them.
 *
 *   npx tsx --env-file=.env.local scripts/load-delivery-points.ts
 */
import { readFileSync } from 'node:fs';

type Row = { id: string; name: string; city: string; county?: string; lat: number; lng: number; address?: string };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
console.log('target project:', new URL(url).host.split('.')[0]);

const rows = JSON.parse(readFileSync('data/private/delivery_points.json', 'utf8')) as Row[];
const invalid = rows.filter(r => !r.id || !r.name || !r.city || !Number.isFinite(r.lat) || !Number.isFinite(r.lng));
if (invalid.length) throw new Error(`${invalid.length} rows have no id, name, city or coordinate.`);

const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' };
const body = rows.map(r => ({ source_key: r.id, name: r.name, city: r.city, county: r.county ?? '', lat: r.lat, lng: r.lng, address: r.address || null, active: true, updated_at: new Date().toISOString() }));
const response = await fetch(`${url}/rest/v1/delivery_points?on_conflict=source_key`, { method: 'POST', headers, body: JSON.stringify(body) });
if (!response.ok) throw new Error(`Insert failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
const count = await fetch(`${url}/rest/v1/delivery_points?select=id&active=eq.true`, { headers: { ...headers, Prefer: 'count=exact', Range: '0-0' } });
console.log(`upserted ${rows.length}; active rows in table:`, count.headers.get('content-range'));
