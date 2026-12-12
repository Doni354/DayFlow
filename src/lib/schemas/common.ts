import { z } from "zod";
import { DEFAULT_TIMEZONE, isValidIanaTimeZone } from "@/lib/env";

export { DEFAULT_TIMEZONE, isValidIanaTimeZone };

export const REMINDER_PRESET_MINUTES = [5, 10, 15, 30, 60, 1440] as const;

export const ianaTimeZoneSchema = z
  .string()
  .trim()
  .min(1, "Time zone is required.")
  .refine(isValidIanaTimeZone, {
    message: "Must be a valid IANA time zone (e.g. Asia/Jakarta).",
  });

/**
 * Validates that a YYYY-MM-DD string represents an actual Gregorian calendar date.
 */
export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.")
  .refine(isValidIsoDate, {
    message: "Must be a valid calendar date.",
  });

export const isoDateTimeSchema = z
  .string()
  .trim()
  .datetime({ offset: true, message: "Must be an ISO 8601 datetime with timezone offset." });

export const hhmmTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must use 24-hour HH:MM format.");

export const reminderMinutesSchema = z.union([
  z.literal(5),
  z.literal(10),
  z.literal(15),
  z.literal(30),
  z.literal(60),
  z.literal(1440),
]);

export const reminderMethodSchema = z.enum(["popup", "email"]);

export const reminderOverrideSchema = z.object({
  method: reminderMethodSchema,
  minutes: reminderMinutesSchema,
});

export type ReminderMinutes = z.infer<typeof reminderMinutesSchema>;
export type ReminderMethod = z.infer<typeof reminderMethodSchema>;
export type ReminderOverride = z.infer<typeof reminderOverrideSchema>;

