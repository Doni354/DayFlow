import { z } from "zod";
import {
  DEFAULT_TIMEZONE,
  hhmmTimeSchema,
  ianaTimeZoneSchema,
  isoDateTimeSchema,
  reminderMethodSchema,
  reminderMinutesSchema,
} from "@/lib/schemas/common";

export const workingHoursSchema = z
  .object({
    start: hhmmTimeSchema.default("09:00"),
    end: hhmmTimeSchema.default("17:00"),
    daysOfWeek: z
      .array(z.number().int().min(0).max(6))
      .min(1, "Select at least one working day.")
      .default([1, 2, 3, 4, 5]),
  })
  .superRefine((value, ctx) => {
    if (value.end <= value.start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end"],
        message: "Working hours end time must be after start time.",
      });
    }
  });

export const userPreferencesSchema = z.object({
  timeZone: ianaTimeZoneSchema.default(DEFAULT_TIMEZONE),
  defaultReminderMinutes: reminderMinutesSchema.default(30),
  defaultReminderMethod: reminderMethodSchema.default("popup"),
  workingHours: workingHoursSchema.default({
    start: "09:00",
    end: "17:00",
    daysOfWeek: [1, 2, 3, 4, 5],
  }),
  updatedAt: isoDateTimeSchema,
});

export const updatePreferencesInputSchema = z.object({
  timeZone: ianaTimeZoneSchema.optional(),
  defaultReminderMinutes: reminderMinutesSchema.optional(),
  defaultReminderMethod: reminderMethodSchema.optional(),
  workingHours: workingHoursSchema.optional(),
});

export type WorkingHours = z.infer<typeof workingHoursSchema>;
export type UserPreferences = z.infer<typeof userPreferencesSchema>;
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesInputSchema>;

