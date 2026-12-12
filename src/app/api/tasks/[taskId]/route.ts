import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { publishRealtimeSignal } from "@/lib/firebase/rtdb";
import { updateTaskInputSchema } from "@/lib/schemas";
import { deleteUserTask, updateUserTask } from "@/lib/tasks/repository";

export const runtime = "nodejs";

/**
 * Updates a task owned by the authenticated user.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { taskId } = await context.params;
    const body = await request.json();
    const input = updateTaskInputSchema.parse(body);

    const task = await updateUserTask(session.userId, taskId, input);
    await publishRealtimeSignal(session.userId, { tasksUpdatedAt: Date.now() });
    return apiOk({ task });
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * Deletes a task owned by the authenticated user.
 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { taskId } = await context.params;

    await deleteUserTask(session.userId, taskId);
    await publishRealtimeSignal(session.userId, { tasksUpdatedAt: Date.now() });
    return apiOk({ deleted: true, taskId });
  } catch (error) {
    return handleRouteError(error);
  }
}

