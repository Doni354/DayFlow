"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowUp,
  CalendarCheck2,
  CalendarPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  HelpCircle,
  LogIn,
  PanelRightOpen,
  Radio,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useSession } from "@/components/layout/session-context";
import {
  addDaysIso,
  getTodayIsoInTimeZone,
  ScheduleTimeline,
  type TimelineDraftEvent,
} from "@/components/planner/schedule-timeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import {
  apiFetch,
  type CalendarEventsResponseData,
  type ChatHistoryResponseData,
  type FirebaseTokenResponseData,
  type ParseScheduleResponseData,
  type SuggestScheduleResponseData,
  type TasksResponseData,
} from "@/lib/client/api";
import { subscribeToUserRealtime } from "@/lib/firebase/client";
import type {
  PersistedChatTurn,
  PersistedEventDraft,
  PersistedTaskDraft,
} from "@/lib/firebase/rtdb";
import {
  DEFAULT_TIMEZONE,
  REMINDER_PRESET_MINUTES,
  type CalendarEvent,
  type ReminderMinutes,
  type Task,
} from "@/lib/schemas";
import type { AvailableTimeSlot, DeadlineAnalysis } from "@/lib/scheduling/engine";
import { cn } from "@/lib/utils";

const CAPABILITY_STARTERS = [
  {
    title: "Jadwalkan dari chat",
    description: "Buat event + pengingat & cek bentrok otomatis",
    prompt:
      "Besok jam 8 pagi meeting dengan klien selama 2 jam, ingatkan 30 menit sebelumnya.",
    icon: CalendarPlus,
  },
  {
    title: "Catat deadline & tugas",
    description: "Pisahkan deadline dari event kalender",
    prompt: "Jumat ada deadline laporan praktikum.",
    icon: CheckSquare,
  },
  {
    title: "Ringkas agenda saya",
    description: "Tanya jadwal hari ini & prioritas minggu ini",
    prompt: "Jadwalku hari ini dan beberapa hari ke depan apa aja? Apa yang perlu diprioritaskan?",
    icon: Sparkles,
  },
  {
    title: "Cari waktu kosong",
    description: "Rencanakan blok fokus sesuai jam kerja",
    prompt: "Besok sore kerjakan laporan selama 2 jam, jangan bentrok dengan jadwal yang sudah ada.",
    icon: Clock,
  },
] as const;

function toLocalOffsetIso(dateStr: string, timeStr: string): string {
  const local = new Date(`${dateStr}T${timeStr}:00`);
  const offsetMin = -local.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${dateStr}T${timeStr}:00${sign}${hh}:${mm}`;
}

export function ScheduleStudio() {
  const searchParams = useSearchParams();
  const { session } = useSession();

  const [timeZone] = useState(DEFAULT_TIMEZONE);
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getTodayIsoInTimeZone(DEFAULT_TIMEZONE),
  );
  const [rightTab, setRightTab] = useState<"timeline" | "tasks">("timeline");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Chat state + optimistic pending loader
  const [turns, setTurns] = useState<PersistedChatTurn[]>([]);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [thinkingStage, setThinkingStage] = useState<string>(
    "Membaca pesan & konteks jadwal kamu…",
  );
  const [inputText, setInputText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [syncingKey, setSyncingKey] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [signInPromptOpen, setSignInPromptOpen] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  // Synced Google Calendar (7-day window) & Firestore Tasks
  const [syncedEvents, setSyncedEvents] = useState<CalendarEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [syncedTasks, setSyncedTasks] = useState<Task[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineAnalysis | null>(null);

  // Find Free Slots modal
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [slotTitle, setSlotTitle] = useState("Fokus kerja");
  const [slotDuration, setSlotDuration] = useState(120);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestScheduleResponseData | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const initialPromptHandledRef = useRef(false);
  const lastCalSignalRef = useRef<number>(0);
  const lastTaskSignalRef = useRef<number>(0);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      chatScrollRef.current?.scrollTo({
        top: chatScrollRef.current.scrollHeight,
        behavior: "smooth",
      });
    });
  }, []);

  // Load 7-day calendar window around selectedDate so week strip dots & timeline stay accurate
  const loadSyncedCalendarWindow = useCallback(
    async (dateStr: string) => {
      if (!session?.authenticated || !session.calendarConnected) {
        setSyncedEvents([]);
        return;
      }

      setLoadingEvents(true);
      try {
        const minIso = toLocalOffsetIso(addDaysIso(dateStr, -6), "00:00");
        const maxIso = toLocalOffsetIso(addDaysIso(dateStr, 8), "00:00");
        const data = await apiFetch<CalendarEventsResponseData>(
          `/api/calendar/events?timeMin=${encodeURIComponent(minIso)}&timeMax=${encodeURIComponent(maxIso)}`,
        );
        setSyncedEvents(data.events);
      } catch {
        // Keep UI non-blocking on transient network issues
      } finally {
        setLoadingEvents(false);
      }
    },
    [session?.authenticated, session?.calendarConnected],
  );

  const loadSyncedTasks = useCallback(async () => {
    if (!session?.authenticated) {
      setSyncedTasks([]);
      setDeadlines(null);
      return;
    }

    try {
      const data = await apiFetch<TasksResponseData>(
        "/api/tasks?sortBy=dueDate&sortOrder=asc",
      );
      setSyncedTasks(data.tasks);
      setDeadlines(data.deadlines);
    } catch {
      // Ignore background task refresh error
    }
  }, [session?.authenticated]);

  useEffect(() => {
    void loadSyncedCalendarWindow(selectedDate);
  }, [loadSyncedCalendarWindow, selectedDate]);

  useEffect(() => {
    void loadSyncedTasks();
  }, [loadSyncedTasks]);

  // Load persisted RTDB chat history + connect Firebase RTDB WebSocket when authenticated
  useEffect(() => {
    if (!session?.authenticated) {
      setRealtimeConnected(false);
      return;
    }

    let cancelled = false;
    let unsubscribeRtdb: (() => void) | null = null;

    async function initRealtimeAndHistory() {
      try {
        const historyData = await apiFetch<ChatHistoryResponseData>("/api/chat/history");
        if (!cancelled && historyData.turns.length > 0) {
          setTurns((prev) => (prev.length === 0 ? historyData.turns : prev));
        }
      } catch {
        // Non-fatal if RTDB history is empty or unavailable
      }

      try {
        const tokenData = await apiFetch<FirebaseTokenResponseData>(
          "/api/auth/firebase-token",
        );
        if (cancelled || !tokenData.customToken || !tokenData.databaseUrl) {
          return;
        }

        unsubscribeRtdb = await subscribeToUserRealtime({
          customToken: tokenData.customToken,
          uid: tokenData.uid,
          databaseUrl: tokenData.databaseUrl,
          firebaseConfig: tokenData.firebaseConfig,
          onConnectionChange: (connected) => {
            if (!cancelled) setRealtimeConnected(connected);
          },
          onChatTurns: (remoteTurns) => {
            if (!cancelled) {
              setTurns(remoteTurns);
            }
          },
          onSyncSignal: (signal) => {
            if (cancelled) return;
            if (signal.aiStatus === "thinking" && signal.aiStage) {
              setThinkingStage(signal.aiStage);
            }
            if (
              typeof signal.calendarUpdatedAt === "number" &&
              signal.calendarUpdatedAt > lastCalSignalRef.current
            ) {
              lastCalSignalRef.current = signal.calendarUpdatedAt;
              void loadSyncedCalendarWindow(selectedDate);
            }
            if (
              typeof signal.tasksUpdatedAt === "number" &&
              signal.tasksUpdatedAt > lastTaskSignalRef.current
            ) {
              lastTaskSignalRef.current = signal.tasksUpdatedAt;
              void loadSyncedTasks();
            }
          },
        });
      } catch {
        if (!cancelled) setRealtimeConnected(false);
      }
    }

    void initRealtimeAndHistory();

    return () => {
      cancelled = true;
      unsubscribeRtdb?.();
    };
  }, [session?.authenticated, loadSyncedCalendarWindow, loadSyncedTasks, selectedDate]);

  // Progressive local thinking step text while awaiting Gemini response
  useEffect(() => {
    if (!parsing) return;
    setThinkingStage("Membaca pesan & konteks jadwal kamu…");
    const timer = setTimeout(() => {
      setThinkingStage((prev) =>
        prev === "Membaca pesan & konteks jadwal kamu…"
          ? "Menyusun preview jadwal & cek bentrok Google Calendar…"
          : prev,
      );
    }, 1100);
    return () => clearTimeout(timer);
  }, [parsing]);

  const submitPromptText = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || parsing) return;

      // Instant optimistic UX: show user bubble & loader immediately
      setPendingUserText(trimmed);
      setInputText("");
      setParsing(true);
      setErrorBanner(null);
      setSyncNotice(null);
      scrollToBottom();

      const recentHistory = turns.slice(-3).flatMap((t) => [
        { role: "user" as const, text: t.userText.slice(0, 400) },
        { role: "assistant" as const, text: (t.assistantReply || t.summary).slice(0, 400) },
      ]);

      try {
        const data = await apiFetch<ParseScheduleResponseData>("/api/ai/parse-schedule", {
          method: "POST",
          body: JSON.stringify({
            text: trimmed,
            timeZone,
            conversationHistory: recentHistory,
          }),
        });

        setTurns((prev) => {
          const exists = prev.some((t) => t.id === data.turn.id);
          return exists ? prev : [...prev, data.turn];
        });

        const firstDatedEvent = data.turn.events.find((e) => e.date);
        if (firstDatedEvent?.date) {
          setSelectedDate(firstDatedEvent.date);
          setRightTab("timeline");
          setSidebarOpen(true);
        } else if (data.turn.tasks.length > 0 && data.turn.events.length === 0) {
          setRightTab("tasks");
          setSidebarOpen(true);
        }

        scrollToBottom();
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Gagal memproses pesan jadwal.",
        );
        setInputText(trimmed);
      } finally {
        setPendingUserText(null);
        setParsing(false);
      }
    },
    [parsing, timeZone, turns, scrollToBottom],
  );

  useEffect(() => {
    const initial = searchParams.get("prompt");
    if (initial && !initialPromptHandledRef.current) {
      initialPromptHandledRef.current = true;
      setInputText(initial);
    }
  }, [searchParams]);

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void submitPromptText(inputText);
  }

  function updateEventDraft(
    turnId: string,
    draftKey: string,
    patch: Partial<PersistedEventDraft>,
  ) {
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id !== turnId
          ? turn
          : {
              ...turn,
              events: turn.events.map((evt) =>
                evt.draftKey === draftKey ? { ...evt, ...patch } : evt,
              ),
            },
      ),
    );
  }

  function updateTaskDraft(
    turnId: string,
    draftKey: string,
    patch: Partial<PersistedTaskDraft>,
  ) {
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id !== turnId
          ? turn
          : {
              ...turn,
              tasks: turn.tasks.map((tsk) =>
                tsk.draftKey === draftKey ? { ...tsk, ...patch } : tsk,
              ),
            },
      ),
    );
  }

  async function syncEventDraft(turnId: string, draft: PersistedEventDraft) {
    if (!session?.authenticated || !session.calendarConnected) {
      setSignInPromptOpen(true);
      return;
    }

    if (!draft.title.trim() || !draft.date || !draft.startTime || !draft.endTime) {
      setErrorBanner(
        "Lengkapi judul, tanggal, jam mulai, dan jam selesai sebelum sinkronisasi ke Google Calendar.",
      );
      return;
    }

    setSyncingKey(draft.draftKey);
    setErrorBanner(null);
    setSyncNotice(null);
    try {
      const resp = await apiFetch<{ event: CalendarEvent }>("/api/calendar/events", {
        method: "POST",
        body: JSON.stringify({
          calendarId: "primary",
          summary: draft.title.trim(),
          description: draft.description.trim() || null,
          location: draft.location.trim() || null,
          start: toLocalOffsetIso(draft.date, draft.startTime),
          end: toLocalOffsetIso(draft.date, draft.endTime),
          timeZone: draft.timeZone || timeZone,
          reminders: draft.reminderMinutes
            ? [{ method: draft.reminderMethod, minutes: draft.reminderMinutes }]
            : [],
        }),
      });

      updateEventDraft(turnId, draft.draftKey, {
        saved: true,
        htmlLink: resp.event.htmlLink,
      });

      void apiFetch(`/api/chat/history/${encodeURIComponent(turnId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          kind: "event",
          draftKey: draft.draftKey,
          saved: true,
          htmlLink: resp.event.htmlLink,
        }),
      }).catch(() => {});

      setSyncNotice(`"${draft.title}" berhasil disinkronkan ke Google Calendar.`);
      setSelectedDate(draft.date);
      await loadSyncedCalendarWindow(draft.date);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Gagal sinkronisasi ke Google Calendar.",
      );
    } finally {
      setSyncingKey(null);
    }
  }

  async function syncAllEventsInTurn(turn: PersistedChatTurn) {
    if (!session?.authenticated || !session.calendarConnected) {
      setSignInPromptOpen(true);
      return;
    }
    for (const evt of turn.events) {
      if (!evt.saved && evt.date && evt.startTime && evt.endTime) {
        await syncEventDraft(turn.id, evt);
      }
    }
  }

  async function saveTaskDraft(turnId: string, draft: PersistedTaskDraft) {
    if (!session?.authenticated) {
      setSignInPromptOpen(true);
      return;
    }

    if (!draft.title.trim()) {
      setErrorBanner("Judul task wajib diisi.");
      return;
    }

    setSyncingKey(draft.draftKey);
    setErrorBanner(null);
    setSyncNotice(null);
    try {
      const dueDate = draft.dueDate
        ? toLocalOffsetIso(draft.dueDate, draft.dueTime || "23:59")
        : null;

      await apiFetch("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: draft.title.trim(),
          description: draft.description.trim() || null,
          priority: draft.priority,
          status: "todo",
          dueDate,
          estimatedDurationMinutes: draft.estimatedDurationMinutes
            ? Number(draft.estimatedDurationMinutes)
            : null,
          category: draft.category.trim() || null,
        }),
      });

      let syncedDeadlineToCalendar = false;
      if (draft.dueDate && session.calendarConnected) {
        try {
          if (draft.dueTime) {
            const startIso = toLocalOffsetIso(draft.dueDate, draft.dueTime);
            const endMs = Date.parse(startIso) + 30 * 60000;
            const endDate = new Date(endMs);
            const pad = (n: number) => String(n).padStart(2, "0");
            const endTimeStr = `${pad(endDate.getHours())}:${pad(endDate.getMinutes())}`;
            const endDateStr = `${endDate.getFullYear()}-${pad(endDate.getMonth() + 1)}-${pad(endDate.getDate())}`;
            await apiFetch("/api/calendar/events", {
              method: "POST",
              body: JSON.stringify({
                calendarId: "primary",
                allDay: false,
                summary: `[Deadline] ${draft.title.trim()}`,
                description: draft.description.trim() || `Deadline task (${draft.priority}) dari Dayflow.`,
                start: startIso,
                end: toLocalOffsetIso(endDateStr, endTimeStr),
                timeZone,
                reminders: [{ method: "popup", minutes: 60 }],
              }),
            });
          } else {
            await apiFetch("/api/calendar/events", {
              method: "POST",
              body: JSON.stringify({
                calendarId: "primary",
                allDay: true,
                summary: `[Deadline] ${draft.title.trim()}`,
                description: draft.description.trim() || `Deadline task (${draft.priority}) dari Dayflow.`,
                startDate: draft.dueDate,
                endDate: addDaysIso(draft.dueDate, 1),
                timeZone,
                reminders: [{ method: "popup", minutes: 1440 }],
              }),
            });
          }
          syncedDeadlineToCalendar = true;
        } catch {
          // Task is already saved in Firestore; keep non-blocking if calendar duplicate/error occurs
        }
      }

      updateTaskDraft(turnId, draft.draftKey, { saved: true });
      void apiFetch(`/api/chat/history/${encodeURIComponent(turnId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          kind: "task",
          draftKey: draft.draftKey,
          saved: true,
        }),
      }).catch(() => {});

      setSyncNotice(
        syncedDeadlineToCalendar
          ? `Task "${draft.title}" tersimpan dan deadline disinkronkan ke Google Calendar.`
          : `Task "${draft.title}" tersimpan di Dayflow.`,
      );
      await loadSyncedTasks();
      if (syncedDeadlineToCalendar && draft.dueDate) {
        setSelectedDate(draft.dueDate);
        await loadSyncedCalendarWindow(draft.dueDate);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Gagal menyimpan task.");
    } finally {
      setSyncingKey(null);
    }
  }

  async function handleClearChat() {
    setTurns([]);
    setSyncNotice(null);
    setErrorBanner(null);
    if (session?.authenticated) {
      try {
        await apiFetch("/api/chat/history", { method: "DELETE" });
      } catch {
        // Non-fatal
      }
    }
  }

  async function handleDeleteSyncedEvent(eventId: string) {
    await apiFetch(`/api/calendar/events/${encodeURIComponent(eventId)}?calendarId=primary`, {
      method: "DELETE",
    });
    setSyncNotice("Event berhasil dihapus dari Google Calendar.");
    await loadSyncedCalendarWindow(selectedDate);
  }

  async function handleFindFreeSlots(event: FormEvent) {
    event.preventDefault();
    if (!session?.authenticated || !session.calendarConnected) {
      setSignInPromptOpen(true);
      return;
    }

    setSlotsLoading(true);
    setErrorBanner(null);
    try {
      const start = new Date();
      const end = new Date(start.getTime() + 3 * 24 * 60 * 60 * 1000);
      const data = await apiFetch<SuggestScheduleResponseData>("/api/ai/suggest-schedule", {
        method: "POST",
        body: JSON.stringify({
          title: slotTitle.trim() || "Fokus kerja",
          durationMinutes: slotDuration,
          windowStart: start.toISOString(),
          windowEnd: end.toISOString(),
        }),
      });
      setSuggestions(data);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Gagal mencari slot waktu kosong.",
      );
    } finally {
      setSlotsLoading(false);
    }
  }

  async function handleBookSlot(slot: AvailableTimeSlot) {
    setSyncingKey(slot.start);
    try {
      await apiFetch("/api/calendar/events", {
        method: "POST",
        body: JSON.stringify({
          calendarId: "primary",
          summary: slotTitle.trim() || "Fokus kerja",
          start: slot.start,
          end: slot.end,
          timeZone: slot.timeZone,
        }),
      });
      setSlotsOpen(false);
      setSyncNotice(`"${slotTitle.trim() || "Fokus kerja"}" ditambahkan ke Google Calendar.`);
      await loadSyncedCalendarWindow(selectedDate);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Gagal menjadwalkan slot.");
    } finally {
      setSyncingKey(null);
    }
  }

  const allDraftEvents = useMemo<TimelineDraftEvent[]>(() => {
    const list: TimelineDraftEvent[] = [];
    for (const turn of turns) {
      for (const evt of turn.events) {
        list.push({
          draftKey: evt.draftKey,
          title: evt.title,
          date: evt.date,
          startTime: evt.startTime,
          endTime: evt.endTime,
          location: evt.location,
          reminderMinutes: evt.reminderMinutes,
          hasConflict: Boolean(evt.conflict?.hasConflict),
          saved: evt.saved,
        });
      }
    }
    return list;
  }, [turns]);

  const allDraftTasks = useMemo(() => turns.flatMap((t) => t.tasks), [turns]);

  const findDraftAndTurnByKey = (draftKey: string) => {
    for (const turn of turns) {
      const found = turn.events.find((e) => e.draftKey === draftKey);
      if (found) return { turnId: turn.id, draft: found };
    }
    return null;
  };

  const todayIso = getTodayIsoInTimeZone(timeZone);
  const todayEventCount = useMemo(() => {
    return syncedEvents.filter((evt) => {
      if (evt.status === "cancelled") return false;
      if (evt.allDay) return evt.startDate <= todayIso && evt.endDate > todayIso;
      return evt.start.startsWith(todayIso);
    }).length;
  }, [syncedEvents, todayIso]);

  const activeTaskCount = useMemo(
    () =>
      syncedTasks.filter((t) => t.status !== "completed" && t.status !== "archived")
        .length,
    [syncedTasks],
  );

  const firstName = session?.user?.name?.split(" ")[0] ?? null;
  const hasMessages = turns.length > 0 || pendingUserText !== null;
  const pendingDraftCount =
    allDraftEvents.filter((e) => !e.saved).length +
    allDraftTasks.filter((t) => !t.saved).length;

  return (
    <div className="relative flex h-[calc(100vh-3.5rem)] flex-1 flex-col overflow-hidden bg-[var(--background)]">
      {/* MAIN WORKSPACE — Full-Width Centered Schedule Chat */}
      <section
        aria-label="Schedule chat"
        className="flex min-h-0 flex-1 flex-col bg-[var(--background)]"
      >
        {/* Top Floating Controls Bar inside Chat */}
        <div className="flex items-center justify-between border-b border-[var(--border)]/70 bg-[var(--surface)]/80 px-4 py-2 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span className="font-medium text-[var(--foreground)]">
              Dayflow Assistant
            </span>
            {realtimeConnected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                <Radio className="h-2.5 w-2.5" aria-hidden="true" />
                <span>Realtime</span>
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {hasMessages ? (
              <button
                type="button"
                onClick={() => void handleClearChat()}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Bersihkan</span>
              </button>
            ) : null}

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSidebarOpen((open) => !open)}
              className="h-8 min-h-8 gap-1.5 px-3 text-xs"
            >
              <PanelRightOpen className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Jadwal</span>
              {pendingDraftCount > 0 ? (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                  {pendingDraftCount}
                </span>
              ) : todayEventCount > 0 ? (
                <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                  {todayEventCount}
                </span>
              ) : null}
            </Button>
          </div>
        </div>

        <div
          ref={chatScrollRef}
          className={cn(
            "flex-1 overflow-y-auto px-4 py-5 sm:px-6",
            !hasMessages ? "flex flex-col justify-center" : "space-y-5",
          )}
        >
          {syncNotice ? (
            <div
              role="status"
              aria-live="polite"
              className="df-enter mx-auto mb-3 flex w-full max-w-2xl items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{syncNotice}</span>
            </div>
          ) : null}

          {errorBanner ? (
            <div
              role="alert"
              className="df-enter mx-auto mb-3 w-full max-w-2xl rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {errorBanner}
            </div>
          ) : null}

          {!hasMessages ? (
            /* Balanced, Personalized Welcome Hero */
            <div className="mx-auto w-full max-w-xl py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                  <Sparkles className="h-3 w-3 text-[var(--accent)]" aria-hidden="true" />
                  <span>Gemini 4 · {timeZone}</span>
                </span>
                {session?.authenticated ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)]">
                      <span>{todayEventCount} agenda hari ini</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)]">
                      <span>{activeTaskCount} deadline aktif</span>
                    </span>
                  </>
                ) : null}
              </div>

              <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-[28px]">
                {firstName
                  ? `Halo ${firstName}, mau atur jadwal apa?`
                  : "Atur jadwal lewat chat, preview langsung, lalu sync."}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
                Ceritakan rencana, deadline, atau tanya agenda Anda. Dayflow menampilkan
                preview langsung di timeline kanan dan hanya menulis ke Google Calendar
                setelah Anda konfirmasi.
              </p>

              {/* 2x2 Capabilities Grid */}
              <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
                {CAPABILITY_STARTERS.map((cap) => {
                  const Icon = cap.icon;
                  return (
                    <button
                      key={cap.title}
                      type="button"
                      onClick={() => void submitPromptText(cap.prompt)}
                      disabled={parsing}
                      className="group flex flex-col items-start rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-left transition-all hover:border-[var(--accent)]/50 hover:shadow-xs disabled:opacity-50"
                    >
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-[var(--accent)] transition-colors group-hover:bg-[var(--accent)] group-hover:text-white">
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span className="text-xs font-semibold text-[var(--foreground)]">
                          {cap.title}
                        </span>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                        {cap.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {turns.map((turn, turnIdx) => {
                const isLatest = turnIdx === turns.length - 1 && !pendingUserText;
                const unsyncedEvents = turn.events.filter(
                  (e) => !e.saved && e.date && e.startTime && e.endTime,
                );

                return (
                  <div key={turn.id} className="df-enter mx-auto max-w-2xl space-y-3">
                    {/* User message */}
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm leading-relaxed text-white shadow-2xs">
                        {turn.userText}
                      </div>
                    </div>

                    {/* Assistant personalized reply + structured cards */}
                    <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xs">
                      <div className="flex items-start justify-between gap-3">
                        <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--foreground)]">
                          {turn.assistantReply || turn.summary}
                        </p>
                        <Badge tone="neutral" className="shrink-0">
                          {turn.timeZone}
                        </Badge>
                      </div>

                      {turn.missingInformation.length > 0 ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-950">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <HelpCircle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                            <span>Info belum lengkap (tidak ditebak)</span>
                          </div>
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                            {turn.missingInformation.map((m, idx) => (
                              <li key={idx}>{m.clarificationQuestion}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {/* Multi-event Sync All header */}
                      {unsyncedEvents.length >= 2 ? (
                        <div className="flex items-center justify-between rounded-xl bg-teal-50/70 px-3 py-2 text-xs">
                          <span className="font-medium text-teal-900">
                            {unsyncedEvents.length} jadwal siap disinkronkan
                          </span>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={syncingKey !== null}
                            onClick={() => void syncAllEventsInTurn(turn)}
                            className="h-7 min-h-7 px-2.5 text-[11px]"
                          >
                            Sync Semua ({unsyncedEvents.length})
                          </Button>
                        </div>
                      ) : null}

                      {/* Parsed Event Cards */}
                      {turn.events.map((evt) => (
                        <div
                          key={evt.draftKey}
                          className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--background)]/75 p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Badge tone="accent">Event</Badge>
                              {evt.date ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedDate(evt.date);
                                    setRightTab("timeline");
                                    setSidebarOpen(true);
                                  }}
                                  className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                                >
                                  Preview timeline ({evt.date})
                                </button>
                              ) : null}
                            </div>
                            {evt.saved ? (
                              <Badge tone="success">Synced to Google Calendar</Badge>
                            ) : null}
                          </div>

                          {evt.conflict?.hasConflict ? (
                            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                Bentrok dengan{" "}
                                {evt.conflict.timedConflicts
                                  .map((c) => `"${c.summary}" (${c.overlapMinutes}m)`)
                                  .join(", ")}
                              </span>
                            </div>
                          ) : null}

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Judul
                              </label>
                              <input
                                type="text"
                                value={evt.title}
                                disabled={evt.saved}
                                onChange={(e) =>
                                  updateEventDraft(turn.id, evt.draftKey, {
                                    title: e.target.value,
                                  })
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium disabled:opacity-60"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Tanggal
                              </label>
                              <input
                                type="date"
                                value={evt.date}
                                disabled={evt.saved}
                                onChange={(e) => {
                                  updateEventDraft(turn.id, evt.draftKey, {
                                    date: e.target.value,
                                  });
                                  if (e.target.value) setSelectedDate(e.target.value);
                                }}
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs disabled:opacity-60"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                  Mulai
                                </label>
                                <input
                                  type="time"
                                  value={evt.startTime}
                                  disabled={evt.saved}
                                  onChange={(e) =>
                                    updateEventDraft(turn.id, evt.draftKey, {
                                      startTime: e.target.value,
                                    })
                                  }
                                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs disabled:opacity-60"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                  Selesai
                                </label>
                                <input
                                  type="time"
                                  value={evt.endTime}
                                  disabled={evt.saved}
                                  onChange={(e) =>
                                    updateEventDraft(turn.id, evt.draftKey, {
                                      endTime: e.target.value,
                                    })
                                  }
                                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs disabled:opacity-60"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Pengingat
                              </label>
                              <select
                                value={evt.reminderMinutes}
                                disabled={evt.saved}
                                onChange={(e) =>
                                  updateEventDraft(turn.id, evt.draftKey, {
                                    reminderMinutes: e.target.value
                                      ? (Number(e.target.value) as ReminderMinutes)
                                      : "",
                                  })
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs disabled:opacity-60"
                              >
                                <option value="">Default Google Calendar</option>
                                {REMINDER_PRESET_MINUTES.map((m) => (
                                  <option key={m} value={m}>
                                    {m === 60
                                      ? "1 jam sebelumnya"
                                      : m === 1440
                                        ? "1 hari sebelumnya"
                                        : `${m} menit sebelumnya`}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Lokasi
                              </label>
                              <input
                                type="text"
                                value={evt.location}
                                disabled={evt.saved}
                                placeholder="Opsional"
                                onChange={(e) =>
                                  updateEventDraft(turn.id, evt.draftKey, {
                                    location: e.target.value,
                                  })
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs disabled:opacity-60"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2">
                            {evt.saved && evt.htmlLink ? (
                              <a
                                href={evt.htmlLink}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs font-medium text-[var(--accent)] hover:underline"
                              >
                                Buka di Google Calendar
                              </a>
                            ) : null}
                            <Button
                              variant={evt.saved ? "secondary" : "primary"}
                              size="sm"
                              disabled={evt.saved || syncingKey === evt.draftKey}
                              onClick={() => void syncEventDraft(turn.id, evt)}
                            >
                              {evt.saved ? (
                                <>
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Tersinkron</span>
                                </>
                              ) : syncingKey === evt.draftKey ? (
                                <>
                                  <progress aria-label="Menyinkronkan" className="loading-spinner" />
                                  <span>Menyinkronkan…</span>
                                </>
                              ) : (
                                <>
                                  <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Sync ke Google Calendar</span>
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      ))}

                      {/* Parsed Task Cards */}
                      {turn.tasks.map((tsk) => (
                        <div
                          key={tsk.draftKey}
                          className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--background)]/75 p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge tone="info">Task / Deadline</Badge>
                            {tsk.saved ? <Badge tone="success">Saved to Tasks</Badge> : null}
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Judul Task
                              </label>
                              <input
                                type="text"
                                value={tsk.title}
                                disabled={tsk.saved}
                                onChange={(e) =>
                                  updateTaskDraft(turn.id, tsk.draftKey, {
                                    title: e.target.value,
                                  })
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium disabled:opacity-60"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Deadline
                              </label>
                              <input
                                type="date"
                                value={tsk.dueDate}
                                disabled={tsk.saved}
                                onChange={(e) =>
                                  updateTaskDraft(turn.id, tsk.draftKey, {
                                    dueDate: e.target.value,
                                  })
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs disabled:opacity-60"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Jam Deadline (opsional)
                              </label>
                              <input
                                type="time"
                                value={tsk.dueTime}
                                disabled={tsk.saved}
                                onChange={(e) =>
                                  updateTaskDraft(turn.id, tsk.draftKey, {
                                    dueTime: e.target.value,
                                  })
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs disabled:opacity-60"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                                Prioritas
                              </label>
                              <select
                                value={tsk.priority}
                                disabled={tsk.saved}
                                onChange={(e) =>
                                  updateTaskDraft(turn.id, tsk.draftKey, {
                                    priority: e.target.value as PersistedTaskDraft["priority"],
                                  })
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs disabled:opacity-60"
                              >
                                <option value="low">Low</option>
                                <option value="medium">Medium</option>
                                <option value="high">High</option>
                                <option value="urgent">Urgent</option>
                              </select>
                            </div>
                          </div>

                          <div className="flex justify-end">
                            <Button
                              variant={tsk.saved ? "secondary" : "primary"}
                              size="sm"
                              disabled={tsk.saved || syncingKey === tsk.draftKey}
                              onClick={() => void saveTaskDraft(turn.id, tsk)}
                            >
                              {tsk.saved ? (
                                <>
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Tersimpan</span>
                                </>
                              ) : (
                                <>
                                  {tsk.dueDate && session?.calendarConnected ? (
                                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                  ) : null}
                                  <span>
                                    {syncingKey === tsk.draftKey
                                      ? "Menyimpan…"
                                      : tsk.dueDate && session?.calendarConnected
                                        ? "Simpan & Sync Calendar"
                                        : "Simpan Task"}
                                  </span>
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      ))}

                      {/* Context-aware Follow-up Chips */}
                      {isLatest && turn.suggestedFollowUps.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {turn.suggestedFollowUps.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => void submitPromptText(chip)}
                              disabled={parsing}
                              className="rounded-full border border-[var(--border)] bg-[var(--background)] px-3 py-1 text-[11px] font-medium text-[var(--muted-foreground)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--foreground)]"
                            >
                              {chip}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {/* Optimistic Pending User Message + Animated Thinking Loader */}
              {pendingUserText ? (
                <div className="df-enter mx-auto max-w-2xl space-y-3">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm leading-relaxed text-white shadow-2xs">
                      {pendingUserText}
                    </div>
                  </div>
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 shadow-2xs"
                  >
                    <progress
                      aria-label="Dayflow sedang memproses"
                      className="loading-spinner shrink-0"
                    />
                    <div>
                      <p className="text-xs font-semibold text-[var(--foreground)]">
                        Dayflow sedang memproses…
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                        {thinkingStage}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* Sticky Chat Composer (IME-safe Enter to submit) */}
        <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:px-6">
          <form ref={formRef} onSubmit={handleFormSubmit} className="mx-auto max-w-2xl">
            <label htmlFor="schedule-chat-input" className="sr-only">
              Tulis rencana jadwal atau deadline
            </label>
            <div className="flex items-end gap-2 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-2 transition-colors focus-within:border-[var(--accent)]">
              <textarea
                ref={textareaRef}
                id="schedule-chat-input"
                name="prompt"
                rows={2}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (e.nativeEvent.isComposing || e.keyCode === 229) {
                      return;
                    }
                    formRef.current?.requestSubmit();
                  }
                }}
                placeholder="Ketik jadwal, deadline, atau tanya agenda... (Enter kirim, Shift+Enter baris baru)"
                className="max-h-36 min-h-11 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-[var(--foreground)] placeholder:text-slate-400 focus:outline-none"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={parsing || !inputText.trim()}
                aria-label="Kirim pesan jadwal"
                className="h-9 min-h-9 w-9 shrink-0 rounded-xl px-0"
              >
                {parsing ? (
                  <progress aria-label="Mengirim" className="loading-spinner" />
                ) : (
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </div>
          </form>
        </div>
      </section>

      {/* ABSOLUTE SLIDE-OVER SIDEBAR — Live Schedule Timeline & Deadlines Preview */}
      {sidebarOpen ? (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="absolute inset-0 z-20 bg-slate-900/20 backdrop-blur-[1px] lg:bg-transparent lg:backdrop-blur-none"
        />
      ) : null}

      <aside
        aria-label="Schedule preview sidebar"
        aria-hidden={!sidebarOpen}
        className={cn(
          "absolute top-0 right-0 bottom-0 z-30 flex w-full max-w-[440px] flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl transition-transform duration-200 ease-out",
          sidebarOpen ? "translate-x-0" : "pointer-events-none translate-x-full",
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-0.5">
            <button
              type="button"
              onClick={() => setRightTab("timeline")}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                rightTab === "timeline"
                  ? "bg-[var(--surface)] text-[var(--foreground)] shadow-2xs"
                  : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
              )}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => setRightTab("tasks")}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                rightTab === "tasks"
                  ? "bg-[var(--surface)] text-[var(--foreground)] shadow-2xs"
                  : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
              )}
            >
              Deadlines (
              {allDraftTasks.filter((t) => !t.saved).length + activeTaskCount})
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!session?.authenticated || !session.calendarConnected) {
                  setSignInPromptOpen(true);
                  return;
                }
                setSlotsOpen(true);
              }}
              className="h-8 min-h-8 px-2.5 text-xs"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Slot Kosong</span>
            </Button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Tutup panel jadwal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          {rightTab === "timeline" ? (
            <ScheduleTimeline
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              timeZone={timeZone}
              syncedEvents={syncedEvents}
              draftEvents={allDraftEvents}
              loadingEvents={loadingEvents}
              calendarConnected={Boolean(session?.calendarConnected)}
              realtimeConnected={realtimeConnected}
              onSyncDraft={(draftKey) => {
                const match = findDraftAndTurnByKey(draftKey);
                if (match) {
                  void syncEventDraft(match.turnId, match.draft);
                }
              }}
              onDeleteSyncedEvent={handleDeleteSyncedEvent}
              onPickEmptySlot={(dateStr, startStr, endStr) => {
                setInputText(
                  `Jadwalkan tanggal ${dateStr} jam ${startStr} sampai ${endStr}: `,
                );
                textareaRef.current?.focus();
              }}
            />
          ) : (
            <div className="h-full space-y-4 overflow-y-auto p-4">
              {deadlines && deadlines.warnings.length > 0 ? (
                <div className="space-y-2">
                  {deadlines.warnings.map((w) => (
                    <div
                      key={w.code}
                      className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {allDraftTasks.filter((t) => !t.saved).length > 0 ? (
                <div className="space-y-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                    Draft dari Chat (Belum Disimpan)
                  </h2>
                  {allDraftTasks
                    .filter((t) => !t.saved)
                    .map((tsk) => (
                      <div
                        key={tsk.draftKey}
                        className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-amber-400 bg-amber-50/70 p-3"
                      >
                        <div>
                          <p className="text-xs font-semibold text-amber-950">{tsk.title}</p>
                          <p className="mt-0.5 text-[11px] text-amber-800">
                            {tsk.dueDate ? `Deadline: ${tsk.dueDate}` : "Tanpa tanggal pasti"} ·{" "}
                            {tsk.priority}
                          </p>
                        </div>
                        <Badge tone="warning">Draft</Badge>
                      </div>
                    ))}
                </div>
              ) : null}

              <div className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  Tasks Tersimpan
                </h2>
                {!session?.authenticated ? (
                  <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted-foreground)]">
                    Hubungkan akun Google untuk menyimpan dan memantau task dari Firestore.
                  </p>
                ) : syncedTasks.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted-foreground)]">
                    Belum ada task tersimpan.
                  </p>
                ) : (
                  syncedTasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)]/50 p-3"
                    >
                      <div>
                        <p
                          className={cn(
                            "text-xs font-semibold",
                            task.status === "completed"
                              ? "text-slate-400 line-through"
                              : "text-[var(--foreground)]",
                          )}
                        >
                          {task.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                          {task.dueDate
                            ? `Due ${new Date(task.dueDate).toLocaleDateString("id-ID")}`
                            : "No due date"}
                        </p>
                      </div>
                      <Badge tone={task.priority === "urgent" ? "danger" : "neutral"}>
                        {task.priority}
                      </Badge>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Connect Google Prompt Modal */}
      <ModalDialog
        open={signInPromptOpen}
        onClose={() => setSignInPromptOpen(false)}
        title="Hubungkan Google Calendar"
        description="Preview chat tetap tersimpan di halaman ini. Login Google diperlukan untuk sinkronisasi ke Google Calendar dan Firestore."
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 rounded-xl bg-[var(--surface-muted)]/70 p-3.5 text-xs leading-relaxed text-[var(--muted-foreground)]">
            <CalendarCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span>
              Dayflow menggunakan Google OAuth 2.0 server-side dan hanya menulis event ke
              kalender utama Anda saat Anda menekan tombol Sync.
            </span>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSignInPromptOpen(false)}>
              Nanti saja
            </Button>
            <a
              href="/api/auth/google?returnTo=/"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Connect Google</span>
            </a>
          </div>
        </div>
      </ModalDialog>

      {/* Find Free Slots Modal */}
      <ModalDialog
        open={slotsOpen}
        onClose={() => setSlotsOpen(false)}
        title="Cari Slot Waktu Kosong"
        description="Dihitung deterministik dari Google Calendar dan jam kerja Anda."
      >
        <form onSubmit={handleFindFreeSlots} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="slot-title" className="block text-xs font-medium">
                Aktivitas
              </label>
              <input
                id="slot-title"
                type="text"
                value={slotTitle}
                onChange={(e) => setSlotTitle(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="slot-dur" className="block text-xs font-medium">
                Durasi (menit)
              </label>
              <input
                id="slot-dur"
                type="number"
                min={15}
                max={480}
                step={15}
                value={slotDuration}
                onChange={(e) => setSlotDuration(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>
          </div>

          <Button type="submit" variant="primary" className="w-full" disabled={slotsLoading}>
            {slotsLoading ? "Mengecek Google Calendar…" : "Cari Slot 3 Hari Ke Depan"}
          </Button>

          {suggestions ? (
            <div className="space-y-2 border-t border-[var(--border)] pt-3">
              <p className="text-xs text-[var(--muted-foreground)]">
                {suggestions.explanation}
              </p>
              {suggestions.suggestedSlots.slice(0, 5).map((slot) => (
                <div
                  key={slot.start}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-2.5 text-xs"
                >
                  <span>
                    {new Date(slot.start).toLocaleString("id-ID")} –{" "}
                    {new Date(slot.end).toLocaleTimeString("id-ID", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={syncingKey === slot.start}
                    onClick={() => void handleBookSlot(slot)}
                  >
                    {syncingKey === slot.start ? "Sync…" : "Jadwalkan"}
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </form>
      </ModalDialog>
    </div>
  );
}
