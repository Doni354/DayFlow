import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { clearChatTurns, listChatTurns } from "@/lib/firebase/rtdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Loads the authenticated user's persisted schedule chat history from Firebase RTDB.
 */
export async function GET() {
  try {
    const session = await requireSession();
    const turns = await listChatTurns(session.userId);
    return apiOk({ turns });
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * Clears the authenticated user's persisted schedule chat history.
 */
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    await clearChatTurns(session.userId);
    return apiOk({ cleared: true });
  } catch (error) {
    return handleRouteError(error);
  }
}

