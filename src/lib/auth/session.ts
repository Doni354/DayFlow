import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError } from "@/lib/api/response";
import { signCookiePayload, verifyCookiePayload } from "@/lib/auth/crypto";
import { getServerEnv } from "@/lib/env";

export const SESSION_COOKIE_NAME = "dayflow_session";
export const OAUTH_TX_COOKIE_NAME = "dayflow_oauth_tx";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OAUTH_TX_TTL_MS = 10 * 60 * 1000;

export const sessionUserSchema = z.object({
  userId: z.string().trim().min(1),
  email: z.string().trim().email(),
  name: z.string().trim().min(1),
  pictureUrl: z.string().url().nullable().default(null),
  iat: z.number().int(),
  exp: z.number().int(),
});

export const oauthTransactionSchema = z.object({
  state: z.string().trim().min(16),
  codeVerifier: z.string().trim().min(32),
  returnTo: z.string().trim().min(1).default("/"),
  exp: z.number().int(),
});

export type SessionUser = z.infer<typeof sessionUserSchema>;
export type OAuthTransaction = z.infer<typeof oauthTransactionSchema>;

export interface SessionIdentityInput {
  userId: string;
  email: string;
  name: string;
  pictureUrl: string | null;
}

function isProductionCookie(): boolean {
  return getServerEnv().NODE_ENV === "production";
}

/**
 * Creates a signed session token for the given user identity.
 */
export function createSessionToken(
  identity: SessionIdentityInput,
  secret?: string,
  nowMs: number = Date.now(),
): string {
  const payload = sessionUserSchema.parse({
    ...identity,
    iat: nowMs,
    exp: nowMs + SESSION_TTL_MS,
  });
  return signCookiePayload(payload, secret);
}

/**
 * Verifies a signed session token and validates its schema.
 */
export function verifySessionToken(
  token: string | undefined,
  secret?: string,
): SessionUser | null {
  const raw = verifyCookiePayload<unknown>(token, secret);
  if (!raw) return null;
  const parsed = sessionUserSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Sets the HttpOnly session cookie on a NextResponse.
 */
export function setSessionCookie(
  response: NextResponse,
  identity: SessionIdentityInput,
): void {
  const token = createSessionToken(identity);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionCookie(),
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

/**
 * Clears the session cookie from a NextResponse.
 */
export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionCookie(),
    path: "/",
    maxAge: 0,
  });
}

/**
 * Stores OAuth state and PKCE verifier in a short-lived HttpOnly cookie.
 */
export function setOAuthTxCookie(
  response: NextResponse,
  tx: Omit<OAuthTransaction, "exp">,
): void {
  const payload = oauthTransactionSchema.parse({
    ...tx,
    exp: Date.now() + OAUTH_TX_TTL_MS,
  });
  const token = signCookiePayload(payload);
  response.cookies.set(OAUTH_TX_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionCookie(),
    path: "/",
    maxAge: Math.floor(OAUTH_TX_TTL_MS / 1000),
  });
}

/**
 * Reads and verifies the short-lived OAuth transaction cookie.
 */
export async function readOAuthTxCookie(): Promise<OAuthTransaction | null> {
  const store = await cookies();
  const raw = store.get(OAUTH_TX_COOKIE_NAME)?.value;
  const verified = verifyCookiePayload<unknown>(raw);
  if (!verified) return null;
  const parsed = oauthTransactionSchema.safeParse(verified);
  return parsed.success ? parsed.data : null;
}

/**
 * Clears the OAuth transaction cookie.
 */
export function clearOAuthTxCookie(response: NextResponse): void {
  response.cookies.set(OAUTH_TX_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionCookie(),
    path: "/",
    maxAge: 0,
  });
}

/**
 * Reads and verifies the current authenticated user from request cookies.
 */
export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

/**
 * Requires an authenticated session, throwing 401 UNAUTHORIZED when absent or invalid.
 */
export async function requireSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    throw new ApiError("UNAUTHORIZED", "Authentication required.", 401);
  }
  return session;
}

/**
 * Verifies same-origin Origin/Referer headers on mutating endpoints to mitigate CSRF.
 */
export function assertSameOrigin(request: Request, configuredAppUrl?: string): void {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return;
  }

  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");
  const sourceHeader = originHeader ?? refererHeader;

  if (!sourceHeader) {
    // Allow same-site browser/server calls only when Sec-Fetch-Site is explicitly same-origin
    const fetchSite = request.headers.get("sec-fetch-site");
    if (fetchSite === "same-origin") {
      return;
    }
    throw new ApiError(
      "FORBIDDEN",
      "Missing Origin header on state-changing request.",
      403,
    );
  }

  let sourceOrigin: string;
  try {
    sourceOrigin = new URL(sourceHeader).origin;
  } catch {
    throw new ApiError("FORBIDDEN", "Invalid Origin header.", 403);
  }

  const allowedOrigins = new Set<string>();
  const appUrl = configuredAppUrl ?? getServerEnv().APP_URL;
  try {
    allowedOrigins.add(new URL(appUrl).origin);
  } catch {
    // Ignore malformed fallback
  }

  const hostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const protoHeader = request.headers.get("x-forwarded-proto") ?? (appUrl.startsWith("https://") ? "https" : "http");
  if (hostHeader) {
    allowedOrigins.add(`${protoHeader}://${hostHeader}`);
  }

  try {
    allowedOrigins.add(new URL(request.url).origin);
  } catch {
    // Ignore malformed request URL
  }

  if (!allowedOrigins.has(sourceOrigin)) {
    throw new ApiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
}

/**
 * Sanitizes an internal redirect target to prevent open-redirect vulnerabilities.
 */
export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  return trimmed;
}

