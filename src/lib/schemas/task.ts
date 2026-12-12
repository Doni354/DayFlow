import { z } from "zod";
import { isoDateTimeSchema } from "@/lib/schemas/common";

export const taskPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);

export const taskStatusSchema = z.enum([
  "todo",
  "in_progress",
  "completed",
  "archived",
]);

const taskBaseFields = {
  id: z.string().trim().min(1),
  userId: z.string().trim().min(1),
  title: z.string().trim().min(1, "Task title is required.").max(200),
  description: z.string().trim().max(4000).nullable().default(null),
  priority: taskPrioritySchema.default("medium"),
  status: taskStatusSchema.default("todo"),
  dueDate: isoDateTimeSchema.nullable().default(null),
  estimatedDurationMinutes: z.number().int().min(1).max(1440).nullable().default(null),
  scheduledStart: isoDateTimeSchema.nullable().default(null),
  scheduledEnd: isoDateTimeSchema.nullable().default(null),
  category: z.string().trim().min(1).max(60).nullable().default(null),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  completedAt: isoDateTimeSchema.nullable().default(null),
};

function validateScheduledWindow(
  value: { scheduledStart?: string | null; scheduledEnd?: string | null },
  ctx: z.RefinementCtx,
): void {
  const hasStart = Boolean(value.scheduledStart);
  const hasEnd = Boolean(value.scheduledEnd);

  if (hasStart !== hasEnd) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [hasStart ? "scheduledEnd" : "scheduledStart"],
      message: "Both scheduledStart and scheduledEnd must be provided together.",
    });
    return;
  }

  if (value.scheduledStart && value.scheduledEnd) {
    const startMs = Date.parse(value.scheduledStart);
    const endMs = Date.parse(value.scheduledEnd);
    if (endMs <= startMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scheduledEnd"],
        message: "scheduledEnd must be after scheduledStart.",
      });
    }
  }
}

export const taskSchema = z.object(taskBaseFields).superRefine(validateScheduledWindow);

export const createTaskInputSchema = z
  .object({
    title: z.string().trim().min(1, "Task title is required.").max(200),
    description: z.string().trim().max(4000).nullable().optional(),
    priority: taskPrioritySchema.default("medium"),
    status: taskStatusSchema.default("todo"),
    dueDate: isoDateTimeSchema.nullable().optional(),
    estimatedDurationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
    scheduledStart: isoDateTimeSchema.nullable().optional(),
    scheduledEnd: isoDateTimeSchema.nullable().optional(),
    category: z.string().trim().min(1).max(60).nullable().optional(),
  })
  .superRefine(validateScheduledWindow);

export const updateTaskInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    priority: taskPrioritySchema.optional(),
    status: taskStatusSchema.optional(),
    dueDate: isoDateTimeSchema.nullable().optional(),
    estimatedDurationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
    scheduledStart: isoDateTimeSchema.nullable().optional(),
    scheduledEnd: isoDateTimeSchema.nullable().optional(),
    category: z.string().trim().min(1).max(60).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.scheduledStart !== undefined || value.scheduledEnd !== undefined) {
      validateScheduledWindow(value, ctx);
    }
  });

export const taskQuerySchema = z.object({
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  sortBy: z.enum(["dueDate", "createdAt", "priority"]).default("dueDate"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

export type TaskPriority = z.infer<typeof taskPrioritySchema>;
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type Task = z.infer<typeof taskSchema>;
export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskInputSchema>;
export type TaskQuery = z.infer<typeof taskQuerySchema>;

