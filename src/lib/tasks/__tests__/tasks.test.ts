import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/schemas";
import { applyTaskUpdate, filterAndSortTasks } from "@/lib/tasks/repository";

const BASE_TASKS: Task[] = [
  {
    id: "t1",
    userId: "u1",
    title: "Low no due",
    description: null,
    priority: "low",
    status: "todo",
    dueDate: null,
    estimatedDurationMinutes: null,
    scheduledStart: null,
    scheduledEnd: null,
    category: null,
    createdAt: "2026-12-10T09:00:00+07:00",
    updatedAt: "2026-12-10T09:00:00+07:00",
    completedAt: null,
  },
  {
    id: "t2",
    userId: "u1",
    title: "Urgent lab report",
    description: null,
    priority: "urgent",
    status: "in_progress",
    dueDate: "2026-12-14T17:00:00+07:00",
    estimatedDurationMinutes: 120,
    scheduledStart: null,
    scheduledEnd: null,
    category: "Study",
    createdAt: "2026-12-11T09:00:00+07:00",
    updatedAt: "2026-12-11T09:00:00+07:00",
    completedAt: null,
  },
  {
    id: "t3",
    userId: "u1",
    title: "High priority earlier due",
    description: null,
    priority: "high",
    status: "todo",
    dueDate: "2026-12-13T10:00:00+07:00",
    estimatedDurationMinutes: 60,
    scheduledStart: null,
    scheduledEnd: null,
    category: "Work",
    createdAt: "2026-12-12T09:00:00+07:00",
    updatedAt: "2026-12-12T09:00:00+07:00",
    completedAt: null,
  },
];

describe("task filtering, sorting, and state transitions", () => {
  it("filters by status and priority and sorts dueDate ascending with nulls last", () => {
    const sorted = filterAndSortTasks(BASE_TASKS, {
      sortBy: "dueDate",
      sortOrder: "asc",
    });
    expect(sorted.map((t) => t.id)).toEqual(["t3", "t2", "t1"]);

    const filtered = filterAndSortTasks(BASE_TASKS, {
      status: "todo",
      priority: "high",
      sortBy: "dueDate",
      sortOrder: "asc",
    });
    expect(filtered.map((t) => t.id)).toEqual(["t3"]);
  });

  it("sets completedAt when marking completed and clears it when reopened", () => {
    const completed = applyTaskUpdate(
      BASE_TASKS[0]!,
      { status: "completed" },
      "2026-12-12T15:00:00+07:00",
    );
    expect(completed.status).toBe("completed");
    expect(completed.completedAt).toBe("2026-12-12T15:00:00+07:00");

    const reopened = applyTaskUpdate(
      completed,
      { status: "todo" },
      "2026-12-12T16:00:00+07:00",
    );
    expect(reopened.status).toBe("todo");
    expect(reopened.completedAt).toBeNull();
  });
});

