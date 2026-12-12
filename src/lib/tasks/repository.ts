import crypto from "node:crypto";
import { ApiError } from "@/lib/api/response";
import { getFirestoreDb, tasksCollectionRef } from "@/lib/firebase/admin";
import {
  taskSchema,
  type CreateTaskInput,
  type Task,
  type TaskPriority,
  type TaskQuery,
  type UpdateTaskInput,
} from "@/lib/schemas";

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Filters and sorts tasks deterministically according to TaskQuery.
 */
export function filterAndSortTasks(tasks: Task[], query: TaskQuery): Task[] {
  const filtered = tasks.filter((task) => {
    if (query.status && task.status !== query.status) return false;
    if (query.priority && task.priority !== query.priority) return false;
    return true;
  });

  const direction = query.sortOrder === "desc" ? -1 : 1;

  return filtered.sort((a, b) => {
    if (query.sortBy === "priority") {
      const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (diff !== 0) return diff * direction;
    } else if (query.sortBy === "createdAt") {
      const diff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
      if (diff !== 0) return diff * direction;
    } else {
      // dueDate sort places tasks without dueDate at the bottom in ascending order
      const aDue = a.dueDate ? Date.parse(a.dueDate) : null;
      const bDue = b.dueDate ? Date.parse(b.dueDate) : null;
      if (aDue === null && bDue !== null) return 1;
      if (aDue !== null && bDue === null) return -1;
      if (aDue !== null && bDue !== null && aDue !== bDue) {
        return (aDue - bDue) * direction;
      }
    }

    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

/**
 * Pure helper applying a validated UpdateTaskInput patch and managing completedAt transitions.
 */
export function applyTaskUpdate(
  existing: Task,
  patch: UpdateTaskInput,
  nowIso: string = new Date().toISOString(),
): Task {
  const nextStatus = patch.status ?? existing.status;
  let completedAt = existing.completedAt;

  if (patch.status === "completed" && existing.status !== "completed") {
    completedAt = nowIso;
  } else if (patch.status && patch.status !== "completed") {
    completedAt = null;
  }

  return taskSchema.parse({
    ...existing,
    ...patch,
    status: nextStatus,
    completedAt,
    updatedAt: nowIso,
  });
}

/**
 * Lists tasks belonging strictly to the authenticated user.
 */
export async function listUserTasks(userId: string, query: TaskQuery): Promise<Task[]> {
  const db = getFirestoreDb();
  const snapshot = await tasksCollectionRef(db, userId).get();

  const tasks: Task[] = [];
  for (const doc of snapshot.docs) {
    const parsed = taskSchema.safeParse(doc.data());
    if (parsed.success && parsed.data.userId === userId) {
      tasks.push(parsed.data);
    }
  }

  return filterAndSortTasks(tasks, query);
}

/**
 * Reads a single task owned by userId or throws NOT_FOUND / FORBIDDEN.
 */
export async function getUserTask(userId: string, taskId: string): Promise<Task> {
  const db = getFirestoreDb();
  const doc = await tasksCollectionRef(db, userId).doc(taskId).get();
  if (!doc.exists) {
    throw new ApiError("NOT_FOUND", "Task not found.", 404);
  }

  const parsed = taskSchema.safeParse(doc.data());
  if (!parsed.success) {
    throw new ApiError("INTERNAL_ERROR", "Stored task data is invalid.", 500);
  }
  if (parsed.data.userId !== userId) {
    throw new ApiError("FORBIDDEN", "You do not have access to this task.", 403);
  }
  return parsed.data;
}

/**
 * Creates a new task in Firestore under users/{userId}/tasks/{taskId}.
 */
export async function createUserTask(
  userId: string,
  input: CreateTaskInput,
): Promise<Task> {
  const db = getFirestoreDb();
  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();

  const task = taskSchema.parse({
    id,
    userId,
    title: input.title,
    description: input.description ?? null,
    priority: input.priority,
    status: input.status,
    dueDate: input.dueDate ?? null,
    estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
    scheduledStart: input.scheduledStart ?? null,
    scheduledEnd: input.scheduledEnd ?? null,
    category: input.category ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: input.status === "completed" ? nowIso : null,
  });

  await tasksCollectionRef(db, userId).doc(id).set(task);
  return task;
}

/**
 * Updates an existing task owned by userId.
 */
export async function updateUserTask(
  userId: string,
  taskId: string,
  input: UpdateTaskInput,
): Promise<Task> {
  const existing = await getUserTask(userId, taskId);
  const updated = applyTaskUpdate(existing, input);

  const db = getFirestoreDb();
  await tasksCollectionRef(db, userId).doc(taskId).set(updated);
  return updated;
}

/**
 * Deletes a task owned by userId.
 */
export async function deleteUserTask(userId: string, taskId: string): Promise<void> {
  await getUserTask(userId, taskId);
  const db = getFirestoreDb();
  await tasksCollectionRef(db, userId).doc(taskId).delete();
}

