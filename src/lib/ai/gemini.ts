import { GoogleGenAI } from "@google/genai";
import { ApiError } from "@/lib/api/response";
import { getServerEnv } from "@/lib/env";
import {
  DEFAULT_TIMEZONE,
  parsedScheduleRequestSchema,
  REMINDER_PRESET_MINUTES,
  type ConversationHistoryMessage,
  type ParsedScheduleRequest,
  type ReminderMinutes,
  type WorkingHours,
} from "@/lib/schemas";
import type { AvailableTimeSlot } from "@/lib/scheduling/engine";

export interface GeminiInteractionsLike {
  interactions: {
    create(params: {
      model: string;
      input: string;
      system_instruction?: string;
      store?: boolean;
      response_format?: {
        type: "text";
        mime_type: "application/json";
        schema: Record<string, unknown>;
      };
    }): Promise<{ output_text?: string | null }>;
  };
}

export interface AssistantUserContext {
  userName?: string;
  workingHours?: WorkingHours;
  upcomingEvents?: Array<{
    summary: string;
    start: string;
    end: string;
    allDay: boolean;
  }>;
  activeTasks?: Array<{
    title: string;
    dueDate: string | null;
    priority: string;
    status: string;
  }>;
}

const ALLOWED_REMINDERS = new Set<number>(REMINDER_PRESET_MINUTES);

/**
 * JSON Schema passed to Gemini Interactions API structured output.
 * Supports both conversational schedule assistance and structured event/task drafts.
 */
export const PARSED_SCHEDULE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    detectedLanguage: {
      type: "string",
      enum: ["id", "en", "mixed", "unknown"],
      description: "Primary language of the user prompt.",
    },
    intent: {
      type: "string",
      enum: ["schedule", "question", "overview", "free_slots", "clarification"],
      description:
        "Use 'schedule' when extracting events/tasks, 'overview' for schedule/deadline summaries, 'free_slots' for finding open time, 'question' for capability or general scheduling advice, 'clarification' when missing critical info.",
    },
    assistantReply: {
      type: "string",
      description:
        "Warm, concise, personalized conversational reply in the user's language addressing their request directly using provided calendar/task context without fabricating events or times.",
    },
    suggestedFollowUps: {
      type: "array",
      items: { type: "string" },
      description:
        "2 to 3 short, helpful next prompts the user might tap (same language as user).",
    },
    items: {
      type: "array",
      description:
        "One entry per extracted activity, meeting, event, or deadline task. Leave empty if user only asked a question or overview.",
      items: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["event", "task"],
            description:
              "Use 'event' for scheduled time-bound activities; use 'task' for deadlines or unscheduled to-dos.",
          },
          title: { type: "string", description: "Concise activity or task title." },
          description: { type: "string", description: "Optional extra context from the prompt." },
          date: {
            type: "string",
            description:
              "Resolved YYYY-MM-DD date for an event, ONLY if explicitly stated or resolvable from a relative date like tomorrow/Friday.",
          },
          startTime: {
            type: "string",
            description: "24-hour HH:MM start time ONLY if specified.",
          },
          endTime: {
            type: "string",
            description:
              "24-hour HH:MM end time ONLY if specified or directly implied by explicit startTime + explicit duration.",
          },
          durationMinutes: {
            type: "integer",
            description:
              "Duration in minutes ONLY if explicitly stated or computed from explicit startTime and endTime.",
          },
          location: { type: "string", description: "Optional location if mentioned." },
          reminderMinutes: {
            type: "integer",
            description:
              "Reminder lead time in minutes (prefer 5, 10, 15, 30, 60, or 1440) ONLY if requested.",
          },
          reminderMethod: {
            type: "string",
            enum: ["popup", "email"],
            description: "Reminder delivery method if mentioned.",
          },
          dueDate: {
            type: "string",
            description:
              "Resolved YYYY-MM-DD deadline date for a task, ONLY if explicitly stated or resolvable.",
          },
          dueTime: {
            type: "string",
            description: "24-hour HH:MM deadline time ONLY if explicitly stated.",
          },
          priority: {
            type: "string",
            enum: ["low", "medium", "high", "urgent"],
            description: "Task priority ONLY if indicated by urgency cues.",
          },
          estimatedDurationMinutes: {
            type: "integer",
            description: "Estimated task duration in minutes ONLY if explicitly stated.",
          },
          category: {
            type: "string",
            description: "Short category label if clear (e.g. Work, Study, Family).",
          },
          confidence: {
            type: "number",
            description: "Extraction confidence between 0.0 and 1.0.",
          },
          ambiguityNotes: {
            type: "array",
            items: { type: "string" },
            description: "Explicit notes explaining any ambiguity or inferred interpretations.",
          },
          missingInformation: {
            type: "array",
            items: {
              type: "object",
              properties: {
                field: { type: "string" },
                reason: { type: "string" },
                clarificationQuestion: { type: "string" },
              },
              required: ["field", "reason", "clarificationQuestion"],
            },
          },
        },
        required: ["kind", "title", "confidence"],
      },
    },
    missingInformation: {
      type: "array",
      items: {
        type: "object",
        properties: {
          field: { type: "string" },
          reason: { type: "string" },
          clarificationQuestion: { type: "string" },
        },
        required: ["field", "reason", "clarificationQuestion"],
      },
    },
    needsClarification: {
      type: "boolean",
      description: "True if any critical date, time, or duration is missing or ambiguous.",
    },
    summary: {
      type: "string",
      description:
        "Short one-line summary of what was understood in the same language as the prompt.",
    },
  },
  required: [
    "detectedLanguage",
    "intent",
    "assistantReply",
    "items",
    "missingInformation",
    "needsClarification",
    "summary",
  ],
};

function buildScheduleParserSystemInstruction(params: {
  referenceDateTime: string;
  timeZone: string;
  userContext?: AssistantUserContext;
}): string {
  const ctx = params.userContext;
  const userName = ctx?.userName?.trim();
  const contextLines: string[] = [];

  if (userName) {
    contextLines.push(`Authenticated user: ${userName} (address warmly by first name when natural).`);
  }
  if (ctx?.workingHours) {
    contextLines.push(
      `User working hours: ${ctx.workingHours.start}–${ctx.workingHours.end} on weekdays ${ctx.workingHours.daysOfWeek.join(",")} (0=Sun..6=Sat).`,
    );
  }
  if (ctx?.upcomingEvents && ctx.upcomingEvents.length > 0) {
    contextLines.push(
      `Real upcoming Google Calendar events (next 7 days, read-only):\n${JSON.stringify(ctx.upcomingEvents.slice(0, 20))}`,
    );
  } else if (ctx) {
    contextLines.push("Real upcoming Google Calendar events (next 7 days): none.");
  }
  if (ctx?.activeTasks && ctx.activeTasks.length > 0) {
    contextLines.push(
      `Active Dayflow tasks & deadlines:\n${JSON.stringify(ctx.activeTasks.slice(0, 15))}`,
    );
  }

  return [
    "You are Dayflow, a calm, sharp, personalized AI Personal Productivity & Schedule Assistant.",
    `Current reference datetime: ${params.referenceDateTime}`,
    `User timezone: ${params.timeZone}`,
    ...contextLines,
    "",
    "WHAT YOU CAN HELP THE USER DO:",
    "- Parse natural language plans in Indonesian, English, or mixed Indonesian/English into structured Calendar Events and Deadline Tasks.",
    "- Check their real upcoming Google Calendar agenda, summarize today/this week, and help prioritize approaching deadlines.",
    "- Detect ambiguities and ask clear clarification questions without guessing.",
    "- Suggest ways to fit work around their real calendar and working hours (always noting that Dayflow only writes to Google Calendar after explicit confirmation).",
    "",
    "STRICT RULES (NEVER VIOLATE):",
    "1. Match the user's language (warm natural Indonesian or concise English) in assistantReply, summary, and suggestedFollowUps.",
    "2. Resolve relative dates ('besok', 'lusa', 'Jumat', 'tomorrow', 'next Monday') strictly against current reference datetime and user timezone.",
    "3. NEVER invent or fabricate a missing date, start time, end time, or duration. Leave unknown fields omitted/null and list them in missingInformation with a clear clarificationQuestion.",
    "4. If the user only mentions a deadline ('Jumat ada deadline laporan praktikum'), classify it as kind='task' with dueDate—NEVER turn a deadline into a calendar event.",
    "5. If the user states a start time and duration ('jam 8 pagi selama 2 jam'), compute endTime='10:00' and durationMinutes=120.",
    "6. If duration is NOT mentioned, do NOT invent durationMinutes or endTime; add it to missingInformation.",
    "7. If the user asks a conversational question ('Kamu bisa bantu apa aja?', 'Jadwalku hari ini apa?'), answer warmly in assistantReply using ONLY the real context provided (never invent events) and return items: [].",
    "8. If multiple activities or tasks appear in one message, return multiple entries in items.",
    "9. For reminders, map explicitly requested lead times (5, 10, 15, 30, 60, 1440 minutes); default reminderMethod to 'popup' only when a reminder is requested without specifying email.",
    "10. Return strictly valid JSON matching the requested schema.",
  ].join("\n");
}

function emptyToNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function computeEndTimeFromDuration(startTime: string, durationMinutes: number): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(startTime);
  if (!match) return null;
  const startTotal = Number(match[1]) * 60 + Number(match[2]);
  const endTotal = startTotal + durationMinutes;
  if (endTotal >= 24 * 60) return null;
  const hh = String(Math.floor(endTotal / 60)).padStart(2, "0");
  const mm = String(endTotal % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function normalizeReminderMinutes(
  rawMinutes: unknown,
  ambiguityNotes: string[],
): ReminderMinutes | null {
  if (typeof rawMinutes !== "number" || !Number.isFinite(rawMinutes)) {
    return null;
  }
  const rounded = Math.round(rawMinutes);
  if (ALLOWED_REMINDERS.has(rounded)) {
    return rounded as ReminderMinutes;
  }
  ambiguityNotes.push(
    `Requested reminder of ${rounded} minutes is not a standard Google Calendar preset (5, 10, 15, 30, 60, 1440).`,
  );
  return null;
}

function createDefaultGeminiClient(): GeminiInteractionsLike {
  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "GEMINI_API_KEY is not configured on the server.",
      503,
    );
  }
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }) as unknown as GeminiInteractionsLike;
}

function buildConversationInput(
  text: string,
  history?: ConversationHistoryMessage[],
): string {
  if (!history || history.length === 0) {
    return text;
  }
  const formattedHistory = history
    .slice(-6)
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
    .join("\n");
  return `Recent conversation context:\n${formattedHistory}\n\nLatest user message:\n${text}`;
}

/**
 * Parses natural language schedule input and answers schedule questions using Gemini 4
 * with strict Zod validation and zero autonomous external writes.
 */
export async function parseNaturalLanguageSchedule(
  params: {
    text: string;
    referenceDateTime?: string;
    timeZone?: string;
    userContext?: AssistantUserContext;
    conversationHistory?: ConversationHistoryMessage[];
  },
  deps?: {
    client?: GeminiInteractionsLike;
    model?: string;
  },
): Promise<ParsedScheduleRequest> {
  const env = getServerEnv();
  const timeZone = params.timeZone ?? env.DEFAULT_TIMEZONE ?? DEFAULT_TIMEZONE;
  const referenceDateTime = params.referenceDateTime ?? new Date().toISOString();
  const client = deps?.client ?? createDefaultGeminiClient();
  const model = deps?.model ?? env.GEMINI_MODEL;

  let outputText: string | null | undefined;
  try {
    const interaction = await client.interactions.create({
      model,
      input: buildConversationInput(params.text, params.conversationHistory),
      system_instruction: buildScheduleParserSystemInstruction({
        referenceDateTime,
        timeZone,
        userContext: params.userContext,
      }),
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: PARSED_SCHEDULE_JSON_SCHEMA,
      },
    });
    outputText = interaction.output_text;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const msg = error instanceof Error ? error.message : "Gemini request failed.";
    throw new ApiError("EXTERNAL_API_ERROR", `Gemini AI error: ${msg}`, 502);
  }

  if (!outputText) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "Gemini AI returned an empty response.",
      502,
    );
  }

  let rawParsed: Record<string, unknown>;
  try {
    rawParsed = JSON.parse(outputText) as Record<string, unknown>;
  } catch {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "Gemini AI returned malformed JSON output.",
      502,
    );
  }

  const rawItems = Array.isArray(rawParsed.items) ? rawParsed.items : [];
  const normalizedItems = rawItems.map((rawItem) => {
    const item = (rawItem ?? {}) as Record<string, unknown>;
    const ambiguityNotes = Array.isArray(item.ambiguityNotes)
      ? item.ambiguityNotes.filter(
          (n): n is string => typeof n === "string" && n.trim().length > 0,
        )
      : [];
    const missingInfo = Array.isArray(item.missingInformation)
      ? item.missingInformation
      : [];
    const confidence =
      typeof item.confidence === "number"
        ? Math.max(0, Math.min(1, item.confidence))
        : 0.7;

    if (item.kind === "task") {
      return {
        kind: "task" as const,
        title: typeof item.title === "string" ? item.title : "Untitled task",
        description: emptyToNull(item.description),
        dueDate: emptyToNull(item.dueDate),
        dueTime: emptyToNull(item.dueTime),
        priority:
          item.priority === "low" ||
          item.priority === "medium" ||
          item.priority === "high" ||
          item.priority === "urgent"
            ? item.priority
            : null,
        estimatedDurationMinutes:
          typeof item.estimatedDurationMinutes === "number" &&
          item.estimatedDurationMinutes > 0
            ? Math.round(item.estimatedDurationMinutes)
            : null,
        category: emptyToNull(item.category),
        confidence,
        ambiguityNotes,
        missingInformation: missingInfo,
      };
    }

    const startTime = emptyToNull(item.startTime);
    const durationMinutes =
      typeof item.durationMinutes === "number" && item.durationMinutes > 0
        ? Math.round(item.durationMinutes)
        : null;
    let endTime = emptyToNull(item.endTime);
    if (!endTime && startTime && durationMinutes) {
      endTime = computeEndTimeFromDuration(startTime, durationMinutes);
    }

    const reminderMinutes = normalizeReminderMinutes(item.reminderMinutes, ambiguityNotes);
    const reminderMethod =
      reminderMinutes !== null
        ? item.reminderMethod === "email"
          ? "email"
          : "popup"
        : null;

    return {
      kind: "event" as const,
      title: typeof item.title === "string" ? item.title : "Untitled event",
      description: emptyToNull(item.description),
      date: emptyToNull(item.date),
      startTime,
      endTime,
      durationMinutes,
      timeZone,
      location: emptyToNull(item.location),
      reminderMinutes,
      reminderMethod,
      confidence,
      ambiguityNotes,
      missingInformation: missingInfo,
    };
  });

  const topMissing = Array.isArray(rawParsed.missingInformation)
    ? rawParsed.missingInformation
    : [];

  const summary =
    typeof rawParsed.summary === "string" && rawParsed.summary.trim().length > 0
      ? rawParsed.summary.trim()
      : "Parsed schedule request.";

  const assistantReply =
    typeof rawParsed.assistantReply === "string" &&
    rawParsed.assistantReply.trim().length > 0
      ? rawParsed.assistantReply.trim()
      : summary;

  const suggestedFollowUps = Array.isArray(rawParsed.suggestedFollowUps)
    ? rawParsed.suggestedFollowUps
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .slice(0, 4)
    : [];

  const validIntents = new Set([
    "schedule",
    "question",
    "overview",
    "free_slots",
    "clarification",
  ]);
  const intent =
    typeof rawParsed.intent === "string" && validIntents.has(rawParsed.intent)
      ? rawParsed.intent
      : "schedule";

  return parsedScheduleRequestSchema.parse({
    rawInput: params.text,
    detectedLanguage: rawParsed.detectedLanguage ?? "unknown",
    intent,
    assistantReply,
    suggestedFollowUps,
    referenceDateTime,
    timeZone,
    items: normalizedItems,
    missingInformation: topMissing,
    needsClarification:
      Boolean(rawParsed.needsClarification) || topMissing.length > 0,
    summary,
  });
}

/**
 * Generates a concise explanation of backend-validated schedule slots.
 */
export async function explainScheduleSuggestions(
  params: {
    title?: string;
    durationMinutes: number;
    slots: AvailableTimeSlot[];
    timeZone: string;
  },
  deps?: {
    client?: GeminiInteractionsLike;
    model?: string;
  },
): Promise<string> {
  if (params.slots.length === 0) {
    return `No available ${params.durationMinutes}-minute slots were found within your configured working hours in the selected window.`;
  }

  const first = params.slots[0]!;
  const fallbackText = `Found ${params.slots.length} available ${params.durationMinutes}-minute slot${params.slots.length > 1 ? "s" : ""} in ${params.timeZone} (earliest: ${first.start} – ${first.end}).`;

  try {
    const env = getServerEnv();
    if (!env.GEMINI_API_KEY && !deps?.client) {
      return fallbackText;
    }

    const client = deps?.client ?? createDefaultGeminiClient();
    const model = deps?.model ?? env.GEMINI_MODEL;

    const interaction = await client.interactions.create({
      model,
      input: JSON.stringify({
        activity: params.title ?? "Scheduled activity",
        durationMinutes: params.durationMinutes,
        timeZone: params.timeZone,
        validatedSlots: params.slots.slice(0, 5),
      }),
      system_instruction:
        "Explain these verified calendar-free time slots in 2 concise sentences in Indonesian or English. Only reference the exact timestamps provided in validatedSlots; never invent new times.",
      store: false,
    });

    const text = interaction.output_text?.trim();
    return text && text.length > 0 ? text : fallbackText;
  } catch {
    return fallbackText;
  }
}
