import { getRealtimeDb } from "@/lib/firebase/admin";
import type { ReminderMethod, ReminderMinutes } from "@/lib/schemas";
import type { ConflictDetectionResult } from "@/lib/scheduling/engine";

export interface PersistedEventDraft {
  draftKey: string;
  title: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  location: string;
  reminderMinutes: ReminderMinutes | "";
  reminderMethod: ReminderMethod;
  confidence: number;
  conflict: ConflictDetectionResult | null;
  saved: boolean;
  htmlLink: string | null;
}

export interface PersistedTaskDraft {
  draftKey: string;
  title: string;
  description: string;
  dueDate: string;
  dueTime: string;
  priority: "low" | "medium" | "high" | "urgent";
  estimatedDurationMinutes: string;
  category: string;
  confidence: number;
  saved: boolean;
}

export interface PersistedChatTurn {
  id: string;
  createdAt: number;
  userText: string;
  assistantReply: string;
  summary: string;
  intent: string;
  detectedLanguage: string;
  timeZone: string;
  needsClarification: boolean;
  missingInformation: Array<{
    field: string;
    reason: string;
    clarificationQuestion: string;
  }>;
  suggestedFollowUps: string[];
  events: PersistedEventDraft[];
  tasks: PersistedTaskDraft[];
}

export interface RealtimeSyncSignal {
  aiStatus?: "idle" | "thinking";
  aiStage?: string;
  calendarUpdatedAt?: number;
  tasksUpdatedAt?: number;
  chatUpdatedAt?: number;
  updatedAt?: number;
}

/**
 * Recursively converts undefined fields to null so Firebase RTDB accepts writes cleanly.
 */
export function sanitizeForRtdb<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Publishes lightweight non-secret realtime signals under users/{userId}/sync.
 * Never throws so core API flows remain resilient if RTDB is unavailable.
 */
export async function publishRealtimeSignal(
  userId: string,
  patch: RealtimeSyncSignal,
): Promise<void> {
  try {
    const db = getRealtimeDb();
    if (!db) return;
    await db
      .ref(`users/${userId}/sync`)
      .update(sanitizeForRtdb({ ...patch, updatedAt: Date.now() }));
  } catch {
    // Best-effort realtime signal
  }
}

/**
 * Persists a parsed schedule chat turn in Firebase RTDB for cross-reload & WebSocket sync.
 */
export async function saveChatTurn(
  userId: string,
  turn: PersistedChatTurn,
): Promise<void> {
  try {
    const db = getRealtimeDb();
    if (!db) return;
    await db
      .ref(`users/${userId}/chat/turns/${turn.id}`)
      .set(sanitizeForRtdb(turn));
    await publishRealtimeSignal(userId, { chatUpdatedAt: Date.now() });
  } catch {
    // Best-effort persistence
  }
}

/**
 * Updates a saved/synced event or task draft inside a persisted chat turn.
 */
export async function updatePersistedChatTurnItem(
  userId: string,
  turnId: string,
  params: {
    kind: "event" | "task";
    draftKey: string;
    saved: boolean;
    htmlLink?: string | null;
  },
): Promise<void> {
  try {
    const db = getRealtimeDb();
    if (!db) return;
    const ref = db.ref(`users/${userId}/chat/turns/${turnId}`);
    const snap = await ref.get();
    if (!snap.exists()) return;

    const turn = snap.val() as Partial<PersistedChatTurn>;
    if (params.kind === "event" && Array.isArray(turn.events)) {
      const nextEvents = turn.events.map((evt) =>
        evt.draftKey === params.draftKey
          ? {
              ...evt,
              saved: params.saved,
              htmlLink: params.htmlLink ?? evt.htmlLink ?? null,
            }
          : evt,
      );
      await ref.child("events").set(sanitizeForRtdb(nextEvents));
    } else if (params.kind === "task" && Array.isArray(turn.tasks)) {
      const nextTasks = turn.tasks.map((tsk) =>
        tsk.draftKey === params.draftKey ? { ...tsk, saved: params.saved } : tsk,
      );
      await ref.child("tasks").set(sanitizeForRtdb(nextTasks));
    }
    await publishRealtimeSignal(userId, { chatUpdatedAt: Date.now() });
  } catch {
    // Best-effort update
  }
}

/**
 * Lists recent persisted chat turns ordered chronologically.
 */
export async function listChatTurns(
  userId: string,
  limit: number = 30,
): Promise<PersistedChatTurn[]> {
  try {
    const db = getRealtimeDb();
    if (!db) return [];
    const snap = await db
      .ref(`users/${userId}/chat/turns`)
      .orderByChild("createdAt")
      .limitToLast(limit)
      .get();

    if (!snap.exists()) return [];

    const raw = snap.val() as Record<string, Partial<PersistedChatTurn>>;
    return Object.values(raw)
      .filter((t): t is Partial<PersistedChatTurn> & { id: string } => Boolean(t?.id))
      .map((t) => ({
        id: t.id,
        createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
        userText: t.userText ?? "",
        assistantReply: t.assistantReply ?? t.summary ?? "",
        summary: t.summary ?? "",
        intent: t.intent ?? "schedule",
        detectedLanguage: t.detectedLanguage ?? "id",
        timeZone: t.timeZone ?? "Asia/Jakarta",
        needsClarification: Boolean(t.needsClarification),
        missingInformation: Array.isArray(t.missingInformation)
          ? t.missingInformation
          : [],
        suggestedFollowUps: Array.isArray(t.suggestedFollowUps)
          ? t.suggestedFollowUps
          : [],
        events: Array.isArray(t.events) ? t.events : [],
        tasks: Array.isArray(t.tasks) ? t.tasks : [],
      }))
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

/**
 * Clears all persisted chat turns for the authenticated user.
 */
export async function clearChatTurns(userId: string): Promise<void> {
  try {
    const db = getRealtimeDb();
    if (!db) return;
    await db.ref(`users/${userId}/chat/turns`).remove();
    await publishRealtimeSignal(userId, { chatUpdatedAt: Date.now() });
  } catch {
    // Best-effort cleanup
  }
}

