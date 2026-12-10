/**
 * Driving-time schedule for a single FTL trip (EU 561/2006 / AETR planning view).
 *
 * Rules applied:
 *  - a 45 min break after at most 4.5 h of continuous driving;
 *  - at most 9 h driving per working day, followed by an 11 h daily rest;
 *  - the daily limit may be extended to 10 h (at most twice a week) when that lets the
 *    trip arrive the same day instead of stopping for 11 h just before the destination.
 *
 * Assumptions, stated in the report: the driver starts fully rested, does no other work
 * on the way (FTL, no loading/unloading), and weekly/fortnightly totals are unknown.
 * The 13 h duty window cannot bind here: a 10 h day with two breaks spans 11.5 h.
 */

export const MAX_CONTINUOUS_DRIVING_HOURS = 4.5;
export const MAX_DAILY_DRIVING_HOURS = 9;
export const EXTENDED_DAILY_DRIVING_HOURS = 10;
export const BREAK_MINUTES = 45;
export const DAILY_REST_MINUTES = 11 * 60;
/** EU 561/2006 Art. 6(1): the 10 h day may be used at most twice in a week. */
export const MAX_EXTENDED_DAYS_PER_WEEK = 2;

const EPSILON_HOURS = 1e-6;

export interface ScheduleRest {
  kind: 'break' | 'daily_rest';
  /** Cumulative driving hours when the rest starts. */
  driveThresholdHours: number;
  breakMinutes: number;
  /** Elapsed planning hours (driving + all rests so far) when the rest ends. */
  elapsedAtEndHours: number;
  /** Id of the stop candidate (e.g. a CEVA safe rest area) the rest was moved to, if any. */
  stopId?: string;
}

/** A place on the route where a rest may be taken, expressed as cumulative driving hours from the start. */
export interface StopCandidate { atHours: number; id: string }

/** How much earlier than the legal limit a rest may be moved to reach a stop candidate. */
export const MAX_EARLY_BREAK_HOURS = 1;
export const MAX_EARLY_DAILY_REST_HOURS = 1.5;
/** Never stop again less than this long after the previous stop. */
export const MIN_STINT_HOURS = 1;

export interface DrivingDay {
  startDrivingHours: number;
  drivingHours: number;
  limitHours: number;
  extended: boolean;
}

export interface DrivingSchedule {
  totalDrivingHours: number;
  rests: ScheduleRest[];
  days: DrivingDay[];
  totalRestMinutes: number;
  totalElapsedHours: number;
  extendedDays: number;
  /** Same trip without any 10 h day: how much later it would arrive. Undefined when no day was extended. */
  withoutExtension?: { totalElapsedHours: number; extraRestMinutes: number };
}

export interface DrivingScheduleOptions {
  /** How many 10 h days the plan may use. Default 2 (the weekly maximum); 0 disables. */
  maxExtendedDays?: number;
  /**
   * Preferred places to rest (sorted or not). A rest moves back to the latest candidate within
   * MAX_EARLY_*_HOURS before its legal limit, never later, and only when that does not add an
   * 11 h rest or more than one extra 45 min break to the trip. Without candidates the schedule
   * is exactly the time-based one.
   */
  stops?: StopCandidate[];
}

type DayState = { driven: number; dayDriven: number; limit: number; extendedDays: number };

const chooseDayLimit = (total: number, driven: number, extendedDays: number, maxExtendedDays: number) => {
  const remaining = total - driven;
  // Extend only when the whole remainder fits in a 10 h day; otherwise the 11 h rest is needed anyway.
  const extend = remaining > MAX_DAILY_DRIVING_HOURS + EPSILON_HOURS
    && remaining <= EXTENDED_DAILY_DRIVING_HOURS + EPSILON_HOURS
    && extendedDays < maxExtendedDays;
  return { extend, limit: extend ? EXTENDED_DAILY_DRIVING_HOURS : MAX_DAILY_DRIVING_HOURS };
};

/** Rests still needed from `state` (just after a stop) with the plain time-based rules. */
function remainingRestCounts(total: number, state: DayState, maxExtendedDays: number): { daily: number; breaks: number } {
  let { driven, dayDriven, limit, extendedDays } = state;
  let daily = 0;
  let breaks = 0;
  while (total - driven > EPSILON_HOURS) {
    const stint = Math.min(MAX_CONTINUOUS_DRIVING_HOURS, limit - dayDriven, total - driven);
    driven += stint;
    dayDriven += stint;
    if (total - driven <= EPSILON_HOURS) break;
    if (dayDriven >= limit - EPSILON_HOURS || limit - dayDriven < MIN_STINT_HOURS - EPSILON_HOURS) {
      daily++;
      const next = chooseDayLimit(total, driven, extendedDays, maxExtendedDays);
      if (next.extend) extendedDays++;
      limit = next.limit;
      dayDriven = 0;
    } else {
      breaks++;
    }
  }
  return { daily, breaks };
}

export function planDrivingSchedule(totalDrivingHours: number, options: DrivingScheduleOptions = {}): DrivingSchedule {
  const schedule = planSchedule(totalDrivingHours, options);
  if (!options.stops?.length) return schedule;
  // Trip-level guard: each snap is checked on its own, so several could each add a break.
  // Never return a plan with more 11 h rests, or more than one extra 45 min break, than the plain one.
  const plain = planSchedule(totalDrivingHours, { maxExtendedDays: options.maxExtendedDays });
  const count = (s: DrivingSchedule, kind: ScheduleRest['kind']) => s.rests.filter(rest => rest.kind === kind).length;
  return count(schedule, 'daily_rest') > count(plain, 'daily_rest') || count(schedule, 'break') > count(plain, 'break') + 1 ? plain : schedule;
}

function planSchedule(totalDrivingHours: number, options: DrivingScheduleOptions): DrivingSchedule {
  if (!Number.isFinite(totalDrivingHours) || totalDrivingHours < 0) throw new Error('Driving duration must be a non-negative number.');
  const maxExtendedDays = Math.max(0, Math.min(MAX_EXTENDED_DAYS_PER_WEEK, Math.floor(options.maxExtendedDays ?? MAX_EXTENDED_DAYS_PER_WEEK)));

  const rests: ScheduleRest[] = [];
  const days: DrivingDay[] = [];
  let driven = 0;
  let restHours = 0;
  let extendedDays = 0;

  const stops = [...(options.stops ?? [])]
    .filter(stop => Number.isFinite(stop.atHours) && stop.atHours > EPSILON_HOURS && stop.atHours < totalDrivingHours - EPSILON_HOURS)
    .sort((a, b) => a.atHours - b.atHours);

  while (totalDrivingHours - driven > EPSILON_HOURS) {
    const { extend, limit } = chooseDayLimit(totalDrivingHours, driven, extendedDays, maxExtendedDays);
    if (extend) extendedDays++;

    const dayStart = driven;
    let dayDriven = 0;
    while (true) {
      const toDayLimit = limit - dayDriven;
      let stint = Math.min(MAX_CONTINUOUS_DRIVING_HOURS, toDayLimit, totalDrivingHours - driven);
      if (totalDrivingHours - driven - stint <= EPSILON_HOURS) { // arrival ends the plan
        driven += stint;
        dayDriven += stint;
        break;
      }
      let kind: ScheduleRest['kind'] = stint >= toDayLimit - EPSILON_HOURS ? 'daily_rest' : 'break';
      // Less than MIN_STINT left in the day after this break: end the day here instead of a tiny extra stint.
      // (Never true on the plain time-based plan, where days split into 4.5 h stints.)
      if (kind === 'break' && toDayLimit - stint < MIN_STINT_HOURS - EPSILON_HOURS) kind = 'daily_rest';
      // With stop candidates, avoid a break minutes before arrival: leave at least MIN_STINT for the last leg.
      const afterStint = totalDrivingHours - driven - stint;
      if (stops.length && kind === 'break' && afterStint < MIN_STINT_HOURS && stint - (MIN_STINT_HOURS - afterStint) >= MIN_STINT_HOURS) {
        stint -= MIN_STINT_HOURS - afterStint;
      }
      let stopId: string | undefined;

      if (stops.length) {
        const target = driven + stint;
        const earliest = target - (kind === 'daily_rest' ? MAX_EARLY_DAILY_REST_HOURS : MAX_EARLY_BREAK_HOURS);
        const candidate = [...stops].reverse().find(stop =>
          stop.atHours <= target + EPSILON_HOURS && stop.atHours >= earliest - EPSILON_HOURS && stop.atHours - driven >= MIN_STINT_HOURS - EPSILON_HOURS);
        if (candidate) {
          const snappedStint = candidate.atHours - driven;
          // Ending the day at the area beats a short extra stint just before the daily limit.
          const snappedKind: ScheduleRest['kind'] = kind === 'break' && toDayLimit - snappedStint < MIN_STINT_HOURS ? 'daily_rest' : kind;
          const after = (k: ScheduleRest['kind'], at: number, dd: number): { daily: number; breaks: number } => {
            const state: DayState = k === 'daily_rest'
              ? (() => { const next = chooseDayLimit(totalDrivingHours, at, extendedDays, maxExtendedDays); return { driven: at, dayDriven: 0, limit: next.limit, extendedDays: extendedDays + (next.extend ? 1 : 0) }; })()
              : { driven: at, dayDriven: dd, limit, extendedDays };
            const rest = remainingRestCounts(totalDrivingHours, state, maxExtendedDays);
            return { daily: rest.daily + (k === 'daily_rest' ? 1 : 0), breaks: rest.breaks + (k === 'break' ? 1 : 0) };
          };
          const nominal = after(kind, target, dayDriven + stint);
          const snapped = after(snappedKind, candidate.atHours, dayDriven + snappedStint);
          if (snapped.daily <= nominal.daily && snapped.breaks <= nominal.breaks + 1) {
            stint = snappedStint;
            kind = snappedKind;
            stopId = candidate.id;
          }
        }
      }

      driven += stint;
      dayDriven += stint;
      if (kind === 'daily_rest') {
        restHours += DAILY_REST_MINUTES / 60;
        rests.push({ kind, driveThresholdHours: driven, breakMinutes: DAILY_REST_MINUTES, elapsedAtEndHours: driven + restHours, ...(stopId ? { stopId } : {}) });
        break;
      }
      restHours += BREAK_MINUTES / 60;
      rests.push({ kind, driveThresholdHours: driven, breakMinutes: BREAK_MINUTES, elapsedAtEndHours: driven + restHours, ...(stopId ? { stopId } : {}) });
    }
    days.push({ startDrivingHours: dayStart, drivingHours: dayDriven, limitHours: limit, extended: extend });
  }

  const totalRestMinutes = rests.reduce((sum, rest) => sum + rest.breakMinutes, 0);
  const schedule: DrivingSchedule = {
    totalDrivingHours, rests, days, totalRestMinutes,
    totalElapsedHours: totalDrivingHours + totalRestMinutes / 60,
    extendedDays
  };
  if (extendedDays > 0) {
    const plain = planDrivingSchedule(totalDrivingHours, { maxExtendedDays: 0, stops: options.stops });
    // A 10 h day is only worth using when it shortens the trip; with rest-area snapping it sometimes does not.
    if (plain.totalElapsedHours <= schedule.totalElapsedHours + 1e-9) return plain;
    schedule.withoutExtension = { totalElapsedHours: plain.totalElapsedHours, extraRestMinutes: plain.totalRestMinutes - totalRestMinutes };
  }
  return schedule;
}

/** Elapsed planning hours at a point reached after `drivingHours` of driving (rests started before it are complete). */
export function elapsedAtDrivingHours(schedule: Pick<DrivingSchedule, 'rests'>, drivingHours: number): number {
  return drivingHours + schedule.rests
    .filter(rest => rest.driveThresholdHours < drivingHours - EPSILON_HOURS)
    .reduce((sum, rest) => sum + rest.breakMinutes / 60, 0);
}
