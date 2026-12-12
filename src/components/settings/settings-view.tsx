"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, LogIn, ShieldAlert, Unplug } from "lucide-react";
import { useSession } from "@/components/layout/session-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { apiFetch, type SettingsResponseData } from "@/lib/client/api";
import {
  DEFAULT_TIMEZONE,
  REMINDER_PRESET_MINUTES,
  type ReminderMethod,
  type ReminderMinutes,
} from "@/lib/schemas";

const COMMON_TIMEZONES = [
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
  "Asia/Singapore",
  "Asia/Tokyo",
  "UTC",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
];

const WEEKDAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

export function SettingsView() {
  const { session, loading: sessionLoading, refreshSession } = useSession();

  const [timeZone, setTimeZone] = useState(DEFAULT_TIMEZONE);
  const [defaultReminderMinutes, setDefaultReminderMinutes] =
    useState<ReminderMinutes>(30);
  const [defaultReminderMethod, setDefaultReminderMethod] =
    useState<ReminderMethod>("popup");
  const [workStart, setWorkStart] = useState("09:00");
  const [workEnd, setWorkEnd] = useState("17:00");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectModalOpen, setDisconnectModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.authenticated) return;

    let cancelled = false;
    async function loadSettings() {
      setLoading(true);
      setErrorMessage(null);
      try {
        const data = await apiFetch<SettingsResponseData>("/api/settings");
        if (cancelled) return;
        setTimeZone(data.preferences.timeZone);
        setDefaultReminderMinutes(data.preferences.defaultReminderMinutes);
        setDefaultReminderMethod(data.preferences.defaultReminderMethod);
        setWorkStart(data.preferences.workingHours.start);
        setWorkEnd(data.preferences.workingHours.end);
        setDaysOfWeek(data.preferences.workingHours.daysOfWeek);
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error ? err.message : "Failed to load preferences.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [session?.authenticated]);

  function toggleDay(day: number) {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort(),
    );
  }

  async function handleSavePreferences(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (daysOfWeek.length === 0) {
      setErrorMessage("Select at least one working day.");
      return;
    }
    if (workEnd <= workStart) {
      setErrorMessage("Working hours end time must be after start time.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          timeZone,
          defaultReminderMinutes,
          defaultReminderMethod,
          workingHours: {
            start: workStart,
            end: workEnd,
            daysOfWeek,
          },
        }),
      });
      setStatusMessage("Preferences saved successfully.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to save preferences.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnectGoogle() {
    setDisconnecting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await apiFetch("/api/integrations/google", { method: "DELETE" });
      setDisconnectModalOpen(false);
      await refreshSession();
      setStatusMessage(
        "Google Calendar disconnected and stored encrypted credentials cleared.",
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to disconnect Google account.",
      );
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Manage your Google Calendar connection, timezone, default reminders, and working hours.
        </p>
      </div>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Google Account Connection */}
      <Card>
        <CardHeader
          title="Google Account & Calendar Connection"
          description="OAuth refresh tokens are stored encrypted with AES-256-GCM on the server and never sent to the browser."
        />
        <div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">Connection status</span>
              {sessionLoading ? (
                <Badge tone="neutral">Checking…</Badge>
              ) : session?.calendarConnected ? (
                <Badge tone="success">Connected</Badge>
              ) : session?.integrationStatus === "revoked" ? (
                <Badge tone="danger">Authorization Revoked</Badge>
              ) : (
                <Badge tone="warning">Disconnected</Badge>
              )}
            </div>
            <p className="text-sm text-[var(--muted-foreground)]">
              {session?.googleEmail
                ? `Linked account: ${session.googleEmail}`
                : "Sign in with Google to authorize primary calendar event sync."}
            </p>
            {session?.lastSyncedAt ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                Last synced: {new Date(session.lastSyncedAt).toLocaleString()}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href="/api/auth/google?returnTo=/settings"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-[var(--accent-hover)]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>
                {session?.calendarConnected ? "Reconnect Google" : "Connect Google Account"}
              </span>
            </a>

            {session?.authenticated && session.calendarConnected ? (
              <Button
                variant="danger"
                onClick={() => setDisconnectModalOpen(true)}
              >
                <Unplug className="h-4 w-4" aria-hidden="true" />
                <span>Disconnect</span>
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Scheduling & Notification Preferences */}
      <Card>
        <CardHeader
          title="Scheduling & Reminder Preferences"
          description="Used as defaults for AI schedule parsing, Google Calendar reminders, and free-slot calculations."
        />
        <form onSubmit={handleSavePreferences} className="space-y-6 p-5">
          {!session?.authenticated ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              Sign in with Google above to load and persist your personal preferences in Cloud
              Firestore.
            </p>
          ) : loading ? (
            <p className="text-sm text-[var(--muted-foreground)]">Loading preferences…</p>
          ) : (
            <>
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pref-timezone"
                    className="block text-sm font-medium text-[var(--foreground)]"
                  >
                    Timezone
                  </label>
                  <select
                    id="pref-timezone"
                    name="timeZone"
                    value={timeZone}
                    onChange={(e) => setTimeZone(e.target.value)}
                    className="mt-1.5 min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="pref-reminder-minutes"
                      className="block text-sm font-medium text-[var(--foreground)]"
                    >
                      Default Reminder
                    </label>
                    <select
                      id="pref-reminder-minutes"
                      name="defaultReminderMinutes"
                      value={defaultReminderMinutes}
                      onChange={(e) =>
                        setDefaultReminderMinutes(Number(e.target.value) as ReminderMinutes)
                      }
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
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
                    <label
                      htmlFor="pref-reminder-method"
                      className="block text-sm font-medium text-[var(--foreground)]"
                    >
                      Delivery Method
                    </label>
                    <select
                      id="pref-reminder-method"
                      name="defaultReminderMethod"
                      value={defaultReminderMethod}
                      onChange={(e) =>
                        setDefaultReminderMethod(e.target.value as ReminderMethod)
                      }
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
                    >
                      <option value="popup">Popup notification</option>
                      <option value="email">Email</option>
                    </select>
                  </div>
                </div>
              </div>

              <fieldset className="space-y-3 rounded-lg border border-[var(--border)] p-4">
                <legend className="px-1 text-sm font-medium text-[var(--foreground)]">
                  Working Hours
                </legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="work-start"
                      className="block text-xs font-medium text-[var(--muted-foreground)]"
                    >
                      Start Time
                    </label>
                    <input
                      id="work-start"
                      name="workStart"
                      type="time"
                      value={workStart}
                      onChange={(e) => setWorkStart(e.target.value)}
                      required
                      className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="work-end"
                      className="block text-xs font-medium text-[var(--muted-foreground)]"
                    >
                      End Time
                    </label>
                    <input
                      id="work-end"
                      name="workEnd"
                      type="time"
                      value={workEnd}
                      onChange={(e) => setWorkEnd(e.target.value)}
                      required
                      className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[var(--muted-foreground)]">
                    Working Days
                  </span>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {WEEKDAYS.map((day) => {
                      const checked = daysOfWeek.includes(day.value);
                      return (
                        <label
                          key={day.value}
                          className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                            checked
                              ? "border-[var(--accent)] bg-teal-50 text-[var(--accent)]"
                              : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted-foreground)]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDay(day.value)}
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                          <span>{day.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </fieldset>

              <div className="flex justify-end">
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? "Saving…" : "Save Preferences"}
                </Button>
              </div>
            </>
          )}
        </form>
      </Card>

      {/* Disconnect Confirmation Modal */}
      <ModalDialog
        open={disconnectModalOpen}
        onClose={() => setDisconnectModalOpen(false)}
        title="Disconnect Google Calendar?"
        description="This revokes Dayflow's stored access and deletes your encrypted Google OAuth refresh token from Firestore."
      >
        <div className="flex justify-end gap-3">
          <Button
            variant="secondary"
            onClick={() => setDisconnectModalOpen(false)}
            autoFocus
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={handleDisconnectGoogle}
            disabled={disconnecting}
          >
            {disconnecting ? "Disconnecting…" : "Disconnect Google"}
          </Button>
        </div>
      </ModalDialog>
    </div>
  );
}

