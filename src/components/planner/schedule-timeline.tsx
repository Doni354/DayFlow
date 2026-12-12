"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import type { CalendarEvent } from "@/lib/schemas";
import { cn } from "@/lib/utils";

export interface TimelineDraftEvent {
  draftKey: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  reminderMinutes: number | "";
  hasConflict: boolean;
  saved: boolean;
}

interface ScheduleTimelineProps {
  selectedDate: string; // YYYY-MM-DD
  onSelectDate: (nextDate: string) => void;
  timeZone: string;
  syncedEvents: CalendarEvent[];
  draftEvents: TimelineDraftEvent[];
  loadingEvents: boolean;
  calendarConnected: boolean;
  realtimeConnected: boolean;
  onSyncDraft?: (draftKey: string) => void;
  onDeleteSyncedEvent?: (eventId: string) => Promise<void>;
  onPickEmptySlot?: (date: string, startTime: string, endTime: string) => void;
}

const START_HOUR = 6;
const END_HOUR = 22;
const TOTAL_HOURS = END_HOUR - START_HOUR;
const HOUR_HEIGHT_PX = 56;

function parseMinutesFromHhmm(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getLocalDateKey(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

function getMinutesInTimeZone(iso: string, timeZone: string): number {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const h = Number(map.hour) === 24 ? 0 : Number(map.hour);
  const m = Number(map.minute);
  return h * 60 + m;
}

function formatTimeLabel(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function addDaysIso(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + delta));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function getTodayIsoInTimeZone(timeZone: string): string {
  return getLocalDateKey(new Date().toISOString(), timeZone);
}

function getWeekDates(anchorIso: string): Array<{
  iso: string;
  weekdayShort: string;
  dayNum: string;
}> {
  const [y, m, d] = anchorIso.split("-").map(Number);
  const anchorUtc = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1, 12, 0, 0));
  const dayOfWeek = anchorUtc.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mondayIso = addDaysIso(anchorIso, diffToMonday);

  return Array.from({ length: 7 }, (_, idx) => {
    const iso = addDaysIso(mondayIso, idx);
    const [yy, mm, dd] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1, 12, 0, 0));
    return {
      iso,
      weekdayShort: dt.toLocaleDateString("id-ID", {
        weekday: "short",
        timeZone: "UTC",
      }),
      dayNum: String(dd ?? 1),
    };
  });
}

interface PositionedBlock {
  id: string;
  kind: "synced" | "draft";
  title: string;
  timeRange: string;
  location: string | null;
  reminderMinutes: number | null;
  topPx: number;
  heightPx: number;
  hasConflict: boolean;
  saved: boolean;
  draftKey?: string;
  rawEvent?: CalendarEvent;
}

export function ScheduleTimeline({
  selectedDate,
  onSelectDate,
  timeZone,
  syncedEvents,
  draftEvents,
  loadingEvents,
  calendarConnected,
  realtimeConnected,
  onSyncDraft,
  onDeleteSyncedEvent,
  onPickEmptySlot,
}: ScheduleTimelineProps) {
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [inspectEvent, setInspectEvent] = useState<CalendarEvent | null>(null);
  const [deleting, setDeleting] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const todayIso = getTodayIsoInTimeZone(timeZone);
  const tomorrowIso = addDaysIso(todayIso, 1);
  const weekDays = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const syncedDateCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const evt of syncedEvents) {
      if (evt.status === "cancelled") continue;
      const key = evt.allDay ? evt.startDate : getLocalDateKey(evt.start, timeZone);
      if (key) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [syncedEvents, timeZone]);

  const draftDateCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of draftEvents) {
      if (d.saved || !d.date) continue;
      map.set(d.date, (map.get(d.date) ?? 0) + 1);
    }
    return map;
  }, [draftEvents]);

  const formattedHeaderDate = useMemo(() => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    const utcMidday = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1, 12, 0, 0));
    return utcMidday.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }, [selectedDate]);

  const allDayForDate = syncedEvents.filter((evt) => {
    if (!evt.allDay || evt.status === "cancelled") return false;
    return evt.endDate > evt.startDate
      ? selectedDate >= evt.startDate && selectedDate < evt.endDate
      : selectedDate === evt.startDate;
  });

  const blocks = useMemo<PositionedBlock[]>(() => {
    const list: PositionedBlock[] = [];

    for (const evt of syncedEvents) {
      if (evt.allDay || evt.status === "cancelled") continue;
      if (getLocalDateKey(evt.start, timeZone) !== selectedDate) continue;

      const startMin = getMinutesInTimeZone(evt.start, timeZone);
      const endMin = Math.max(startMin + 15, getMinutesInTimeZone(evt.end, timeZone));
      const clampedStart = Math.max(START_HOUR * 60, startMin);
      const clampedEnd = Math.min(END_HOUR * 60, endMin);
      if (clampedEnd <= clampedStart) continue;

      list.push({
        id: `sync-${evt.id}`,
        kind: "synced",
        title: evt.summary,
        timeRange: `${formatTimeLabel(evt.start, timeZone)} – ${formatTimeLabel(evt.end, timeZone)}`,
        location: evt.location,
        reminderMinutes: evt.reminders[0]?.minutes ?? null,
        topPx: ((clampedStart - START_HOUR * 60) / 60) * HOUR_HEIGHT_PX,
        heightPx: Math.max(36, ((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT_PX),
        hasConflict: false,
        saved: true,
        rawEvent: evt,
      });
    }

    for (const draft of draftEvents) {
      if (draft.date !== selectedDate || draft.saved) continue;
      const startMin = parseMinutesFromHhmm(draft.startTime);
      const endMin = parseMinutesFromHhmm(draft.endTime);
      if (startMin === null || endMin === null || endMin <= startMin) continue;

      const clampedStart = Math.max(START_HOUR * 60, startMin);
      const clampedEnd = Math.min(END_HOUR * 60, endMin);
      if (clampedEnd <= clampedStart) continue;

      list.push({
        id: `draft-${draft.draftKey}`,
        kind: "draft",
        title: draft.title || "Draft Event",
        timeRange: `${draft.startTime} – ${draft.endTime}`,
        location: draft.location || null,
        reminderMinutes: draft.reminderMinutes === "" ? null : draft.reminderMinutes,
        topPx: ((clampedStart - START_HOUR * 60) / 60) * HOUR_HEIGHT_PX,
        heightPx: Math.max(40, ((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT_PX),
        hasConflict: draft.hasConflict,
        saved: draft.saved,
        draftKey: draft.draftKey,
      });
    }

    return list.sort((a, b) => a.topPx - b.topPx);
  }, [syncedEvents, draftEvents, selectedDate, timeZone]);

  // Smooth auto-scroll to earliest event/draft or current local time when switching dates
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    let targetTopPx = 1.5 * HOUR_HEIGHT_PX; // ~07:30 default
    if (blocks.length > 0 && blocks[0]) {
      targetTopPx = Math.max(0, blocks[0].topPx - 48);
    } else if (selectedDate === todayIso) {
      const nowMin = getMinutesInTimeZone(new Date().toISOString(), timeZone);
      const clamped = Math.max(START_HOUR * 60, Math.min(END_HOUR * 60 - 120, nowMin - 60));
      targetTopPx = ((clamped - START_HOUR * 60) / 60) * HOUR_HEIGHT_PX;
    }

    container.scrollTo({ top: targetTopPx, behavior: "smooth" });
  }, [selectedDate, blocks, todayIso, timeZone]);

  // Compute overlap lanes
  const laneEnds: number[] = [];
  const laneByBlock = new Map<string, number>();
  for (const block of blocks) {
    let assigned = -1;
    for (let i = 0; i < laneEnds.length; i++) {
      if ((laneEnds[i] ?? 0) <= block.topPx + 2) {
        assigned = i;
        laneEnds[i] = block.topPx + block.heightPx;
        break;
      }
    }
    if (assigned === -1) {
      assigned = laneEnds.length;
      laneEnds.push(block.topPx + block.heightPx);
    }
    laneByBlock.set(block.id, assigned);
  }
  const totalLanes = Math.max(1, laneEnds.length);

  // Live current-time indicator line
  const currentTimeIndicatorTopPx = useMemo(() => {
    if (selectedDate !== todayIso) return null;
    const nowMin = getMinutesInTimeZone(new Date(nowTick).toISOString(), timeZone);
    if (nowMin < START_HOUR * 60 || nowMin > END_HOUR * 60) return null;
    return ((nowMin - START_HOUR * 60) / 60) * HOUR_HEIGHT_PX;
  }, [selectedDate, todayIso, nowTick, timeZone]);

  const hours = Array.from({ length: TOTAL_HOURS }, (_, idx) => START_HOUR + idx);

  async function handleConfirmDelete() {
    if (!inspectEvent || !onDeleteSyncedEvent) return;
    setDeleting(true);
    try {
      await onDeleteSyncedEvent(inspectEvent.id);
      setInspectEvent(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-[var(--surface)]">
      {/* Date Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onSelectDate(addDaysIso(selectedDate, -1))}
            aria-label="Hari sebelumnya"
            className="h-8 min-h-8 w-8 px-0"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onSelectDate(addDaysIso(selectedDate, 1))}
            aria-label="Hari berikutnya"
            className="h-8 min-h-8 w-8 px-0"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <div className="ml-1.5">
            <p className="text-xs font-semibold text-[var(--foreground)]">
              {formattedHeaderDate}
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)]">{timeZone}</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSelectDate(todayIso)}
            className={cn(
              "h-7 rounded-md px-2.5 text-xs font-medium transition-colors",
              selectedDate === todayIso
                ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]/60",
            )}
          >
            Hari ini
          </button>
          <button
            type="button"
            onClick={() => onSelectDate(tomorrowIso)}
            className={cn(
              "h-7 rounded-md px-2.5 text-xs font-medium transition-colors",
              selectedDate === tomorrowIso
                ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]/60",
            )}
          >
            Besok
          </button>
        </div>
      </div>

      {/* Interactive 7-Day Mini Week Strip */}
      <div className="grid grid-cols-7 gap-1 border-b border-[var(--border)] bg-[var(--background)]/50 px-3 py-2">
        {weekDays.map((day) => {
          const isSelected = day.iso === selectedDate;
          const isToday = day.iso === todayIso;
          const hasSynced = (syncedDateCounts.get(day.iso) ?? 0) > 0;
          const hasDraft = (draftDateCounts.get(day.iso) ?? 0) > 0;

          return (
            <button
              key={day.iso}
              type="button"
              onClick={() => onSelectDate(day.iso)}
              className={cn(
                "flex flex-col items-center rounded-lg py-1.5 transition-colors",
                isSelected
                  ? "bg-[var(--accent)] text-white shadow-2xs"
                  : isToday
                    ? "bg-teal-50 text-[var(--accent)] hover:bg-teal-100/70"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-[var(--foreground)]",
              )}
            >
              <span className="text-[10px] font-medium uppercase tracking-wide opacity-80">
                {day.weekdayShort}
              </span>
              <span className="mt-0.5 text-xs font-semibold tabular-nums">
                {day.dayNum}
              </span>
              <span className="mt-1 flex h-1.5 items-center gap-0.5">
                {hasSynced ? (
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      isSelected ? "bg-white" : "bg-[var(--accent)]",
                    )}
                    aria-hidden="true"
                  />
                ) : null}
                {hasDraft ? (
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      isSelected ? "bg-amber-200" : "bg-amber-500",
                    )}
                    aria-hidden="true"
                  />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {/* All-day Strip */}
      {allDayForDate.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--surface-muted)]/40 px-4 py-2">
          <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
            Seharian:
          </span>
          {allDayForDate.map((evt) => (
            <button
              key={evt.id}
              type="button"
              onClick={() => setInspectEvent(evt)}
              className="rounded-md bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-900 hover:bg-sky-200/70"
            >
              {evt.summary}
            </button>
          ))}
        </div>
      ) : null}

      {/* Legend & Live Connection Status */}
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2 text-[11px] text-[var(--muted-foreground)]">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[var(--accent)]" aria-hidden="true" />
            <span>Google Calendar</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-xs border border-dashed border-amber-600 bg-amber-100"
              aria-hidden="true"
            />
            <span>Draft Preview</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {loadingEvents ? (
            <span className="inline-flex items-center gap-1.5">
              <progress aria-label="Menyinkronkan kalender" className="loading-spinner" />
              <span>Memuat…</span>
            </span>
          ) : !calendarConnected ? (
            <span className="inline-flex items-center gap-1 text-amber-700">
              <Calendar className="h-3 w-3" aria-hidden="true" />
              <span>Preview mode</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                aria-hidden="true"
              />
              <span>{realtimeConnected ? "Realtime Sync" : "Synced"}</span>
            </span>
          )}
        </div>
      </div>

      {/* Scrollable Hourly Grid */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 overflow-y-auto px-3 py-3"
      >
        {loadingEvents && blocks.length === 0 ? (
          <div className="space-y-3 px-12 py-4" aria-busy="true" aria-label="Memuat jadwal">
            <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : (
          <div
            className="relative"
            style={{ height: `${TOTAL_HOURS * HOUR_HEIGHT_PX + 16}px` }}
          >
            {/* Interactive Hour Rows (click any empty hour to pre-fill chat!) */}
            {hours.map((hour, index) => {
              const startStr = `${String(hour).padStart(2, "0")}:00`;
              const endStr = `${String(Math.min(23, hour + 1)).padStart(2, "0")}:00`;
              return (
                <div
                  key={hour}
                  className="group absolute right-0 left-0 flex items-start"
                  style={{
                    top: `${index * HOUR_HEIGHT_PX}px`,
                    height: `${HOUR_HEIGHT_PX}px`,
                  }}
                >
                  <span className="w-12 -translate-y-2 pr-2.5 text-right text-[11px] font-medium tabular-nums text-slate-400">
                    {startStr}
                  </span>
                  <button
                    type="button"
                    onClick={() => onPickEmptySlot?.(selectedDate, startStr, endStr)}
                    title={`Jadwalkan di ${startStr}`}
                    className="flex h-full flex-1 items-start justify-end border-t border-slate-100 pr-2 pt-1 text-left transition-colors hover:bg-teal-50/40"
                  >
                    <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] opacity-0 transition-opacity group-hover:opacity-100">
                      <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>{startStr}</span>
                    </span>
                  </button>
                </div>
              );
            })}

            {/* Current Time Indicator */}
            {currentTimeIndicatorTopPx !== null ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-1 left-10 z-20 flex items-center"
                style={{ top: `${currentTimeIndicatorTopPx}px` }}
              >
                <span className="h-2.5 w-2.5 -translate-x-1 rounded-full bg-rose-500 ring-2 ring-white" />
                <div className="h-[1.5px] flex-1 bg-rose-500/80" />
              </div>
            ) : null}

            {/* Event & Draft Blocks */}
            <div className="pointer-events-none absolute top-0 right-1 bottom-0 left-12 z-10">
              {blocks.map((block) => {
                const lane = laneByBlock.get(block.id) ?? 0;
                const widthPct = 100 / totalLanes;
                const leftPct = lane * widthPct;

                const isDraft = block.kind === "draft";
                return (
                  <div
                    key={block.id}
                    style={{
                      top: `${block.topPx}px`,
                      height: `${block.heightPx}px`,
                      left: `calc(${leftPct}% + 2px)`,
                      width: `calc(${widthPct}% - 4px)`,
                    }}
                    onClick={() => {
                      if (!isDraft && block.rawEvent) {
                        setInspectEvent(block.rawEvent);
                      }
                    }}
                    role={!isDraft ? "button" : undefined}
                    tabIndex={!isDraft ? 0 : undefined}
                    onKeyDown={(e) => {
                      if (!isDraft && block.rawEvent && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        setInspectEvent(block.rawEvent);
                      }
                    }}
                    className={cn(
                      "df-enter pointer-events-auto absolute overflow-hidden rounded-lg px-2.5 py-1.5 text-xs transition-shadow",
                      isDraft
                        ? block.hasConflict
                          ? "border border-dashed border-rose-500 bg-rose-50/95 text-rose-950 shadow-xs"
                          : "border border-dashed border-amber-500 bg-amber-50/95 text-amber-950 shadow-xs"
                        : "cursor-pointer border border-teal-200 border-l-4 border-l-[var(--accent)] bg-teal-50/95 text-slate-900 hover:shadow-sm",
                    )}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <p className="truncate font-semibold leading-tight">{block.title}</p>
                      {isDraft && onSyncDraft && block.draftKey ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSyncDraft(block.draftKey!);
                          }}
                          className="shrink-0 rounded bg-amber-900/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950 hover:bg-amber-900/20"
                        >
                          Sync
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] opacity-80">
                      <span className="tabular-nums">{block.timeRange}</span>
                      {block.location ? (
                        <span className="inline-flex items-center gap-0.5 truncate">
                          <MapPin className="h-2.5 w-2.5" aria-hidden="true" />
                          {block.location}
                        </span>
                      ) : null}
                      {block.reminderMinutes ? (
                        <span className="inline-flex items-center gap-0.5">
                          <Bell className="h-2.5 w-2.5" aria-hidden="true" />
                          {block.reminderMinutes}m
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Synced Event Detail Modal */}
      <ModalDialog
        open={inspectEvent !== null}
        onClose={() => setInspectEvent(null)}
        title={inspectEvent?.summary ?? "Detail Agenda"}
      >
        {inspectEvent ? (
          <div className="space-y-4 text-sm">
            <div className="space-y-2">
              <p className="font-medium text-[var(--foreground)]">
                {inspectEvent.allDay
                  ? `Seharian: ${inspectEvent.startDate}`
                  : `${new Date(inspectEvent.start).toLocaleString("id-ID")} – ${new Date(inspectEvent.end).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="accent">{inspectEvent.timeZone}</Badge>
                {inspectEvent.reminders.map((r, i) => (
                  <Badge key={i} tone="neutral">
                    Pengingat {r.minutes}m ({r.method})
                  </Badge>
                ))}
              </div>
              {inspectEvent.location ? (
                <p className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{inspectEvent.location}</span>
                </p>
              ) : null}
              {inspectEvent.description ? (
                <p className="whitespace-pre-wrap rounded-xl bg-[var(--surface-muted)]/60 p-3 text-xs leading-relaxed text-[var(--foreground)]">
                  {inspectEvent.description}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4">
              {inspectEvent.htmlLink ? (
                <a
                  href={inspectEvent.htmlLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buka di Google Calendar</span>
                </a>
              ) : (
                <span />
              )}

              {onDeleteSyncedEvent ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void handleConfirmDelete()}
                  disabled={deleting}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{deleting ? "Menghapus…" : "Hapus Event"}</span>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </div>
  );
}
