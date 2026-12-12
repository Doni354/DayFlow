import { apiError, apiOk, handleRouteError } from "@/lib/api/response";
import { checkRateLimit, getClientIp } from "@/lib/api/rate-limit";
import {
  parseNaturalLanguageSchedule,
  type AssistantUserContext,
} from "@/lib/ai/gemini";
import { assertSameOrigin, getSession } from "@/lib/auth/session";
import {
  publishRealtimeSignal,
  saveChatTurn,
  type PersistedChatTurn,
  type PersistedEventDraft,
  type PersistedTaskDraft,
} from "@/lib/firebase/rtdb";
import { listCalendarEvents } from "@/lib/google/calendar";
import { getGoogleIntegrationMetadata } from "@/lib/google/oauth";
import {
  DEFAULT_TIMEZONE,
  parseScheduleInputSchema,
  type CalendarEvent,
} from "@/lib/schemas";
import {
  detectConflicts,
  formatInstantInTimeZone,
  zonedLocalToUtcMs,
  type ConflictDetectionResult,
} from "@/lib/scheduling/engine";
import { getUserPreferences } from "@/lib/settings/repository";
import { listUserTasks } from "@/lib/tasks/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function computeCandidateWindow(params: {
  date: string;
  startTime: string;
  endTime: string | null;
  durationMinutes: number | null;
  timeZone: string;
}): { start: string; end: string } | null {
  const startMs = zonedLocalToUtcMs(params.date, params.startTime, params.timeZone);
  let endMs: number | null = null;

  if (params.endTime) {
    endMs = zonedLocalToUtcMs(params.date, params.endTime, params.timeZone);
    if (endMs <= startMs) {
      endMs += 24 * 60 * 60 * 1000;
    }
  } else if (params.durationMinutes && params.durationMinutes > 0) {
    endMs = startMs + params.durationMinutes * 60000;
  }

  if (!endMs || endMs <= startMs) return null;

  return {
    start: formatInstantInTimeZone(startMs, params.timeZone),
    end: formatInstantInTimeZone(endMs, params.timeZone),
  };
}

/**
 * Personalized schedule chat & natural language parser powered by Gemini 4.
 * Enriches prompts with real user calendar & task context when signed in,
 * persists turns to Firebase RTDB, and never writes to Calendar/Firestore automatically.
 */
export async function POST(request: Request) {
  let activeUserId: string | null = null;

  try {
    assertSameOrigin(request);
    const session = await getSession();
    activeUserId = session?.userId ?? null;

    if (!session) {
      const rate = checkRateLimit(`parse:${getClientIp(request)}`, 20, 60_000);
      if (!rate.allowed) {
        return apiError(
          "RATE_LIMITED",
          "Too many preview requests. Please wait a moment and try again.",
          429,
          undefined,
          { "Retry-After": String(rate.retryAfterSeconds) },
        );
      }
    }

    const body = await request.json();
    const input = parseScheduleInputSchema.parse(body);

    let timeZone = input.timeZone ?? DEFAULT_TIMEZONE;
    let userContext: AssistantUserContext | undefined;
    let calendarConnected = false;
    let upcomingEvents: CalendarEvent[] = [];

    if (session) {
      await publishRealtimeSignal(session.userId, {
        aiStatus: "thinking",
        aiStage: "Membaca agenda & tugas kamu…",
      });

      const [prefsRes, metaRes, tasksRes] = await Promise.allSettled([
        getUserPreferences(session.userId),
        getGoogleIntegrationMetadata(session.userId),
        listUserTasks(session.userId, { sortBy: "dueDate", sortOrder: "asc" }),
      ]);

      const prefs = prefsRes.status === "fulfilled" ? prefsRes.value : null;
      if (prefs && !input.timeZone) {
        timeZone = prefs.timeZone;
      }

      if (metaRes.status === "fulfilled" && metaRes.value.status === "connected") {
        calendarConnected = true;
        try {
          const now = new Date();
          const startOfToday = new Date(now.getTime() - 12 * 3600 * 1000);
          const next7Days = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
          upcomingEvents = await listCalendarEvents(
            session.userId,
            {
              calendarId: "primary",
              timeMin: startOfToday.toISOString(),
              timeMax: next7Days.toISOString(),
            },
            timeZone,
          );
        } catch {
          upcomingEvents = [];
        }
      }

      const activeTasks =
        tasksRes.status === "fulfilled"
          ? tasksRes.value
              .filter((t) => t.status !== "completed" && t.status !== "archived")
              .map((t) => ({
                title: t.title,
                dueDate: t.dueDate,
                priority: t.priority,
                status: t.status,
              }))
          : [];

      userContext = {
        userName: session.name,
        workingHours: prefs?.workingHours,
        upcomingEvents: upcomingEvents.map((e) => ({
          summary: e.summary,
          start: e.allDay ? e.startDate : e.start,
          end: e.allDay ? e.endDate : e.end,
          allDay: e.allDay,
        })),
        activeTasks,
      };
    }

    const parsed = await parseNaturalLanguageSchedule({
      text: input.text,
      timeZone,
      userContext,
      conversationHistory: input.conversationHistory,
    });

    const candidateWindows = parsed.items.map((item) => {
      if (item.kind !== "event" || !item.date || !item.startTime) return null;
      return computeCandidateWindow({
        date: item.date,
        startTime: item.startTime,
        endTime: item.endTime,
        durationMinutes: item.durationMinutes,
        timeZone: item.timeZone,
      });
    });

    const validWindows = candidateWindows.filter(
      (w): w is { start: string; end: string } => w !== null,
    );

    let conflictEvents: CalendarEvent[] = upcomingEvents;
    let calendarChecked = calendarConnected;

    if (session && calendarConnected && validWindows.length > 0) {
      await publishRealtimeSignal(session.userId, {
        aiStatus: "thinking",
        aiStage: "Mengecek bentrok di Google Calendar…",
      });

      try {
        const minMs = Math.min(...validWindows.map((w) => Date.parse(w.start)));
        const maxMs = Math.max(...validWindows.map((w) => Date.parse(w.end)));
        const timeMin = new Date(minMs - 24 * 3600 * 1000).toISOString();
        const timeMax = new Date(maxMs + 24 * 3600 * 1000).toISOString();
        conflictEvents = await listCalendarEvents(
          session.userId,
          { calendarId: "primary", timeMin, timeMax },
          timeZone,
        );
        calendarChecked = true;
      } catch {
        calendarChecked = upcomingEvents.length > 0;
      }
    }

    const conflictsByIndex: Array<ConflictDetectionResult | null> = candidateWindows.map(
      (win) => {
        if (!win || !calendarChecked) return null;
        return detectConflicts({ ...win, timeZone }, conflictEvents);
      },
    );

    const turnId = `turn-${Date.now()}`;
    const persistedEvents: PersistedEventDraft[] = [];
    const persistedTasks: PersistedTaskDraft[] = [];

    parsed.items.forEach((item, idx) => {
      if (item.kind === "event") {
        persistedEvents.push({
          draftKey: `${turnId}-evt-${idx}`,
          title: item.title,
          description: item.description ?? "",
          date: item.date ?? "",
          startTime: item.startTime ?? "",
          endTime: item.endTime ?? "",
          timeZone: item.timeZone ?? timeZone,
          location: item.location ?? "",
          reminderMinutes: item.reminderMinutes ?? "",
          reminderMethod: item.reminderMethod ?? "popup",
          confidence: item.confidence,
          conflict: conflictsByIndex[idx] ?? null,
          saved: false,
          htmlLink: null,
        });
      } else {
        persistedTasks.push({
          draftKey: `${turnId}-tsk-${idx}`,
          title: item.title,
          description: item.description ?? "",
          dueDate: item.dueDate ?? "",
          dueTime: item.dueTime ?? "",
          priority: item.priority ?? "medium",
          estimatedDurationMinutes: item.estimatedDurationMinutes
            ? String(item.estimatedDurationMinutes)
            : "",
          category: item.category ?? "",
          confidence: item.confidence,
          saved: false,
        });
      }
    });

    const turn: PersistedChatTurn = {
      id: turnId,
      createdAt: Date.now(),
      userText: input.text,
      assistantReply: parsed.assistantReply ?? parsed.summary,
      summary: parsed.summary,
      intent: parsed.intent,
      detectedLanguage: parsed.detectedLanguage,
      timeZone: parsed.timeZone,
      needsClarification: parsed.needsClarification,
      missingInformation: parsed.missingInformation,
      suggestedFollowUps: parsed.suggestedFollowUps,
      events: persistedEvents,
      tasks: persistedTasks,
    };

    if (session) {
      await saveChatTurn(session.userId, turn);
      await publishRealtimeSignal(session.userId, {
        aiStatus: "idle",
        aiStage: "",
      });
    }

    return apiOk({
      turnId,
      turn,
      parsed,
      calendarChecked,
      conflictsByIndex,
      requiresSignInToSync: !session,
    });
  } catch (error) {
    if (activeUserId) {
      await publishRealtimeSignal(activeUserId, {
        aiStatus: "idle",
        aiStage: "",
      });
    }
    return handleRouteError(error);
  }
}
