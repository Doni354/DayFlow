import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { disconnectGoogleIntegration } from "@/lib/google/oauth";

export const runtime = "nodejs";

/**
 * Disconnects Google Calendar integration, revokes token best-effort, and clears encrypted token.
 */
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    await disconnectGoogleIntegration(session.userId);
    return apiOk({ disconnected: true });
  } catch (error) {
    return handleRouteError(error);
  }
}

