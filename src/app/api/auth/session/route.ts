import { apiOk, handleRouteError } from "@/lib/api/response";
import { getSession } from "@/lib/auth/session";
import { getIntegrationReadiness } from "@/lib/env";
import { getGoogleIntegrationMetadata } from "@/lib/google/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Returns the authenticated user session and non-secret Google Calendar connection status.
 */
export async function GET() {
  try {
    const readiness = getIntegrationReadiness();
    const session = await getSession();

    if (!session) {
      return apiOk({
        authenticated: false,
        user: null,
        calendarConnected: false,
        integrationStatus: "disconnected" as const,
        googleEmail: null,
        lastSyncedAt: null,
        readiness,
      });
    }

    let integrationStatus: "connected" | "revoked" | "disconnected" = "disconnected";
    let googleEmail: string | null = null;
    let lastSyncedAt: string | null = null;

    if (readiness.firebaseAdminConfigured || process.env.GOOGLE_CLOUD_PROJECT) {
      try {
        const meta = await getGoogleIntegrationMetadata(session.userId);
        integrationStatus = meta.status;
        googleEmail = meta.googleEmail;
        lastSyncedAt = meta.lastSyncedAt;
      } catch {
        // Keep session active even if Firestore integration lookup is temporarily unavailable.
      }
    }

    return apiOk({
      authenticated: true,
      user: {
        userId: session.userId,
        email: session.email,
        name: session.name,
        pictureUrl: session.pictureUrl,
      },
      calendarConnected: integrationStatus === "connected",
      integrationStatus,
      googleEmail,
      lastSyncedAt,
      readiness,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

