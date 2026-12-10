/**
 * Offline check: plan the recorded fixture routes with and without CEVA safe rest areas
 * (data/private/safe_rest_areas.json) and audit both. No API calls.
 *   npx tsx scripts/compare-rest-areas.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildMapsRoutePlan } from '../lib/mapsRoutePlan';
import { mapsTiming } from '../lib/routeTiming';
import { auditBreakPlan } from '../lib/breakPlanAudit';
import type { SafeRestArea } from '../lib/restAreaMatching';
import { restAreasAlongRoute } from '../lib/restAreaMatching';
import { FIXTURE_DIR } from './route-fixtures';

const raw = JSON.parse(readFileSync('data/private/safe_rest_areas.json', 'utf8')) as Array<{ source_row: number; name: string; lat: number; lng: number; address: string; city: string }>;
const areas: SafeRestArea[] = raw.map(r => ({ id: String(r.source_row), name: r.name, lat: r.lat, lng: r.lng, address: r.address, city: r.city }));

for (const file of readdirSync(FIXTURE_DIR).filter(f => f.endsWith('.json'))) {
  const fixture = JSON.parse(readFileSync(join(FIXTURE_DIR, file), 'utf8'));
  const maps = fixture.directions;
  const km = maps.distance.value / 1000;
  const run = (restAreas: SafeRestArea[]) => {
    const timing = mapsTiming(maps, { restAreas });
    const plan = buildMapsRoutePlan(maps, { restAreas });
    const audit = auditBreakPlan(plan.routeSchematic.nodes, { totalKm: km, drivingHours: timing.drivingHours, allowExtendedDay: timing.schedule.extendedDays > 0 });
    return { timing, plan, hard: audit.violations.filter(v => v.severity === 'hard').map(v => v.message) };
  };
  const base = run([]);
  const snap = run(areas);
  const onRoute = restAreasAlongRoute(maps, areas).length;
  const count = (t: typeof base.timing) => `${t.schedule.rests.filter(r => r.kind === 'break').length}×45dk ${t.schedule.rests.filter(r => r.kind === 'daily_rest').length}×11sa`;
  console.log(`\n${fixture.spec.label} · ${Math.round(km)} km · rotada ${onRoute} CEVA alanı`);
  console.log(`  alansız: ${count(base.timing)} · ${base.timing.summary.estimatedDuration} · sert ihlal ${base.hard.length}`);
  console.log(`  alanlı : ${count(snap.timing)} · ${snap.timing.summary.estimatedDuration} · sert ihlal ${snap.hard.length}${snap.hard.length ? ' → ' + snap.hard.join(' | ') : ''}`);
  for (const t of snap.plan.breakTargets) {
    const tag = t.kind === 'daily_rest' ? '11sa' : '45dk';
    const hrs = t.driveThresholdHours.toFixed(2);
    console.log(`    ${tag} @${Math.round(t.thresholdDistanceMeters / 1000)} km (${hrs} sa sürüş) · ${t.restArea ? `${t.restArea.name} (${t.restArea.city})` : 'hesaplanan nokta'}`);
  }
}
