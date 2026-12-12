import { NextResponse } from "next/server";
import { handleRouteError } from "@/lib/api/response";
import { generateOAuthState, generatePkcePair } from "@/lib/auth/crypto";
import { sanitizeReturnTo, setOAuthTxCookie } from "@/lib/auth/session";
import { buildGoogleAuthorizationUrl } from "@/lib/google/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Initiates the server-side Google OAuth 2.0 flow with state and PKCE.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"));

    const state = generateOAuthState();
    const { codeVerifier, codeChallenge } = generatePkcePair();

    const authUrl = buildGoogleAuthorizationUrl({ state, codeChallenge });
    const response = NextResponse.redirect(authUrl);
    setOAuthTxCookie(response, { state, codeVerifier, returnTo });
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}

