import { NextResponse } from "next/server";
import { ApiError, handleRouteError } from "@/lib/api/response";
import {
  clearOAuthTxCookie,
  readOAuthTxCookie,
  sanitizeReturnTo,
  setSessionCookie,
} from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env";
import { exchangeOAuthCodeAndPersist } from "@/lib/google/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectWithAuthStatus(
  baseAppUrl: string,
  returnTo: string,
  statusParams: Record<string, string>,
): NextResponse {
  const target = new URL(sanitizeReturnTo(returnTo), baseAppUrl);
  for (const [key, value] of Object.entries(statusParams)) {
    target.searchParams.set(key, value);
  }
  return NextResponse.redirect(target.toString());
}

/**
 * Handles Google OAuth 2.0 callback, validates state + PKCE, and persists encrypted refresh tokens.
 */
export async function GET(request: Request) {
  const env = getServerEnv();

  try {
    const url = new URL(request.url);
    const oauthError = url.searchParams.get("error");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");

    const tx = await readOAuthTxCookie();
    const returnTo = tx?.returnTo ?? "/";

    if (oauthError) {
      const response = redirectWithAuthStatus(env.APP_URL, returnTo, {
        authError: oauthError,
      });
      clearOAuthTxCookie(response);
      return response;
    }

    if (!tx || !state || state !== tx.state) {
      throw new ApiError(
        "FORBIDDEN",
        "Invalid or expired OAuth state. Please try signing in again.",
        403,
      );
    }

    if (!code) {
      throw new ApiError(
        "VALIDATION_ERROR",
        "Missing authorization code in Google OAuth callback.",
        400,
      );
    }

    const identity = await exchangeOAuthCodeAndPersist({
      code,
      codeVerifier: tx.codeVerifier,
    });

    const response = redirectWithAuthStatus(env.APP_URL, returnTo, {
      auth: "connected",
    });
    clearOAuthTxCookie(response);
    setSessionCookie(response, identity);
    return response;
  } catch (error) {
    if (error instanceof ApiError) {
      const response = redirectWithAuthStatus(env.APP_URL, "/", {
        authError: error.code.toLowerCase(),
      });
      clearOAuthTxCookie(response);
      return response;
    }
    return handleRouteError(error);
  }
}

