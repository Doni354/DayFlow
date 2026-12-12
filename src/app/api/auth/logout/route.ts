import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, clearSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";

/**
 * Clears the HttpOnly application session cookie securely.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const response = apiOk({ loggedOut: true });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}

