import assert from 'node:assert/strict';
import test from 'node:test';
import { planDrivingSchedule } from './drivingSchedule';
import { restAreasAlongRoute, type SafeRestArea } from './restAreaMatching';
import type { DirectionsResult } from './googleMaps';

// Encodes a polyline (Google algorithm) so tests can build a real straight road.
const encode = (points: Array<[number, number]>) => {
  let out = '';
  let prevLat = 0, prevLng = 0;
  const enc = (v: number) => { let x = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (x >= 0x20) { s += String.fromCharCode((0x20 | (x & 0x1f)) + 63); x >>= 5; } return s + String.fromCharCode(x + 63); };
  for (const [lat, lng] of points) {
    const a = Math.round(lat * 1e5), b = Math.round(lng * 1e5);
    out += enc(a - prevLat) + enc(b - prevLng);
    prevLat = a; prevLng = b;
  }
  return out;
};

test('without stop candidates the schedule is the plain time-based one', () => {
  const plain = planDrivingSchedule(20);
  const empty = planDrivingSchedule(20, { stops: [] });
  assert.deepEqual(empty.rests, plain.rests);
  assert.deepEqual(plain.rests.map(r => [r.kind, r.driveThresholdHours]), [['break', 4.5], ['daily_rest', 9], ['break', 13.5], ['daily_rest', 18]]);
});

test('a rest moves back to a stop just before the limit, never after it, and not right after the last stop', () => {
  const schedule = planDrivingSchedule(8, { stops: [
    { id: 'too-early', atHours: 0.5 },   // under the 1 h minimum stint
    { id: 'before', atHours: 4.1 },      // within 1 h before the 4.5 h limit
    { id: 'after', atHours: 4.8 }        // past the limit: never used
  ] });
  assert.equal(schedule.rests.length, 1);
  assert.equal(schedule.rests[0].stopId, 'before');
  assert.equal(schedule.rests[0].driveThresholdHours, 4.1);
  assert.equal(schedule.rests[0].kind, 'break');
});

test('a stop too far before the limit is ignored and the computed point stays', () => {
  const schedule = planDrivingSchedule(8, { stops: [{ id: 'far', atHours: 3.2 }] });
  assert.equal(schedule.rests[0].stopId, undefined);
  assert.equal(schedule.rests[0].driveThresholdHours, 4.5);
});

test('a snap that would add an 11 h rest is refused', () => {
  // 10 h trip fits one extended day (breaks at 4.5 and 9). Stopping the first break at 3.6 h
  // would leave 6.4 h, forcing two more stints and pushing past the 10 h day.
  const plain = planDrivingSchedule(10);
  assert.equal(plain.rests.filter(r => r.kind === 'daily_rest').length, 0);
  const snapped = planDrivingSchedule(10, { stops: [{ id: 'early', atHours: 3.6 }, { id: 'early2', atHours: 7.2 }] });
  assert.equal(snapped.rests.filter(r => r.kind === 'daily_rest').length, 0);
  assert.ok(snapped.totalElapsedHours <= plain.totalElapsedHours + 0.75 + 1e-9);
});

test('daily rest moves to an area within 1.5 h before the 9 h limit and the next day restarts there', () => {
  const schedule = planDrivingSchedule(14, { stops: [{ id: 'b', atHours: 4.4 }, { id: 'night', atHours: 8.0 }] });
  const night = schedule.rests.find(r => r.kind === 'daily_rest');
  assert.equal(night?.stopId, 'night');
  assert.equal(night?.driveThresholdHours, 8.0);
  // Day 2 starts at 8.0 h: next break no later than 8.0 + 4.5.
  const next = schedule.rests.find(r => r.driveThresholdHours > 8.0);
  assert.ok(!next || next.driveThresholdHours <= 12.5 + 1e-9);
});

test('rest areas on the route line are found and ordered; off-route ones are not', () => {
  // A straight 1-degree east-west road (~87 km at 38.6°N).
  const maps = { distance: { value: 87_000, text: '87 km' }, duration: { value: 3600, text: '1 h' }, polyline: encode([[38.6, 27.0], [38.6, 28.0]]), steps: [] } as unknown as DirectionsResult;
  const areas: SafeRestArea[] = [
    { id: 'east', name: 'East', lat: 38.605, lng: 27.8 },
    { id: 'west', name: 'West', lat: 38.595, lng: 27.2 },
    { id: 'off', name: 'Off', lat: 38.7, lng: 27.5 } // ~11 km off the road
  ];
  const found = restAreasAlongRoute(maps, areas);
  assert.deepEqual(found.map(f => f.area.id), ['west', 'east']);
  assert.ok(found[0].offRouteKm < 1);
  assert.ok(Math.abs(found[0].alongMeters - 17_400) < 1_500);
});

test('on any trip, stops never add an 11 h rest or more than one extra break', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let trial = 0; trial < 300; trial++) {
    const total = 3 + rand() * 40;
    const stops = Array.from({ length: Math.floor(rand() * 30) }, (_, i) => ({ id: `s${i}`, atHours: rand() * total }));
    for (const maxExtendedDays of [0, 2]) {
      const plain = planDrivingSchedule(total, { maxExtendedDays });
      const snapped = planDrivingSchedule(total, { maxExtendedDays, stops });
      const n = (s: typeof plain, k: string) => s.rests.filter(r => r.kind === k).length;
      assert.ok(n(snapped, 'daily_rest') <= n(plain, 'daily_rest'), `trial ${trial}: extra 11 h rest`);
      assert.ok(n(snapped, 'break') <= n(plain, 'break') + 1, `trial ${trial}: more than one extra break`);
      // Legality: no stint over 4.5 h and every rest at or before its legal point.
      let last = 0;
      for (const rest of snapped.rests) { assert.ok(rest.driveThresholdHours - last <= 4.5 + 1e-6, `trial ${trial}: stint over 4.5 h`); last = rest.driveThresholdHours; }
      assert.ok(total - last <= 4.5 + 1e-6, `trial ${trial}: last stint over 4.5 h`);
    }
  }
});

test('the 10 h extension is never kept when it does not shorten the trip (no negative "delay" note)', () => {
  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let trial = 0; trial < 300; trial++) {
    const total = 9 + rand() * 25;
    const stops = Array.from({ length: Math.floor(rand() * 25) }, (_, i) => ({ id: `s${i}`, atHours: rand() * total }));
    const schedule = planDrivingSchedule(total, { stops });
    if (schedule.withoutExtension) assert.ok(schedule.withoutExtension.totalElapsedHours > schedule.totalElapsedHours, `trial ${trial}: extension kept without benefit`);
  }
});
