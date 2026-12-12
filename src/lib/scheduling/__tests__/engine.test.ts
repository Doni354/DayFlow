import { describe, expect, it } from "vitest";
import type { CalendarEvent, Task } from "@/lib/schemas";
import {
  analyzeDeadlines,
  detectConflicts,
  findAvailableSlots,
} from "@/lib/scheduling/engine";

const SAMPLE_EVENTS: CalendarEvent[] = [
  {
    id: "evt-1",
    calendarId: "primary",
    allDay: false,
    summary: "Morning Standup",
    description: null,
    location: null,
    start: "2026-12-14T09:00:00+07:00",
    end: "2026-12-14T10:00:00+07:00",
    timeZone: "Asia/Jakarta",
    reminders: [],
    recurrence: null,
    recurringEventId: null,
    htmlLink: null,
    status: "confirmed",
    updatedAt: null,
  },
  {
    id: "evt-utc",
    calendarId: "primary",
    allDay: false,
    summary: "Global Sync (UTC)",
    description: null,
    location: null,
    // 06:00Z - 07:00Z == 13:00 - 14:00 Asia/Jakarta
    start: "2026-12-14T06:00:00Z",
    end: "2026-12-14T07:00:00Z",
    timeZone: "UTC",
    reminders: [],
    recurrence: null,
    recurringEventId: null,
    htmlLink: null,
    status: "confirmed",
    updatedAt: null,
  },
  {
    id: "evt-allday",
    calendarId: "primary",
    allDay: true,
    summary: "Company Hackathon",
    description: null,
    location: null,
    startDate: "2026-12-14",
    endDate: "2026-12-15",
    timeZone: "Asia/Jakarta",
    reminders: [],
    recurrence: null,
    recurringEventId: null,
    htmlLink: null,
    status: "confirmed",
    updatedAt: null,
  },
  {
    id: "evt-cancelled",
    calendarId: "primary",
    allDay: false,
    summary: "Cancelled Meeting",
    description: null,
    location: null,
    start: "2026-12-14T10:30:00+07:00",
    end: "2026-12-14T11:30:00+07:00",
    timeZone: "Asia/Jakarta",
    reminders: [],
    recurrence: null,
    recurringEventId: null,
    htmlLink: null,
    status: "cancelled",
    updatedAt: null,
  },
];

describe("deterministic scheduling engine", () => {
  it("detects timed conflicts across timezones and separates all-day events", () => {
    const result = detectConflicts(
      {
        start: "2026-12-14T13:30:00+07:00",
        end: "2026-12-14T15:00:00+07:00",
        timeZone: "Asia/Jakarta",
      },
      SAMPLE_EVENTS,
    );

    expect(result.hasConflict).toBe(true);
    expect(result.timedConflicts).toHaveLength(1);
    expect(result.timedConflicts[0]?.eventId).toBe("evt-utc");
    expect(result.timedConflicts[0]?.overlapMinutes).toBe(30);

    expect(result.hasAllDayOverlap).toBe(true);
    expect(result.allDayOverlaps[0]?.eventId).toBe("evt-allday");
  });

  it("ignores cancelled events during conflict checks", () => {
    const result = detectConflicts(
      {
        start: "2026-12-14T10:30:00+07:00",
        end: "2026-12-14T11:30:00+07:00",
        timeZone: "Asia/Jakarta",
      },
      SAMPLE_EVENTS,
    );
    expect(result.hasConflict).toBe(false);
  });

  it("calculates available windows within working hours around busy events", () => {
    // 2026-12-14 is a Monday (dayOfWeek = 1)
    const availability = findAvailableSlots({
      windowStart: "2026-12-14T08:00:00+07:00",
      windowEnd: "2026-12-14T18:00:00+07:00",
      durationMinutes: 120,
      existingEvents: SAMPLE_EVENTS,
      workingHours: {
        start: "09:00",
        end: "17:00",
        daysOfWeek: [1, 2, 3, 4, 5],
      },
      timeZone: "Asia/Jakarta",
    });

    // Busy: 09:00-10:00 and 13:00-14:00.
    // Available >= 120m inside 09:00-17:00: 10:00-13:00 (180m) and 14:00-17:00 (180m)
    expect(availability.availableWindows).toHaveLength(2);
    expect(availability.availableWindows[0]?.start).toBe("2026-12-14T10:00:00+07:00");
    expect(availability.availableWindows[0]?.end).toBe("2026-12-14T13:00:00+07:00");
    expect(availability.availableWindows[1]?.start).toBe("2026-12-14T14:00:00+07:00");
    expect(availability.availableWindows[1]?.end).toBe("2026-12-14T17:00:00+07:00");
    expect(availability.suggestedSlots[0]?.durationMinutes).toBe(120);
  });

  it("analyzes overdue and clustered upcoming deadlines", () => {
    const tasks: Task[] = [
      {
        id: "overdue-1",
        userId: "u1",
        title: "Overdue invoice",
        description: null,
        priority: "high",
        status: "todo",
        dueDate: "2026-12-11T17:00:00+07:00",
        estimatedDurationMinutes: null,
        scheduledStart: null,
        scheduledEnd: null,
        category: null,
        createdAt: "2026-12-01T09:00:00+07:00",
        updatedAt: "2026-12-01T09:00:00+07:00",
        completedAt: null,
      },
      {
        id: "soon-1",
        userId: "u1",
        title: "Practicum report",
        description: null,
        priority: "urgent",
        status: "todo",
        dueDate: "2026-12-13T17:00:00+07:00",
        estimatedDurationMinutes: null,
        scheduledStart: null,
        scheduledEnd: null,
        category: null,
        createdAt: "2026-12-10T09:00:00+07:00",
        updatedAt: "2026-12-10T09:00:00+07:00",
        completedAt: null,
      },
      {
        id: "soon-2",
        userId: "u1",
        title: "Slide deck",
        description: null,
        priority: "medium",
        status: "in_progress",
        dueDate: "2026-12-14T09:00:00+07:00",
        estimatedDurationMinutes: null,
        scheduledStart: null,
        scheduledEnd: null,
        category: null,
        createdAt: "2026-12-10T09:00:00+07:00",
        updatedAt: "2026-12-10T09:00:00+07:00",
        completedAt: null,
      },
    ];

    const analysis = analyzeDeadlines(tasks, "2026-12-12T12:00:00+07:00");
    expect(analysis.overdue).toHaveLength(1);
    expect(analysis.dueSoon).toHaveLength(2);
    expect(analysis.warnings.map((w) => w.code)).toContain("OVERDUE_TASKS");
    expect(analysis.warnings.map((w) => w.code)).toContain(
      "MULTIPLE_UPCOMING_DEADLINES",
    );
  });
});

