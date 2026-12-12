import { z } from "zod";
import {
  DEFAULT_TIMEZONE,
  hhmmTimeSchema,
  ianaTimeZoneSchema,
  isoDateSchema,
  isoDateTimeSchema,
  reminderMethodSchema,
  reminderMinutesSchema,
} from "@/lib/schemas/common";
import { taskPrioritySchema } from "@/lib/schemas/task";

export const missingInformationSchema = z.object({
  field: z.string().trim().min(1),
  reason: z.string().trim().min(1),
  clarificationQuestion: z.string().trim().min(1),
});

export const parsedEventSchema = z.object({
  kind: z.literal("event"),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(4000).nullable().default(null),
  date: isoDateSchema.nullable().default(null),
  startTime: hhmmTimeSchema.nullable().default(null),
  endTime: hhmmTimeSchema.nullable().default(null),
  durationMinutes: z.number().int().min(1).max(1440).nullable().default(null),
  timeZone: ianaTimeZoneSchema.default(DEFAULT_TIMEZONE),
  location: z.string().trim().max(500).nullable().default(null),
  reminderMinutes: reminderMinutesSchema.nullable().default(null),
  reminderMethod: reminderMethodSchema.nullable().default(null),
  confidence: z.number().min(0).max(1),
  ambiguityNotes: z.array(z.string().trim().min(1)).default([]),
  missingInformation: z.array(missingInformationSchema).default([]),
});

export const parsedTaskSchema = z.object({
  kind: z.literal("task"),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).nullable().default(null),
  dueDate: isoDateSchema.nullable().default(null),
  dueTime: hhmmTimeSchema.nullable().default(null),
  priority: taskPrioritySchema.nullable().default(null),
  estimatedDurationMinutes: z.number().int().min(1).max(1440).nullable().default(null),
  category: z.string().trim().min(1).max(60).nullable().default(null),
  confidence: z.number().min(0).max(1),
  ambiguityNotes: z.array(z.string().trim().min(1)).default([]),
  missingInformation: z.array(missingInformationSchema).default([]),
});

export const parsedScheduleItemSchema = z.discriminatedUnion("kind", [
  parsedEventSchema,
  parsedTaskSchema,
]);

export const assistantIntentSchema = z.enum([
  "schedule",
  "question",
  "overview",
  "free_slots",
  "clarification",
]);

export const parsedScheduleRequestSchema = z.object({
  rawInput: z.string().trim().min(1),
  detectedLanguage: z.enum(["id", "en", "mixed", "unknown"]),
  intent: assistantIntentSchema.default("schedule"),
  assistantReply: z.string().trim().optional(),
  suggestedFollowUps: z.array(z.string().trim().min(1)).max(4).default([]),
  referenceDateTime: isoDateTimeSchema,
  timeZone: ianaTimeZoneSchema.default(DEFAULT_TIMEZONE),
  items: z.array(parsedScheduleItemSchema),
  missingInformation: z.array(missingInformationSchema).default([]),
  needsClarification: z.boolean(),
  summary: z.string().trim().min(1),
});

export const conversationHistoryMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().trim().min(1).max(1000),
});

export const parseScheduleInputSchema = z.object({
  text: z.string().trim().min(1, "Please enter a schedule request.").max(2000),
  timeZone: ianaTimeZoneSchema.optional(),
  conversationHistory: z.array(conversationHistoryMessageSchema).max(6).optional(),
});

export const suggestScheduleInputSchema = z
  .object({
    durationMinutes: z.number().int().min(5).max(720),
    windowStart: isoDateTimeSchema,
    windowEnd: isoDateTimeSchema,
    taskId: z.string().trim().min(1).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    timeZone: ianaTimeZoneSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (Date.parse(value.windowEnd) <= Date.parse(value.windowStart)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["windowEnd"],
        message: "windowEnd must be after windowStart.",
      });
    }
  });

export type MissingInformation = z.infer<typeof missingInformationSchema>;
export type ParsedEvent = z.infer<typeof parsedEventSchema>;
export type ParsedTask = z.infer<typeof parsedTaskSchema>;
export type ParsedScheduleItem = z.infer<typeof parsedScheduleItemSchema>;
export type AssistantIntent = z.infer<typeof assistantIntentSchema>;
export type ParsedScheduleRequest = z.infer<typeof parsedScheduleRequestSchema>;
export type ConversationHistoryMessage = z.infer<
  typeof conversationHistoryMessageSchema
>;
export type ParseScheduleInput = z.infer<typeof parseScheduleInputSchema>;
export type SuggestScheduleInput = z.infer<typeof suggestScheduleInputSchema>;
