import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { getGoogleIntegrationMetadata } from "@/lib/google/oauth";
import { updatePreferencesInputSchema } from "@/lib/schemas";
import {
  getUserPreferences,
  updateUserPreferences,
} from "@/lib/settings/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Returns the authenticated user's preferences and Google connection metadata.
 */
export async function GET() {
  try {
    const session = await requireSession();
    const [preferences, integration] = await Promise.all([
      getUserPreferences(session.userId),
      getGoogleIntegrationMetadata(session.userId),
    ]);

    return apiOk({ preferences, integration });
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * Updates the authenticated user's preferences (timezone, reminders, working hours).
 */
export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const body = await request.json();
    const input = updatePreferencesInputSchema.parse(body);

    const preferences = await updateUserPreferences(session.userId, input);
    return apiOk({ preferences });
  } catch (error) {
    return handleRouteError(error);
  }
}

