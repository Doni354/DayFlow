import { google, type calendar_v3 } from "googleapis";
import { ApiError } from "@/lib/api/response";
import {
  getAuthorizedOAuthClient,
  markGoogleIntegrationRevoked,
  recordGoogleCalendarSync,
} from "@/lib/google/oauth";
import {
  calendarEventSchema,
  DEFAULT_TIMEZONE,
  REMINDER_PRESET_MINUTES,
  type CalendarEvent,
  type CalendarQuery,
  type CreateCalendarEventInput,
  type ReminderMinutes,
  type ReminderOverride,
  type UpdateCalendarEventInput,
} from "@/lib/schemas";

const ALLOWED_REMINDER_MINUTES = new Set<number>(REMINDER_PRESET_MINUTES);

function normalizeReminderOverrides(
  rawOverrides: calendar_v3.Schema$EventReminder[] | undefined,
): ReminderOverride[] {
  if (!rawOverrides || rawOverrides.length === 0) return [];
  const normalized: ReminderOverride[] = [];

  for (const item of rawOverrides) {
    const method = item.method === "email" ? "email" : item.method === "popup" ? "popup" : null;
    const minutes = typeof item.minutes === "number" ? item.minutes : null;
    if (method && minutes !== null && ALLOWED_REMINDER_MINUTES.has(minutes)) {
      normalized.push({
        method,
        minutes: minutes as ReminderMinutes,
      });
    }
  }

  return normalized.slice(0, 5);
}

/**
 * Maps a raw Google Calendar v3 event resource into Dayflow's normalized CalendarEvent model.
 */
export function mapGoogleEventToCalendarEvent(
  raw: calendar_v3.Schema$Event,
  calendarId: string = "primary",
  fallbackTimeZone: string = DEFAULT_TIMEZONE,
): CalendarEvent | null {
  if (!raw.id) return null;

  const summary = raw.summary?.trim() || "(Untitled event)";
  const description = raw.description?.trim() ? raw.description.trim() : null;
  const location = raw.location?.trim() ? raw.location.trim() : null;
  const status =
    raw.status === "tentative" || raw.status === "cancelled" ? raw.status : "confirmed";
  const reminders = normalizeReminderOverrides(raw.reminders?.overrides);
  const recurrence =
    Array.isArray(raw.recurrence) && raw.recurrence.length > 0 ? raw.recurrence : null;
  const recurringEventId = raw.recurringEventId ?? null;
  const htmlLink = raw.htmlLink ?? null;
  const updatedAt = raw.updated ?? null;
  const externalRef = {
    provider: "google_calendar" as const,
    calendarId,
    eventId: raw.id,
    lastSyncedAt: new Date().toISOString(),
  };

  // All-day event
  if (raw.start?.date && raw.end?.date) {
    const parsed = calendarEventSchema.safeParse({
      id: raw.id,
      calendarId,
      allDay: true,
      summary,
      description,
      location,
      startDate: raw.start.date,
      endDate: raw.end.date,
      timeZone: raw.start.timeZone ?? fallbackTimeZone,
      reminders,
      recurrence,
      recurringEventId,
      htmlLink,
      status,
      updatedAt,
      externalRef,
    });
    return parsed.success ? parsed.data : null;
  }

  // Timed event
  if (raw.start?.dateTime && raw.end?.dateTime) {
    const parsed = calendarEventSchema.safeParse({
      id: raw.id,
      calendarId,
      allDay: false,
      summary,
      description,
      location,
      start: raw.start.dateTime,
      end: raw.end.dateTime,
      timeZone: raw.start.timeZone ?? raw.end.timeZone ?? fallbackTimeZone,
      reminders,
      recurrence,
      recurringEventId,
      htmlLink,
      status,
      updatedAt,
      externalRef,
    });
    return parsed.success ? parsed.data : null;
  }

  return null;
}

function addOneIsoDay(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + 1));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/**
 * Builds a Google Calendar API event request body from validated Dayflow input.
 */
export function buildGoogleEventRequestBody(
  input: CreateCalendarEventInput | UpdateCalendarEventInput,
): calendar_v3.Schema$Event {
  const body: calendar_v3.Schema$Event = {};

  if (input.summary !== undefined) {
    body.summary = input.summary;
  }
  if (input.description !== undefined) {
    body.description = input.description ?? undefined;
  }
  if (input.location !== undefined) {
    body.location = input.location ?? undefined;
  }

  if ("allDay" in input && input.allDay && input.startDate && input.endDate) {
    const exclusiveEnd =
      input.endDate > input.startDate ? input.endDate : addOneIsoDay(input.startDate);
    body.start = { date: input.startDate };
    body.end = { date: exclusiveEnd };
  } else {
    if (input.start !== undefined) {
      body.start = {
        dateTime: input.start,
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      };
    }
    if (input.end !== undefined) {
      body.end = {
        dateTime: input.end,
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      };
    }
  }
  if (input.reminders !== undefined) {
    if (input.reminders.length > 0) {
      body.reminders = {
        useDefault: false,
        overrides: input.reminders.map((r) => ({
          method: r.method,
          minutes: r.minutes,
        })),
      };
    } else {
      body.reminders = { useDefault: true };
    }
  }

  return body;
}

async function handleGoogleCalendarError(userId: string, error: unknown): Promise<never> {
  if (error instanceof ApiError) throw error;

  const maybe = error as {
    code?: number;
    status?: number;
    message?: string;
    response?: { status?: number; data?: { error?: { message?: string } | string } };
  };
  const status = maybe?.status ?? maybe?.response?.status ?? maybe?.code;
  const message = maybe?.message ?? "Google Calendar API request failed.";

  if (status === 401 || message.toLowerCase().includes("invalid_grant")) {
    await markGoogleIntegrationRevoked(userId);
    throw new ApiError(
      "OAUTH_REVOKED",
      "Google Calendar authorization was revoked or expired. Please reconnect your Google account.",
      401,
    );
  }

  if (status === 404) {
    throw new ApiError("NOT_FOUND", "Calendar event not found.", 404);
  }
  if (status === 429) {
    throw new ApiError(
      "RATE_LIMITED",
      "Google Calendar API rate limit reached. Please try again shortly.",
      429,
    );
  }

  throw new ApiError("EXTERNAL_API_ERROR", message, 502);
}

/**
 * Lists Google Calendar events for the authenticated user within [timeMin, timeMax].
 */
export async function listCalendarEvents(
  userId: string,
  query: CalendarQuery,
  fallbackTimeZone: string = DEFAULT_TIMEZONE,
): Promise<CalendarEvent[]> {
  const auth = await getAuthorizedOAuthClient(userId);
  const calendar = google.calendar({ version: "v3", auth });

  try {
    const response = await calendar.events.list({
      calendarId: query.calendarId,
      timeMin: query.timeMin,
      timeMax: query.timeMax,
      singleEvents: true,
      orderBy: "startTime",
      maxResults: 250,
    });

    await recordGoogleCalendarSync(userId);

    const items = response.data.items ?? [];
    const events: CalendarEvent[] = [];
    for (const item of items) {
      const mapped = mapGoogleEventToCalendarEvent(
        item,
        query.calendarId,
        fallbackTimeZone,
      );
      if (mapped) {
        events.push(mapped);
      }
    }
    return events;
  } catch (error) {
    return handleGoogleCalendarError(userId, error);
  }
}

/**
 * Creates a Google Calendar event after checking for an exact duplicate in the same slot.
 */
export async function createCalendarEvent(
  userId: string,
  input: CreateCalendarEventInput,
): Promise<CalendarEvent> {
  const auth = await getAuthorizedOAuthClient(userId);
  const calendar = google.calendar({ version: "v3", auth });

  try {
    // Prevent accidental duplicate creation for identical summary & exact window
    const targetSummary = input.summary.trim().toLowerCase();
    const queryMin =
      input.allDay && input.startDate
        ? `${input.startDate}T00:00:00Z`
        : input.start!;
    const queryMax =
      input.allDay && input.endDate
        ? `${addOneIsoDay(input.endDate)}T00:00:00Z`
        : input.end!;

    const existingList = await calendar.events.list({
      calendarId: input.calendarId,
      timeMin: queryMin,
      timeMax: queryMax,
      singleEvents: true,
      maxResults: 20,
    });

    const duplicate = (existingList.data.items ?? []).find((item) => {
      if (item.status === "cancelled") return false;
      const sameTitle = (item.summary ?? "").trim().toLowerCase() === targetSummary;
      if (!sameTitle) return false;
      if (input.allDay && input.startDate) {
        return item.start?.date === input.startDate;
      }
      const targetStartMs = Date.parse(input.start!);
      const targetEndMs = Date.parse(input.end!);
      const itemStart = item.start?.dateTime ? Date.parse(item.start.dateTime) : NaN;
      const itemEnd = item.end?.dateTime ? Date.parse(item.end.dateTime) : NaN;
      return itemStart === targetStartMs && itemEnd === targetEndMs;
    });

    if (duplicate) {
      throw new ApiError(
        "CONFLICT",
        `An identical event "${input.summary}" already exists at that exact time.`,
        409,
      );
    }

    const inserted = await calendar.events.insert({
      calendarId: input.calendarId,
      requestBody: buildGoogleEventRequestBody(input),
    });

    await recordGoogleCalendarSync(userId);

    const mapped = mapGoogleEventToCalendarEvent(
      inserted.data,
      input.calendarId,
      input.timeZone,
    );
    if (!mapped) {
      throw new ApiError(
        "EXTERNAL_API_ERROR",
        "Google Calendar returned an unexpected event structure.",
        502,
      );
    }
    return mapped;
  } catch (error) {
    return handleGoogleCalendarError(userId, error);
  }
}

/**
 * Updates an existing Google Calendar event using PATCH semantics.
 */
export async function updateCalendarEvent(
  userId: string,
  eventId: string,
  input: UpdateCalendarEventInput,
): Promise<CalendarEvent> {
  const auth = await getAuthorizedOAuthClient(userId);
  const calendar = google.calendar({ version: "v3", auth });
  const calendarId = input.calendarId ?? "primary";

  try {
    const patched = await calendar.events.patch({
      calendarId,
      eventId,
      requestBody: buildGoogleEventRequestBody(input),
    });

    await recordGoogleCalendarSync(userId);

    const mapped = mapGoogleEventToCalendarEvent(
      patched.data,
      calendarId,
      input.timeZone ?? DEFAULT_TIMEZONE,
    );
    if (!mapped) {
      throw new ApiError(
        "EXTERNAL_API_ERROR",
        "Google Calendar returned an unexpected event structure.",
        502,
      );
    }
    return mapped;
  } catch (error) {
    return handleGoogleCalendarError(userId, error);
  }
}

/**
 * Deletes a Google Calendar event.
 */
export async function deleteCalendarEvent(
  userId: string,
  eventId: string,
  calendarId: string = "primary",
): Promise<void> {
  const auth = await getAuthorizedOAuthClient(userId);
  const calendar = google.calendar({ version: "v3", auth });

  try {
    await calendar.events.delete({
      calendarId,
      eventId,
    });
    await recordGoogleCalendarSync(userId);
  } catch (error) {
    return handleGoogleCalendarError(userId, error);
  }
}

