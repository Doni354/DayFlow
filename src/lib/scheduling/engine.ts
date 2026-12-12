import type { CalendarEvent, Task, WorkingHours } from "@/lib/schemas";

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  dateString: string; // YYYY-MM-DD
}

export interface TimedConflict {
  eventId: string;
  summary: string;
  start: string;
  end: string;
  overlapMinutes: number;
}

export interface AllDayOverlap {
  eventId: string;
  summary: string;
  startDate: string;
  endDate: string;
}

export interface ConflictDetectionResult {
  hasConflict: boolean;
  hasAllDayOverlap: boolean;
  timedConflicts: TimedConflict[];
  allDayOverlaps: AllDayOverlap[];
}

export interface DeadlineAnalysis {
  overdue: Task[];
  dueSoon: Task[];
  upcoming: Task[];
  warnings: Array<{
    code: "OVERDUE_TASKS" | "MULTIPLE_UPCOMING_DEADLINES";
    message: string;
    count: number;
  }>;
}

export interface AvailableTimeSlot {
  start: string;
  end: string;
  durationMinutes: number;
  timeZone: string;
}

export interface AvailabilityResult {
  availableWindows: AvailableTimeSlot[];
  suggestedSlots: AvailableTimeSlot[];
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Extracts wall-clock date/time components for an instant in a specific IANA time zone.
 */
export function getZonedDateParts(date: Date, timeZone: string): ZonedDateParts {
  const parts = getFormatter(timeZone).formatToParts(date);
  const lookup: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      lookup[part.type] = part.value;
    }
  }

  const year = Number(lookup.year);
  const month = Number(lookup.month);
  const day = Number(lookup.day);
  const rawHour = Number(lookup.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(lookup.minute);
  const second = Number(lookup.second);
  const dayOfWeek = WEEKDAY_MAP[lookup.weekday ?? ""] ?? 0;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dayOfWeek,
    dateString: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

/**
 * Computes the UTC offset in milliseconds (local - UTC) for a given instant and IANA zone.
 */
export function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getZonedDateParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Converts a local YYYY-MM-DD + HH:MM wall-clock time in an IANA time zone to UTC milliseconds.
 */
export function zonedLocalToUtcMs(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): number {
  const [yearStr, monthStr, dayStr] = dateStr.split("-");
  const [hourStr, minStr] = timeStr.split(":");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const hour = Number(hourStr);
  const minute = Number(minStr);

  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset1 = getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  const candidate1 = utcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(candidate1), timeZone);
  return utcGuess - offset2;
}

/**
 * Formats UTC milliseconds into an ISO 8601 string with the explicit offset of the target IANA zone.
 */
export function formatInstantInTimeZone(utcMs: number, timeZone: string): string {
  const date = new Date(utcMs);
  const parts = getZonedDateParts(date, timeZone);
  const offsetMinutes = Math.round(getTimeZoneOffsetMs(date, timeZone) / 60000);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMinutes);
  const offsetHours = pad2(Math.floor(absMin / 60));
  const offsetRemMin = pad2(absMin % 60);

  return `${parts.dateString}T${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}${sign}${offsetHours}:${offsetRemMin}`;
}

function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function enumerateZonedDatesInRange(
  startMs: number,
  endMs: number,
  timeZone: string,
): Set<string> {
  const dates = new Set<string>();
  const startDate = getZonedDateParts(new Date(startMs), timeZone).dateString;
  const inclusiveEndMs = Math.max(startMs, endMs - 1);
  const endDate = getZonedDateParts(new Date(inclusiveEndMs), timeZone).dateString;

  let cursor = startDate;
  while (cursor <= endDate) {
    dates.add(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }
  return dates;
}

function doesAllDayEventOverlapDate(
  eventStartDate: string,
  eventEndDate: string,
  candidateDate: string,
): boolean {
  // Google Calendar all-day end.date is exclusive when endDate > startDate.
  if (eventEndDate > eventStartDate) {
    return candidateDate >= eventStartDate && candidateDate < eventEndDate;
  }
  return candidateDate === eventStartDate;
}

/**
 * Checks a candidate timed window against existing Google Calendar events.
 * Handles timezone offsets and separates all-day events from timed overlaps.
 */
export function detectConflicts(
  candidate: { start: string; end: string; timeZone: string },
  events: CalendarEvent[],
): ConflictDetectionResult {
  const candidateStartMs = Date.parse(candidate.start);
  const candidateEndMs = Date.parse(candidate.end);

  if (!Number.isFinite(candidateStartMs) || !Number.isFinite(candidateEndMs)) {
    return {
      hasConflict: false,
      hasAllDayOverlap: false,
      timedConflicts: [],
      allDayOverlaps: [],
    };
  }

  const candidateDates = enumerateZonedDatesInRange(
    candidateStartMs,
    candidateEndMs,
    candidate.timeZone,
  );

  const timedConflicts: TimedConflict[] = [];
  const allDayOverlaps: AllDayOverlap[] = [];

  for (const event of events) {
    if (event.status === "cancelled") continue;

    if (event.allDay) {
      const overlapsDay = Array.from(candidateDates).some((d) =>
        doesAllDayEventOverlapDate(event.startDate, event.endDate, d),
      );
      if (overlapsDay) {
        allDayOverlaps.push({
          eventId: event.id,
          summary: event.summary,
          startDate: event.startDate,
          endDate: event.endDate,
        });
      }
      continue;
    }

    const eventStartMs = Date.parse(event.start);
    const eventEndMs = Date.parse(event.end);
    if (!Number.isFinite(eventStartMs) || !Number.isFinite(eventEndMs)) continue;

    if (candidateStartMs < eventEndMs && eventStartMs < candidateEndMs) {
      const overlapStart = Math.max(candidateStartMs, eventStartMs);
      const overlapEnd = Math.min(candidateEndMs, eventEndMs);
      const overlapMinutes = Math.max(1, Math.round((overlapEnd - overlapStart) / 60000));
      timedConflicts.push({
        eventId: event.id,
        summary: event.summary,
        start: event.start,
        end: event.end,
        overlapMinutes,
      });
    }
  }

  return {
    hasConflict: timedConflicts.length > 0,
    hasAllDayOverlap: allDayOverlaps.length > 0,
    timedConflicts,
    allDayOverlaps,
  };
}

/**
 * Classifies active tasks into overdue, due soon, and upcoming buckets with cluster warnings.
 */
export function analyzeDeadlines(
  tasks: Task[],
  nowIso: string = new Date().toISOString(),
  approachingHours: number = 72,
): DeadlineAnalysis {
  const nowMs = Date.parse(nowIso);
  const soonThresholdMs = nowMs + approachingHours * 3600 * 1000;
  const clusterThresholdMs = nowMs + 48 * 3600 * 1000;

  const activeWithDue = tasks
    .filter(
      (task) =>
        task.status !== "completed" &&
        task.status !== "archived" &&
        typeof task.dueDate === "string" &&
        task.dueDate.length > 0,
    )
    .sort((a, b) => Date.parse(a.dueDate!) - Date.parse(b.dueDate!));

  const overdue: Task[] = [];
  const dueSoon: Task[] = [];
  const upcoming: Task[] = [];

  for (const task of activeWithDue) {
    const dueMs = Date.parse(task.dueDate!);
    if (dueMs < nowMs) {
      overdue.push(task);
    } else if (dueMs <= soonThresholdMs) {
      dueSoon.push(task);
    } else {
      upcoming.push(task);
    }
  }

  const warnings: DeadlineAnalysis["warnings"] = [];

  if (overdue.length > 0) {
    warnings.push({
      code: "OVERDUE_TASKS",
      message: `${overdue.length} task${overdue.length > 1 ? "s are" : " is"} past due.`,
      count: overdue.length,
    });
  }

  const dueWithin48h = dueSoon.filter((task) => Date.parse(task.dueDate!) <= clusterThresholdMs);
  if (dueWithin48h.length >= 2 || dueSoon.length >= 3) {
    const clusterCount = Math.max(dueWithin48h.length, dueSoon.length);
    warnings.push({
      code: "MULTIPLE_UPCOMING_DEADLINES",
      message: `${clusterCount} upcoming deadlines are clustered within the next ${approachingHours} hours.`,
      count: clusterCount,
    });
  }

  return { overdue, dueSoon, upcoming, warnings };
}

interface Interval {
  startMs: number;
  endMs: number;
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
  const merged: Interval[] = [sorted[0]!];

  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i]!;
    const last = merged[merged.length - 1]!;
    if (current.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, current.endMs);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

/**
 * Calculates free time windows and candidate scheduling slots within configured working hours.
 */
export function findAvailableSlots(params: {
  windowStart: string;
  windowEnd: string;
  durationMinutes: number;
  existingEvents: CalendarEvent[];
  workingHours: WorkingHours;
  timeZone: string;
  maxSlots?: number;
}): AvailabilityResult {
  const windowStartMs = Date.parse(params.windowStart);
  const windowEndMs = Date.parse(params.windowEnd);
  const durationMs = params.durationMinutes * 60000;
  const maxSlots = params.maxSlots ?? 8;

  if (
    !Number.isFinite(windowStartMs) ||
    !Number.isFinite(windowEndMs) ||
    windowEndMs <= windowStartMs ||
    durationMs <= 0
  ) {
    return { availableWindows: [], suggestedSlots: [] };
  }

  // Collect busy intervals from non-cancelled timed events only (all-day events do not automatically block hours).
  const rawBusy: Interval[] = [];
  for (const event of params.existingEvents) {
    if (event.status === "cancelled" || event.allDay) continue;
    const startMs = Date.parse(event.start);
    const endMs = Date.parse(event.end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    if (endMs <= windowStartMs || startMs >= windowEndMs) continue;
    rawBusy.push({
      startMs: Math.max(windowStartMs, startMs),
      endMs: Math.min(windowEndMs, endMs),
    });
  }
  const busyIntervals = mergeIntervals(rawBusy);

  // Build daily working hour intervals across the queried date span.
  const dates = enumerateZonedDatesInRange(windowStartMs, windowEndMs, params.timeZone);
  const workingDaySet = new Set(params.workingHours.daysOfWeek);
  const workingWindows: Interval[] = [];

  for (const dateStr of dates) {
    const dayStartSample = zonedLocalToUtcMs(dateStr, "12:00", params.timeZone);
    const dayOfWeek = getZonedDateParts(new Date(dayStartSample), params.timeZone).dayOfWeek;
    if (!workingDaySet.has(dayOfWeek)) continue;

    const workStartMs = zonedLocalToUtcMs(
      dateStr,
      params.workingHours.start,
      params.timeZone,
    );
    const workEndMs = zonedLocalToUtcMs(
      dateStr,
      params.workingHours.end,
      params.timeZone,
    );

    const clippedStart = Math.max(windowStartMs, workStartMs);
    const clippedEnd = Math.min(windowEndMs, workEndMs);
    if (clippedEnd > clippedStart) {
      workingWindows.push({ startMs: clippedStart, endMs: clippedEnd });
    }
  }

  const availableWindows: AvailableTimeSlot[] = [];
  const suggestedSlots: AvailableTimeSlot[] = [];

  for (const workWindow of workingWindows) {
    let cursor = workWindow.startMs;

    for (const busy of busyIntervals) {
      if (busy.endMs <= cursor) continue;
      if (busy.startMs >= workWindow.endMs) break;

      if (busy.startMs > cursor) {
        const freeEnd = Math.min(busy.startMs, workWindow.endMs);
        const freeDurationMin = Math.floor((freeEnd - cursor) / 60000);
        if (freeDurationMin >= params.durationMinutes) {
          availableWindows.push({
            start: formatInstantInTimeZone(cursor, params.timeZone),
            end: formatInstantInTimeZone(freeEnd, params.timeZone),
            durationMinutes: freeDurationMin,
            timeZone: params.timeZone,
          });
        }
      }

      cursor = Math.max(cursor, busy.endMs);
      if (cursor >= workWindow.endMs) break;
    }

    if (cursor < workWindow.endMs) {
      const freeDurationMin = Math.floor((workWindow.endMs - cursor) / 60000);
      if (freeDurationMin >= params.durationMinutes) {
        availableWindows.push({
          start: formatInstantInTimeZone(cursor, params.timeZone),
          end: formatInstantInTimeZone(workWindow.endMs, params.timeZone),
          durationMinutes: freeDurationMin,
          timeZone: params.timeZone,
        });
      }
    }
  }

  // Generate concrete start/end slot candidates of exact requested duration from available windows.
  for (const window of availableWindows) {
    let slotStartMs = Date.parse(window.start);
    const winEndMs = Date.parse(window.end);

    while (slotStartMs + durationMs <= winEndMs && suggestedSlots.length < maxSlots) {
      const slotEndMs = slotStartMs + durationMs;
      suggestedSlots.push({
        start: formatInstantInTimeZone(slotStartMs, params.timeZone),
        end: formatInstantInTimeZone(slotEndMs, params.timeZone),
        durationMinutes: params.durationMinutes,
        timeZone: params.timeZone,
      });
      // Advance by requested duration (or at least 30m) so suggestions cover varied options.
      slotStartMs += Math.max(durationMs, 30 * 60000);
    }

    if (suggestedSlots.length >= maxSlots) break;
  }

  return { availableWindows, suggestedSlots };
}

