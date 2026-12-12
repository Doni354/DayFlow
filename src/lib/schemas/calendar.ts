import { z } from "zod";
import {
  DEFAULT_TIMEZONE,
  ianaTimeZoneSchema,
  isoDateSchema,
  isoDateTimeSchema,
  reminderOverrideSchema,
} from "@/lib/schemas/common";

export const externalEventReferenceSchema = z.object({
  provider: z.literal("google_calendar"),
  calendarId: z.string().trim().min(1),
  eventId: z.string().trim().min(1),
  lastSyncedAt: isoDateTimeSchema,
});

const calendarEventCommonFields = {
  id: z.string().trim().min(1),
  calendarId: z.string().trim().min(1).default("primary"),
  summary: z.string().trim().min(1, "Event summary is required.").max(300),
  description: z.string().trim().max(8000).nullable().default(null),
  location: z.string().trim().max(500).nullable().default(null),
  reminders: z.array(reminderOverrideSchema).max(5).default([]),
  recurrence: z.array(z.string().trim().min(1)).nullable().default(null),
  recurringEventId: z.string().trim().min(1).nullable().default(null),
  htmlLink: z.string().url().nullable().default(null),
  status: z.enum(["confirmed", "tentative", "cancelled"]).default("confirmed"),
  updatedAt: isoDateTimeSchema.nullable().default(null),
  externalRef: externalEventReferenceSchema.optional(),
};

const timedCalendarEventBaseSchema = z.object({
  ...calendarEventCommonFields,
  allDay: z.literal(false),
  start: isoDateTimeSchema,
  end: isoDateTimeSchema,
  timeZone: ianaTimeZoneSchema.default(DEFAULT_TIMEZONE),
});

function validateTimedCalendarEvent(
  value: { start: string; end: string },
  ctx: z.RefinementCtx,
): void {
  if (Date.parse(value.end) <= Date.parse(value.start)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["end"],
      message: "Event end time must be after start time.",
    });
  }
}

export const timedCalendarEventSchema = timedCalendarEventBaseSchema.superRefine(
  validateTimedCalendarEvent,
);

const allDayCalendarEventBaseSchema = z.object({
  ...calendarEventCommonFields,
  allDay: z.literal(true),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  timeZone: ianaTimeZoneSchema.default(DEFAULT_TIMEZONE),
});

function validateAllDayCalendarEvent(
  value: { startDate: string; endDate: string },
  ctx: z.RefinementCtx,
): void {
  if (value.endDate < value.startDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endDate"],
      message: "All-day endDate cannot be before startDate.",
    });
  }
}

export const allDayCalendarEventSchema = allDayCalendarEventBaseSchema.superRefine(
  validateAllDayCalendarEvent,
);

export const calendarEventSchema = z
  .discriminatedUnion("allDay", [
    timedCalendarEventBaseSchema,
    allDayCalendarEventBaseSchema,
  ])
  .superRefine((value, ctx) => {
    if (value.allDay) {
      validateAllDayCalendarEvent(value, ctx);
    } else {
      validateTimedCalendarEvent(value, ctx);
    }
  });

export const createCalendarEventInputSchema = z
  .object({
    calendarId: z.string().trim().min(1).default("primary"),
    allDay: z.boolean().optional().default(false),
    summary: z.string().trim().min(1, "Event summary is required.").max(300),
    description: z.string().trim().max(8000).nullable().optional(),
    location: z.string().trim().max(500).nullable().optional(),
    start: isoDateTimeSchema.optional(),
    end: isoDateTimeSchema.optional(),
    startDate: isoDateSchema.optional(),
    endDate: isoDateSchema.optional(),
    timeZone: ianaTimeZoneSchema.default(DEFAULT_TIMEZONE),
    reminders: z.array(reminderOverrideSchema).max(5).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.allDay) {
      if (!value.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["startDate"],
          message: "startDate is required for all-day events.",
        });
      }
      if (!value.endDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endDate"],
          message: "endDate is required for all-day events.",
        });
      }
      if (value.startDate && value.endDate && value.endDate < value.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endDate"],
          message: "All-day endDate cannot be before startDate.",
        });
      }
      return;
    }

    if (!value.start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["start"],
        message: "Event start time is required.",
      });
    }
    if (!value.end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end"],
        message: "Event end time is required.",
      });
    }
    if (value.start && value.end && Date.parse(value.end) <= Date.parse(value.start)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end"],
        message: "Event end time must be after start time.",
      });
    }
  });

export const updateCalendarEventInputSchema = z
  .object({
    calendarId: z.string().trim().min(1).default("primary"),
    summary: z.string().trim().min(1).max(300).optional(),
    description: z.string().trim().max(8000).nullable().optional(),
    location: z.string().trim().max(500).nullable().optional(),
    start: isoDateTimeSchema.optional(),
    end: isoDateTimeSchema.optional(),
    timeZone: ianaTimeZoneSchema.optional(),
    reminders: z.array(reminderOverrideSchema).max(5).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.start && value.end && Date.parse(value.end) <= Date.parse(value.start)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end"],
        message: "Event end time must be after start time.",
      });
    }
  });

export const calendarQuerySchema = z
  .object({
    timeMin: isoDateTimeSchema,
    timeMax: isoDateTimeSchema,
    calendarId: z.string().trim().min(1).default("primary"),
  })
  .superRefine((value, ctx) => {
    if (Date.parse(value.timeMax) <= Date.parse(value.timeMin)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["timeMax"],
        message: "timeMax must be after timeMin.",
      });
    }
  });

export type ExternalEventReference = z.infer<typeof externalEventReferenceSchema>;
export type TimedCalendarEvent = z.infer<typeof timedCalendarEventSchema>;
export type AllDayCalendarEvent = z.infer<typeof allDayCalendarEventSchema>;
export type CalendarEvent = z.infer<typeof calendarEventSchema>;
export type CreateCalendarEventInput = z.infer<typeof createCalendarEventInputSchema>;
export type UpdateCalendarEventInput = z.infer<typeof updateCalendarEventInputSchema>;
export type CalendarQuery = z.infer<typeof calendarQuerySchema>;

