import { describe, expect, it } from "vitest";
import {
  buildGoogleEventRequestBody,
  mapGoogleEventToCalendarEvent,
} from "@/lib/google/calendar";

describe("Google Calendar mapping & request builder", () => {
  it("maps timed Google Calendar events including recurrence and reminder overrides", () => {
    const mapped = mapGoogleEventToCalendarEvent(
      {
        id: "gcal-evt-1",
        summary: "Meeting dengan Klien",
        description: "Discuss Q1 roadmap",
        location: "Zoom",
        status: "confirmed",
        recurringEventId: "rec-root-1",
        start: {
          dateTime: "2026-12-13T08:00:00+07:00",
          timeZone: "Asia/Jakarta",
        },
        end: {
          dateTime: "2026-12-13T10:00:00+07:00",
          timeZone: "Asia/Jakarta",
        },
        reminders: {
          useDefault: false,
          overrides: [
            { method: "popup", minutes: 30 },
            { method: "email", minutes: 1440 },
          ],
        },
      },
      "primary",
      "Asia/Jakarta",
    );

    expect(mapped).not.toBeNull();
    expect(mapped?.allDay).toBe(false);
    if (mapped && !mapped.allDay) {
      expect(mapped.start).toBe("2026-12-13T08:00:00+07:00");
      expect(mapped.timeZone).toBe("Asia/Jakarta");
      expect(mapped.reminders).toEqual([
        { method: "popup", minutes: 30 },
        { method: "email", minutes: 1440 },
      ]);
      expect(mapped.recurringEventId).toBe("rec-root-1");
      expect(mapped.externalRef?.provider).toBe("google_calendar");
    }
  });

  it("maps all-day Google Calendar events without inventing timestamps", () => {
    const mapped = mapGoogleEventToCalendarEvent({
      id: "gcal-allday-1",
      summary: "Acara Keluarga",
      start: { date: "2026-12-19" },
      end: { date: "2026-12-20" },
    });

    expect(mapped?.allDay).toBe(true);
    if (mapped && mapped.allDay) {
      expect(mapped.startDate).toBe("2026-12-19");
      expect(mapped.endDate).toBe("2026-12-20");
    }
  });

  it("builds Google Calendar request body with reminder overrides and useDefault: false", () => {
    const body = buildGoogleEventRequestBody({
      calendarId: "primary",
      summary: "Client Sync",
      start: "2026-12-13T08:00:00+07:00",
      end: "2026-12-13T09:00:00+07:00",
      timeZone: "Asia/Jakarta",
      reminders: [{ method: "popup", minutes: 30 }],
    });

    expect(body.reminders).toEqual({
      useDefault: false,
      overrides: [{ method: "popup", minutes: 30 }],
    });
    expect(body.start).toEqual({
      dateTime: "2026-12-13T08:00:00+07:00",
      timeZone: "Asia/Jakarta",
    });
  });

  it("builds all-day Google Calendar deadline event body without fabricating hours", () => {
    const body = buildGoogleEventRequestBody({
      calendarId: "primary",
      allDay: true,
      summary: "[Deadline] Laporan praktikum",
      startDate: "2026-12-18",
      endDate: "2026-12-19",
      timeZone: "Asia/Jakarta",
      reminders: [{ method: "popup", minutes: 1440 }],
    });

    expect(body.start).toEqual({ date: "2026-12-18" });
    expect(body.end).toEqual({ date: "2026-12-19" });
    expect(body.reminders).toEqual({
      useDefault: false,
      overrides: [{ method: "popup", minutes: 1440 }],
    });
  });
});

