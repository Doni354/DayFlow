import { z } from "zod";
import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { updatePersistedChatTurnItem } from "@/lib/firebase/rtdb";

export const runtime = "nodejs";

const patchItemSchema = z.object({
  kind: z.enum(["event", "task"]),
  draftKey: z.string().trim().min(1),
  saved: z.boolean(),
  htmlLink: z.string().url().nullable().optional(),
});

/**
 * Updates the saved/synced status of an extracted draft item in RTDB chat history.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ turnId: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { turnId } = await context.params;
    const body = patchItemSchema.parse(await request.json());

    await updatePersistedChatTurnItem(session.userId, turnId, body);
    return apiOk({ updated: true });
  } catch (error) {
    return handleRouteError(error);
  }
}

