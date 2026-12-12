"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  CheckSquare,
  Clock,
  LogIn,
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
import { apiFetch, type TasksResponseData } from "@/lib/client/api";
import type { Task, TaskPriority, TaskStatus } from "@/lib/schemas";
import type { DeadlineAnalysis } from "@/lib/scheduling/engine";

function localInputToIsoWithOffset(localValue: string): string {
  const date = new Date(localValue);
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${localValue}:00${sign}${hh}:${mm}`;
}

function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const PRIORITY_TONE: Record<TaskPriority, "neutral" | "info" | "warning" | "danger"> = {
  low: "neutral",
  medium: "info",
  high: "warning",
  urgent: "danger",
};

export function TasksView() {
  const { session, loading: sessionLoading } = useSession();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineAnalysis | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [priorityFilter, setPriorityFilter] = useState<string>("");
  const [sortBy, setSortBy] = useState<"dueDate" | "priority" | "createdAt">("dueDate");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [dueDateLocal, setDueDateLocal] = useState("");
  const [syncDeadlineToCalendar, setSyncDeadlineToCalendar] = useState(true);
  const [durationMin, setDurationMin] = useState("");
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);

  const loadTasks = useCallback(async () => {
    if (!session?.authenticated) {
      setTasks([]);
      setDeadlines(null);
      return;
    }

    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ sortBy, sortOrder: "asc" });
    if (statusFilter) params.set("status", statusFilter);
    if (priorityFilter) params.set("priority", priorityFilter);

    try {
      const data = await apiFetch<TasksResponseData>(`/api/tasks?${params.toString()}`);
      setTasks(data.tasks);
      setDeadlines(data.deadlines);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks.");
    } finally {
      setLoading(false);
    }
  }, [session?.authenticated, statusFilter, priorityFilter, sortBy]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  function openCreateModal() {
    setEditingTaskId(null);
    setTitle("");
    setDescription("");
    setPriority("medium");
    setStatus("todo");
    setDueDateLocal("");
    setSyncDeadlineToCalendar(true);
    setDurationMin("");
    setCategory("");
    setFormOpen(true);
  }

  function openEditModal(task: Task) {
    setEditingTaskId(task.id);
    setTitle(task.title);
    setDescription(task.description ?? "");
    setPriority(task.priority);
    setStatus(task.status);
    setDueDateLocal(toLocalInputValue(task.dueDate));
    setDurationMin(
      task.estimatedDurationMinutes ? String(task.estimatedDurationMinutes) : "",
    );
    setCategory(task.category ?? "");
    setFormOpen(true);
  }

  async function handleSaveTask(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        priority,
        status,
        dueDate: dueDateLocal ? localInputToIsoWithOffset(dueDateLocal) : null,
        estimatedDurationMinutes: durationMin ? Number(durationMin) : null,
        category: category.trim() || null,
      };

      if (editingTaskId) {
        await apiFetch(`/api/tasks/${encodeURIComponent(editingTaskId)}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch("/api/tasks", {
          method: "POST",
          body: JSON.stringify(payload),
        });

        if (syncDeadlineToCalendar && payload.dueDate && session?.calendarConnected) {
          try {
            const startMs = Date.parse(payload.dueDate);
            const endIso = new Date(startMs + 30 * 60000).toISOString();
            await apiFetch("/api/calendar/events", {
              method: "POST",
              body: JSON.stringify({
                calendarId: "primary",
                allDay: false,
                summary: `[Deadline] ${payload.title}`,
                description: payload.description ?? `Deadline task (${payload.priority}) dari Dayflow.`,
                start: payload.dueDate,
                end: endIso,
                reminders: [{ method: "popup", minutes: 60 }],
              }),
            });
          } catch {
            // Keep task creation non-blocking if Google Calendar duplicate/error occurs
          }
        }
      }

      setFormOpen(false);
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save task.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleComplete(task: Task) {
    const nextStatus: TaskStatus =
      task.status === "completed" ? "todo" : "completed";
    try {
      await apiFetch(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update task.");
    }
  }

  async function handleDeleteTask(taskId: string) {
    try {
      await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: "DELETE",
      });
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete task.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Personal tasks and deadlines owned by Dayflow. Unscheduled tasks remain separate from
            Google Calendar.
          </p>
        </div>
        {session?.authenticated ? (
          <Button variant="primary" onClick={openCreateModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Task</span>
          </Button>
        ) : null}
      </div>

      {/* Deadline Warnings */}
      {deadlines && deadlines.warnings.length > 0 ? (
        <div className="space-y-2">
          {deadlines.warnings.map((w) => (
            <div
              key={w.code}
              className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      {/* Filter Bar */}
      <Card>
        <search>
          <form className="grid gap-3 p-4 sm:grid-cols-3">
            <div>
              <label htmlFor="filter-status" className="block text-xs font-medium text-[var(--muted-foreground)]">
                Status
              </label>
              <select
                id="filter-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
              >
                <option value="">All statuses</option>
                <option value="todo">Todo</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </div>

            <div>
              <label htmlFor="filter-priority" className="block text-xs font-medium text-[var(--muted-foreground)]">
                Priority
              </label>
              <select
                id="filter-priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
              >
                <option value="">All priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>

            <div>
              <label htmlFor="sort-tasks" className="block text-xs font-medium text-[var(--muted-foreground)]">
                Sort by
              </label>
              <select
                id="sort-tasks"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as "dueDate" | "priority" | "createdAt")
                }
                className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
              >
                <option value="dueDate">Due Date</option>
                <option value="priority">Priority</option>
                <option value="createdAt">Created Date</option>
              </select>
            </div>
          </form>
        </search>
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
        <p className="text-sm text-[var(--muted-foreground)]">Checking session…</p>
      ) : !session?.authenticated ? (
        <EmptyState
          icon={<LogIn className="h-5 w-5" aria-hidden="true" />}
          title="Sign in to manage tasks"
          description="Your personal tasks and deadlines are stored privately under your user profile in Cloud Firestore."
          action={
            <a
              href="/api/auth/google?returnTo=/tasks"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign in with Google</span>
            </a>
          }
        />
      ) : loading ? (
        <p className="text-sm text-[var(--muted-foreground)]">Loading tasks…</p>
      ) : tasks.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
          title="No matching tasks"
          description="Create a task manually or extract deadlines from natural language in AI Assistant."
          action={
            <Button variant="primary" onClick={openCreateModal}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create First Task</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => {
            const isCompleted = task.status === "completed";
            return (
              <Card key={task.id} className="p-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleComplete(task)}
                      aria-label={
                        isCompleted
                          ? `Mark "${task.title}" incomplete`
                          : `Mark "${task.title}" completed`
                      }
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        isCompleted
                          ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                          : "border-slate-300 bg-white hover:border-[var(--accent)]"
                      }`}
                    >
                      {isCompleted ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                    </button>

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm font-semibold ${
                            isCompleted ? "text-slate-400 line-through" : "text-[var(--foreground)]"
                          }`}
                        >
                          {task.title}
                        </span>
                        <Badge tone={PRIORITY_TONE[task.priority]}>{task.priority}</Badge>
                        <Badge tone="neutral">{task.status.replace("_", " ")}</Badge>
                        {task.category ? <Badge tone="accent">{task.category}</Badge> : null}
                      </div>
                      {task.description ? (
                        <p className="text-sm text-[var(--muted-foreground)]">
                          {task.description}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--muted-foreground)]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {task.dueDate
                            ? `Due ${new Date(task.dueDate).toLocaleString()}`
                            : "No deadline"}
                        </span>
                        {task.estimatedDurationMinutes ? (
                          <span>Est. {task.estimatedDurationMinutes} min</span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEditModal(task)}
                      aria-label={`Edit ${task.title}`}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteTask(task.id)}
                      aria-label={`Delete ${task.title}`}
                      className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Task Modal */}
      <ModalDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingTaskId ? "Edit Task" : "Create Task"}
        description="Tasks without scheduled times stay in Dayflow and are not added to Google Calendar."
      >
        <form onSubmit={handleSaveTask} className="space-y-4">
          <div>
            <label htmlFor="task-title" className="block text-sm font-medium">
              Title <span aria-hidden="true">*</span>
            </label>
            <input
              id="task-title"
              name="title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
            />
          </div>

          <div>
            <label htmlFor="task-desc" className="block text-sm font-medium">
              Description
            </label>
            <textarea
              id="task-desc"
              name="description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border)] p-3 text-sm"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="task-priority" className="block text-sm font-medium">
                Priority
              </label>
              <select
                id="task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>

            <div>
              <label htmlFor="task-status" className="block text-sm font-medium">
                Status
              </label>
              <select
                id="task-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              >
                <option value="todo">Todo</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="task-due" className="block text-sm font-medium">
                Due Date
              </label>
              <input
                id="task-due"
                type="datetime-local"
                value={dueDateLocal}
                onChange={(e) => setDueDateLocal(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="task-duration" className="block text-sm font-medium">
                Est. Duration (minutes)
              </label>
              <input
                id="task-duration"
                type="number"
                min={1}
                max={1440}
                value={durationMin}
                onChange={(e) => setDurationMin(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="task-category" className="block text-sm font-medium">
              Category
            </label>
            <input
              id="task-category"
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. University, Client, Personal"
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
            />
          </div>

          {!editingTaskId && dueDateLocal && session?.calendarConnected ? (
            <label className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/50 px-3 py-2.5 text-xs font-medium text-[var(--foreground)]">
              <input
                type="checkbox"
                checked={syncDeadlineToCalendar}
                onChange={(e) => setSyncDeadlineToCalendar(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>Sinkronkan deadline ini sebagai event pengingat ke Google Calendar</span>
            </label>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving…" : editingTaskId ? "Save Changes" : "Create Task"}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

