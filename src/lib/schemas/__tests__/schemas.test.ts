import { describe, expect, it } from "vitest";
import {
  calendarEventSchema,
  createTaskInputSchema,
  parsedScheduleRequestSchema,
  taskSchema,
  userPreferencesSchema,
} from "@/lib/schemas";

describe("domain Zod schemas", () => {
  describe("taskSchema", () => {
    it("accepts a valid unscheduled task without scheduledStart/scheduledEnd", () => {
      const result = taskSchema.safeParse({
        id: "task-1",
        userId: "user-123",
        title: "Submit lab report",
        description: null,
        priority: "high",
        status: "todo",
        dueDate: "2026-12-18T17:00:00+07:00",
        estimatedDurationMinutes: 90,
        scheduledStart: null,
        scheduledEnd: null,
        category: "University",
        createdAt: "2026-12-12T10:00:00+07:00",
        updatedAt: "2026-12-12T10:00:00+07:00",
        completedAt: null,
      });

      expect(result.success).toBe(true);
    });

    it("rejects scheduledEnd earlier than or equal to scheduledStart", () => {
      const result = createTaskInputSchema.safeParse({
        title: "Prepare slides",
        scheduledStart: "2026-12-13T14:00:00+07:00",
        scheduledEnd: "2026-12-13T13:00:00+07:00",
      });

      expect(result.success).toBe(false);
    });
  });

  describe("calendarEventSchema", () => {
    it("accepts a valid timed event with Asia/Jakarta timezone and supported reminders", () => {
      const result = calendarEventSchema.safeParse({
        id: "evt-1",
        calendarId: "primary",
        allDay: false,
        summary: "Client Meeting",
        start: "2026-12-13T08:00:00+07:00",
        end: "2026-12-13T10:00:00+07:00",
        timeZone: "Asia/Jakarta",
        reminders: [{ method: "popup", minutes: 30 }],
      });

      expect(result.success).toBe(true);
    });

    it("rejects unsupported reminder minutes and invalid timezones", () => {
      const badReminder = calendarEventSchema.safeParse({
        id: "evt-2",
        allDay: false,
        summary: "Sync",
        start: "2026-12-13T08:00:00+07:00",
        end: "2026-12-13T09:00:00+07:00",
        timeZone: "Asia/Jakarta",
        reminders: [{ method: "popup", minutes: 7 }],
      });
      expect(badReminder.success).toBe(false);

      const badTz = calendarEventSchema.safeParse({
        id: "evt-3",
        allDay: false,
        summary: "Sync",
        start: "2026-12-13T08:00:00+07:00",
        end: "2026-12-13T09:00:00+07:00",
        timeZone: "Invalid/Zone",
      });
      expect(badTz.success).toBe(false);
    });

    it("validates all-day events and rejects impossible calendar dates", () => {
      const validAllDay = calendarEventSchema.safeParse({
        id: "evt-4",
        allDay: true,
        summary: "Family Event",
        startDate: "2026-12-19",
        endDate: "2026-12-20",
        timeZone: "Asia/Jakarta",
      });
      expect(validAllDay.success).toBe(true);

      const invalidDate = calendarEventSchema.safeParse({
        id: "evt-5",
        allDay: true,
        summary: "Impossible Date",
        startDate: "2026-02-30",
        endDate: "2026-03-01",
        timeZone: "Asia/Jakarta",
      });
      expect(invalidDate.success).toBe(false);
    });
  });

  describe("userPreferencesSchema", () => {
    it("defaults to Asia/Jakarta and rejects inverted working hours", () => {
      const valid = userPreferencesSchema.safeParse({
        updatedAt: "2026-12-12T10:00:00+07:00",
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.timeZone).toBe("Asia/Jakarta");
        expect(valid.data.defaultReminderMinutes).toBe(30);
      }

      const invalid = userPreferencesSchema.safeParse({
        workingHours: {
          start: "18:00",
          end: "09:00",
          daysOfWeek: [1, 2, 3, 4, 5],
        },
        updatedAt: "2026-12-12T10:00:00+07:00",
      });
      expect(invalid.success).toBe(false);
    });
  });

  describe("parsedScheduleRequestSchema", () => {
    it("accepts mixed event and deadline-only task items with missing information", () => {
      const parsed = parsedScheduleRequestSchema.safeParse({
        rawInput: "Besok jam 8 pagi meeting klien 2 jam, dan Jumat ada deadline laporan praktikum.",
        detectedLanguage: "id",
        referenceDateTime: "2026-12-12T12:00:00+07:00",
        timeZone: "Asia/Jakarta",
        items: [
          {
            kind: "event",
            title: "Meeting dengan klien",
            date: "2026-12-13",
            startTime: "08:00",
            endTime: "10:00",
            durationMinutes: 120,
            timeZone: "Asia/Jakarta",
            confidence: 0.95,
            ambiguityNotes: [],
            missingInformation: [],
          },
          {
            kind: "task",
            title: "Laporan praktikum",
            dueDate: "2026-12-18",
            dueTime: null,
            priority: "high",
            estimatedDurationMinutes: null,
            category: "Kuliah",
            confidence: 0.88,
            ambiguityNotes: ["Exact submission hour was not specified."],
            missingInformation: [
              {
                field: "dueTime",
                reason: "User mentioned deadline day without exact hour.",
                clarificationQuestion: "Jam berapa batas pengumpulan laporan praktikum pada hari Jumat?",
              },
            ],
          },
        ],
        missingInformation: [
          {
            field: "dueTime",
            reason: "User mentioned deadline day without exact hour.",
            clarificationQuestion: "Jam berapa batas pengumpulan laporan praktikum pada hari Jumat?",
          },
        ],
        needsClarification: true,
        summary: "1 meeting event and 1 deadline task detected.",
      });

      expect(parsed.success).toBe(true);
    });
  });
});

