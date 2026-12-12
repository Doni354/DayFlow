import { apiOk, handleRouteError } from "@/lib/api/response";
import { getIntegrationReadiness, getServerEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Health check endpoint verifying service availability and non-secret integration readiness.
 */
export async function GET() {
  try {
    const env = getServerEnv();
    const integrations = getIntegrationReadiness();

    return apiOk({
      status: "ok",
      service: "dayflow",
      timestamp: new Date().toISOString(),
      defaultTimezone: env.DEFAULT_TIMEZONE,
      integrations,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

