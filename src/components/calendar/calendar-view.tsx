"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  LogIn,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useSession } from "@/components/layout/session-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { apiFetch, type CalendarEventsResponseData } from "@/lib/client/api";
import {
  DEFAULT_TIMEZONE,
  REMINDER_PRESET_MINUTES,
  type CalendarEvent,
  type ReminderMethod,
  type ReminderMinutes,
} from "@/lib/schemas";

type ViewMode = "day" | "week" | "month";

function toLocalInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localInputToIsoWithOffset(localValue: string): string {
  const date = new Date(localValue);
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${localValue}:00${sign}${hh}:${mm}`;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function getRangeForView(anchor: Date, mode: ViewMode): { start: Date; end: Date } {
  const base = startOfDay(anchor);
  if (mode === "day") {
    return { start: base, end: addDays(base, 1) };
  }
  if (mode === "week") {
    const day = base.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = addDays(base, diffToMonday);
    return { start: monday, end: addDays(monday, 7) };
  }
  const firstOfMonth = new Date(base.getFullYear(), base.getMonth(), 1);
  const nextMonth = new Date(base.getFullYear(), base.getMonth() + 1, 1);
  return { start: firstOfMonth, end: nextMonth };
}

function getCategoryColorClass(summary: string): string {
  const lower = summary.toLowerCase();
  if (lower.includes("meeting") || lower.includes("client") || lower.includes("klien")) {
    return "border-l-4 border-l-teal-600 bg-teal-50/70";
  }
  if (lower.includes("deadline") || lower.includes("exam") || lower.includes("praktikum")) {
    return "border-l-4 border-l-amber-600 bg-amber-50/70";
  }
  if (lower.includes("family") || lower.includes("keluarga")) {
    return "border-l-4 border-l-sky-600 bg-sky-50/70";
  }
  return "border-l-4 border-l-slate-500 bg-slate-50";
}

function formatDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function CalendarView() {
  const { session, loading: sessionLoading } = useSession();

  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);

  // Form fields
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startLocal, setStartLocal] = useState("");
  const [endLocal, setEndLocal] = useState("");
  const [timeZone, setTimeZone] = useState(DEFAULT_TIMEZONE);
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderMinutes, setReminderMinutes] = useState<ReminderMinutes>(30);
  const [reminderMethod, setReminderMethod] = useState<ReminderMethod>("popup");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const range = useMemo(() => getRangeForView(anchorDate, viewMode), [anchorDate, viewMode]);

  const loadEvents = useCallback(async () => {
    if (!session?.authenticated || !session.calendarConnected) {
      setEvents([]);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<CalendarEventsResponseData>(
        `/api/calendar/events?timeMin=${encodeURIComponent(range.start.toISOString())}&timeMax=${encodeURIComponent(range.end.toISOString())}`,
      );
      setEvents(data.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Google Calendar events.");
    } finally {
      setLoading(false);
    }
  }, [session?.authenticated, session?.calendarConnected, range]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  function openCreateModal() {
    const start = new Date();
    start.setMinutes(0, 0, 0);
    start.setHours(start.getHours() + 1);
    const end = new Date(start.getTime() + 60 * 60 * 1000);

    setEditingEventId(null);
    setSummary("");
    setDescription("");
    setLocation("");
    setStartLocal(toLocalInputValue(start.toISOString()));
    setEndLocal(toLocalInputValue(end.toISOString()));
    setTimeZone(DEFAULT_TIMEZONE);
    setReminderEnabled(true);
    setReminderMinutes(30);
    setReminderMethod("popup");
    setFormOpen(true);
  }

  function openEditModal(event: CalendarEvent) {
    if (event.allDay) {
      setError("Editing all-day events is not supported in this form yet.");
      return;
    }
    setSelectedEvent(null);
    setEditingEventId(event.id);
    setSummary(event.summary);
    setDescription(event.description ?? "");
    setLocation(event.location ?? "");
    setStartLocal(toLocalInputValue(event.start));
    setEndLocal(toLocalInputValue(event.end));
    setTimeZone(event.timeZone);
    if (event.reminders.length > 0 && event.reminders[0]) {
      setReminderEnabled(true);
      setReminderMinutes(event.reminders[0].minutes);
      setReminderMethod(event.reminders[0].method);
    } else {
      setReminderEnabled(false);
    }
    setFormOpen(true);
  }

  async function handleSaveEvent(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!startLocal || !endLocal || endLocal <= startLocal) {
      setError("Event end time must be after start time.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        calendarId: "primary",
        summary: summary.trim(),
        description: description.trim() || null,
        location: location.trim() || null,
        start: localInputToIsoWithOffset(startLocal),
        end: localInputToIsoWithOffset(endLocal),
        timeZone,
        reminders: reminderEnabled
          ? [{ method: reminderMethod, minutes: reminderMinutes }]
          : [],
      };

      if (editingEventId) {
        await apiFetch(`/api/calendar/events/${encodeURIComponent(editingEventId)}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch("/api/calendar/events", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }

      setFormOpen(false);
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save calendar event.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteEvent(eventId: string) {
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/calendar/events/${encodeURIComponent(eventId)}?calendarId=primary`, {
        method: "DELETE",
      });
      setSelectedEvent(null);
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete calendar event.");
    } finally {
      setDeleting(false);
    }
  }

  function shiftAnchor(direction: -1 | 1) {
    setAnchorDate((prev) => {
      if (viewMode === "day") return addDays(prev, direction);
      if (viewMode === "week") return addDays(prev, direction * 7);
      return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
    });
  }

  const daysInView = useMemo(() => {
    const list: Date[] = [];
    let cursor = new Date(range.start);
    while (cursor < range.end) {
      list.push(new Date(cursor));
      cursor = addDays(cursor, 1);
    }
    return list;
  }, [range]);

  const headerRangeLabel = useMemo(() => {
    if (viewMode === "day") {
      return range.start.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
    }
    if (viewMode === "month") {
      return range.start.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
    }
    const endInclusive = addDays(range.end, -1);
    return `${range.start.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${endInclusive.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
  }, [range, viewMode]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Google Calendar is your source of truth for events and reminder overrides.
          </p>
        </div>
        {session?.authenticated && session.calendarConnected ? (
          <Button variant="primary" onClick={openCreateModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Event</span>
          </Button>
        ) : null}
      </div>

      {/* Toolbar */}
      <Card>
        <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setAnchorDate(new Date())}>
              Today
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => shiftAnchor(-1)}
              aria-label="Previous period"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => shiftAnchor(1)}
              aria-label="Next period"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="ml-2 text-sm font-semibold">{headerRangeLabel}</span>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/50 p-1">
            {(["day", "week", "month"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`min-h-8 rounded-md px-3 text-xs font-medium capitalize transition-colors ${
                  viewMode === mode
                    ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      ) : null}

      {sessionLoading ? (
        <p className="text-sm text-[var(--muted-foreground)]">Checking Google Calendar session…</p>
      ) : !session?.authenticated ? (
        <EmptyState
          icon={<LogIn className="h-5 w-5" aria-hidden="true" />}
          title="Connect Google Calendar"
          description="Sign in with Google to view, create, edit, and delete real events on your primary Google Calendar."
          action={
            <a
              href="/api/auth/google?returnTo=/calendar"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign in with Google</span>
            </a>
          }
        />
      ) : !session.calendarConnected ? (
        <EmptyState
          icon={<CalendarIcon className="h-5 w-5" aria-hidden="true" />}
          title="Google Calendar is disconnected"
          description="Your Google Calendar authorization is missing or revoked. Reconnect to sync your calendar."
          action={
            <a
              href="/api/auth/google?returnTo=/calendar"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <span>Reconnect Google Calendar</span>
            </a>
          }
        />
      ) : loading ? (
        <p className="text-sm text-[var(--muted-foreground)]">Loading Google Calendar events…</p>
      ) : (
        <div
          className={
            viewMode === "day"
              ? "grid grid-cols-1 gap-4"
              : viewMode === "week"
                ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-7"
                : "grid gap-2 sm:grid-cols-4 lg:grid-cols-7"
          }
        >
          {daysInView.map((day) => {
            const key = formatDateKey(day);
            const dayEvents = events.filter((evt) => {
              if (evt.allDay) {
                return evt.endDate > evt.startDate
                  ? key >= evt.startDate && key < evt.endDate
                  : key === evt.startDate;
              }
              return formatDateKey(new Date(evt.start)) === key;
            });

            const isToday = key === formatDateKey(new Date());

            return (
              <Card
                key={key}
                className={isToday ? "ring-1 ring-[var(--accent)]" : undefined}
              >
                <div className="border-b border-[var(--border)] px-3 py-2">
                  <span className="text-xs font-semibold text-[var(--foreground)]">
                    {day.toLocaleDateString("en-US", { weekday: "short", day: "numeric" })}
                  </span>
                </div>
                <div className="min-h-24 space-y-2 p-2.5">
                  {dayEvents.length === 0 ? (
                    <p className="text-xs text-slate-400">No events</p>
                  ) : (
                    dayEvents.map((evt) => (
                      <button
                        key={`${key}-${evt.id}`}
                        type="button"
                        onClick={() => setSelectedEvent(evt)}
                        className={`w-full rounded-lg p-2 text-left transition-opacity hover:opacity-90 ${getCategoryColorClass(evt.summary)}`}
                      >
                        <p className="truncate text-xs font-semibold text-[var(--foreground)]">
                          {evt.summary}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                          {evt.allDay
                            ? "All day"
                            : new Date(evt.start).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              })}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Event Details Modal */}
      <ModalDialog
        open={selectedEvent !== null}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent?.summary ?? "Event Details"}
      >
        {selectedEvent ? (
          <div className="space-y-4">
            <div className="space-y-2 text-sm">
              <p className="font-medium text-[var(--foreground)]">
                {selectedEvent.allDay
                  ? `All day: ${selectedEvent.startDate} to ${selectedEvent.endDate}`
                  : `${new Date(selectedEvent.start).toLocaleString()} – ${new Date(selectedEvent.end).toLocaleTimeString()}`}
              </p>
              <div className="flex flex-wrap gap-2">
                <Badge tone="accent">{selectedEvent.timeZone}</Badge>
                {selectedEvent.recurringEventId ? (
                  <Badge tone="info">Recurring</Badge>
                ) : null}
              </div>
              {selectedEvent.location ? (
                <p className="flex items-center gap-1.5 text-[var(--muted-foreground)]">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{selectedEvent.location}</span>
                </p>
              ) : null}
              {selectedEvent.description ? (
                <p className="whitespace-pre-wrap rounded-lg bg-[var(--surface-muted)]/60 p-3 text-sm text-[var(--foreground)]">
                  {selectedEvent.description}
                </p>
              ) : null}
              {selectedEvent.reminders.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Bell className="h-4 w-4 text-[var(--muted-foreground)]" aria-hidden="true" />
                  {selectedEvent.reminders.map((r, i) => (
                    <Badge key={i} tone="neutral">
                      {r.minutes} min before ({r.method})
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-4">
              {!selectedEvent.allDay ? (
                <Button
                  variant="secondary"
                  onClick={() => openEditModal(selectedEvent)}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  <span>Edit</span>
                </Button>
              ) : null}
              <Button
                variant="danger"
                onClick={() => handleDeleteEvent(selectedEvent.id)}
                disabled={deleting}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{deleting ? "Deleting…" : "Delete Event"}</span>
              </Button>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Create / Edit Event Modal */}
      <ModalDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingEventId ? "Edit Calendar Event" : "Create Calendar Event"}
        description="Events are written directly to your primary Google Calendar."
      >
        <form onSubmit={handleSaveEvent} className="space-y-4">
          <div>
            <label htmlFor="evt-summary" className="block text-sm font-medium">
              Summary <span aria-hidden="true">*</span>
            </label>
            <input
              id="evt-summary"
              name="summary"
              type="text"
              required
              autoFocus
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="evt-start" className="block text-sm font-medium">
                Start <span aria-hidden="true">*</span>
              </label>
              <input
                id="evt-start"
                name="start"
                type="datetime-local"
                required
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="evt-end" className="block text-sm font-medium">
                End <span aria-hidden="true">*</span>
              </label>
              <input
                id="evt-end"
                name="end"
                type="datetime-local"
                required
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="evt-location" className="block text-sm font-medium">
                Location
              </label>
              <input
                id="evt-location"
                name="location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="evt-timezone" className="block text-sm font-medium">
                Timezone
              </label>
              <input
                id="evt-timezone"
                name="timeZone"
                type="text"
                required
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="evt-description" className="block text-sm font-medium">
              Description
            </label>
            <textarea
              id="evt-description"
              name="description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border)] p-3 text-sm"
            />
          </div>

          <fieldset className="space-y-3 rounded-lg border border-[var(--border)] p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
              Reminder Override
            </legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>Send custom Google Calendar reminder</span>
            </label>

            {reminderEnabled ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="evt-rem-min" className="block text-xs font-medium">
                    Lead time
                  </label>
                  <select
                    id="evt-rem-min"
                    value={reminderMinutes}
                    onChange={(e) =>
                      setReminderMinutes(Number(e.target.value) as ReminderMinutes)
                    }
                    className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] px-2.5 text-sm"
                  >
                    {REMINDER_PRESET_MINUTES.map((min) => (
                      <option key={min} value={min}>
                        {min === 60
                          ? "1 hour before"
                          : min === 1440
                            ? "1 day before"
                            : `${min} minutes before`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="evt-rem-method" className="block text-xs font-medium">
                    Method
                  </label>
                  <select
                    id="evt-rem-method"
                    value={reminderMethod}
                    onChange={(e) =>
                      setReminderMethod(e.target.value as ReminderMethod)
                    }
                    className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] px-2.5 text-sm"
                  >
                    <option value="popup">Popup</option>
                    <option value="email">Email</option>
                  </select>
                </div>
              </div>
            ) : null}
          </fieldset>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? "Saving…" : editingEventId ? "Save Changes" : "Create Event"}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

