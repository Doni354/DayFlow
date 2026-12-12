import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { publishRealtimeSignal } from "@/lib/firebase/rtdb";
import { createTaskInputSchema, taskQuerySchema } from "@/lib/schemas";
import { analyzeDeadlines } from "@/lib/scheduling/engine";
import { createUserTask, listUserTasks } from "@/lib/tasks/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lists tasks owned by the authenticated user with filtering, sorting, and deadline analysis.
 */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const query = taskQuerySchema.parse({
      status: url.searchParams.get("status") ?? undefined,
      priority: url.searchParams.get("priority") ?? undefined,
      sortBy: url.searchParams.get("sortBy") ?? "dueDate",
      sortOrder: url.searchParams.get("sortOrder") ?? "asc",
    });

    const tasks = await listUserTasks(session.userId, query);
    const deadlines = analyzeDeadlines(tasks);

    return apiOk(
      { tasks, deadlines },
      { meta: { count: tasks.length } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * Creates a personal task owned by the authenticated user.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const body = await request.json();
    const input = createTaskInputSchema.parse(body);

    const task = await createUserTask(session.userId, input);
    await publishRealtimeSignal(session.userId, { tasksUpdatedAt: Date.now() });
    return apiOk({ task }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

