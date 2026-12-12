import { google } from "googleapis";
import { ApiError } from "@/lib/api/response";
import {
  decryptSecret,
  encryptSecret,
  type EncryptedPayload,
} from "@/lib/auth/crypto";
import type { SessionIdentityInput } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env";
import {
  getFirestoreDb,
  googleIntegrationDocRef,
  userDocRef,
} from "@/lib/firebase/admin";

export const GOOGLE_OAUTH_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/calendar.events",
] as const;

export type IntegrationStatus = "connected" | "revoked" | "disconnected";

export interface GoogleIntegrationRecord {
  provider: "google";
  status: IntegrationStatus;
  googleEmail: string;
  scopes: string[];
  encryptedRefreshToken: EncryptedPayload | null;
  accessTokenExpiresAt: string | null;
  lastSyncedAt: string | null;
  updatedAt: string;
}

export interface GoogleIntegrationMetadata {
  provider: "google";
  status: IntegrationStatus;
  googleEmail: string | null;
  scopes: string[];
  lastSyncedAt: string | null;
  updatedAt: string | null;
}

/**
 * Instantiates a server-side Google OAuth2 client from validated environment credentials.
 */
export function createOAuth2Client() {
  const env = getServerEnv();
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "Google OAuth credentials are not configured on the server.",
      503,
    );
  }

  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI,
  );
}

/**
 * Generates the Google OAuth 2.0 authorization URL with offline access, state, and PKCE.
 */
export function buildGoogleAuthorizationUrl(params: {
  state: string;
  codeChallenge: string;
}): string {
  const oauth2Client = createOAuth2Client();
  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: [...GOOGLE_OAUTH_SCOPES],
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256" as never,
  });
}

function isRevokedTokenError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  const maybeResponse = error as {
    code?: number;
    status?: number;
    response?: { status?: number; data?: { error?: string } };
  };
  const apiError = maybeResponse?.response?.data?.error?.toLowerCase() ?? "";
  const status = maybeResponse?.status ?? maybeResponse?.response?.status ?? maybeResponse?.code;

  return (
    apiError === "invalid_grant" ||
    message.includes("invalid_grant") ||
    message.includes("token has been expired or revoked") ||
    status === 401
  );
}

/**
 * Exchanges an OAuth callback code for tokens, verifies the ID token, and persists
 * the encrypted refresh token in Firestore under users/{userId}/integrations/google.
 */
export async function exchangeOAuthCodeAndPersist(params: {
  code: string;
  codeVerifier: string;
}): Promise<SessionIdentityInput> {
  const oauth2Client = createOAuth2Client();
  const env = getServerEnv();

  const { tokens } = await oauth2Client.getToken({
    code: params.code,
    codeVerifier: params.codeVerifier,
  });

  if (!tokens.id_token) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "Google OAuth response did not include an identity token.",
      502,
    );
  }

  const ticket = await oauth2Client.verifyIdToken({
    idToken: tokens.id_token,
    audience: env.GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();

  if (!payload?.sub || !payload.email) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "Verified Google ID token is missing required user claims.",
      502,
    );
  }

  const userId = payload.sub;
  const email = payload.email;
  const name = payload.name ?? email.split("@")[0] ?? "Dayflow User";
  const pictureUrl = payload.picture ?? null;

  const db = getFirestoreDb();
  const nowIso = new Date().toISOString();

  // Upsert user profile document
  const userRef = userDocRef(db, userId);
  const existingUserSnap = await userRef.get();
  await userRef.set(
    {
      id: userId,
      email,
      name,
      pictureUrl,
      createdAt: existingUserSnap.exists
        ? (existingUserSnap.data()?.createdAt ?? nowIso)
        : nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso,
    },
    { merge: true },
  );

  // Encrypt refresh token at rest (preserve previous encrypted refresh token only if omitted on re-auth)
  const integrationRef = googleIntegrationDocRef(db, userId);
  const existingIntegrationSnap = await integrationRef.get();
  const existingRecord = existingIntegrationSnap.data() as
    | Partial<GoogleIntegrationRecord>
    | undefined;

  let encryptedRefreshToken: EncryptedPayload | null = null;
  if (tokens.refresh_token) {
    encryptedRefreshToken = encryptSecret(tokens.refresh_token);
  } else if (existingRecord?.encryptedRefreshToken) {
    encryptedRefreshToken = existingRecord.encryptedRefreshToken;
  }

  if (!encryptedRefreshToken) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "Google did not return an offline refresh token. Please remove Dayflow from your Google Account permissions and sign in again.",
      400,
    );
  }

  const grantedScopes = tokens.scope
    ? tokens.scope.split(" ").filter(Boolean)
    : [...GOOGLE_OAUTH_SCOPES];

  const integrationDoc: GoogleIntegrationRecord = {
    provider: "google",
    status: "connected",
    googleEmail: email,
    scopes: grantedScopes,
    encryptedRefreshToken,
    accessTokenExpiresAt: tokens.expiry_date
      ? new Date(tokens.expiry_date).toISOString()
      : null,
    lastSyncedAt: existingRecord?.lastSyncedAt ?? null,
    updatedAt: nowIso,
  };

  await integrationRef.set(integrationDoc);

  return {
    userId,
    email,
    name,
    pictureUrl,
  };
}

/**
 * Returns non-secret Google integration metadata for the session user.
 */
export async function getGoogleIntegrationMetadata(
  userId: string,
): Promise<GoogleIntegrationMetadata> {
  const db = getFirestoreDb();
  const snap = await googleIntegrationDocRef(db, userId).get();
  if (!snap.exists) {
    return {
      provider: "google",
      status: "disconnected",
      googleEmail: null,
      scopes: [],
      lastSyncedAt: null,
      updatedAt: null,
    };
  }

  const data = snap.data() as Partial<GoogleIntegrationRecord>;
  return {
    provider: "google",
    status: data.status ?? "disconnected",
    googleEmail: data.googleEmail ?? null,
    scopes: Array.isArray(data.scopes) ? data.scopes : [],
    lastSyncedAt: data.lastSyncedAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

/**
 * Loads and decrypts the user's refresh token, returning a ready-to-use OAuth2 client.
 * Marks integration status as "revoked" if Google rejects the refresh token.
 */
export async function getAuthorizedOAuthClient(userId: string) {
  const db = getFirestoreDb();
  const ref = googleIntegrationDocRef(db, userId);
  const snap = await ref.get();

  if (!snap.exists) {
    throw new ApiError(
      "OAUTH_REVOKED",
      "Google Calendar is not connected. Please connect your Google account.",
      401,
    );
  }

  const record = snap.data() as Partial<GoogleIntegrationRecord>;
  if (record.status === "revoked") {
    throw new ApiError(
      "OAUTH_REVOKED",
      "Google Calendar authorization was revoked. Please reconnect your Google account.",
      401,
    );
  }
  if (record.status !== "connected" || !record.encryptedRefreshToken) {
    throw new ApiError(
      "OAUTH_REVOKED",
      "Google Calendar is disconnected. Please connect your Google account.",
      401,
    );
  }

  const refreshToken = decryptSecret(record.encryptedRefreshToken);
  const oauth2Client = createOAuth2Client();
  oauth2Client.setCredentials({ refresh_token: refreshToken });

  try {
    const tokenResp = await oauth2Client.getAccessToken();
    if (!tokenResp.token) {
      throw new Error("Empty access token returned.");
    }
    return oauth2Client;
  } catch (error) {
    if (isRevokedTokenError(error)) {
      await ref.set(
        {
          status: "revoked",
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
      throw new ApiError(
        "OAUTH_REVOKED",
        "Google Calendar authorization expired or was revoked. Please reconnect your Google account.",
        401,
      );
    }
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "Unable to refresh Google OAuth access token.",
      502,
    );
  }
}

/**
 * Marks a successful Google Calendar sync timestamp in Firestore.
 */
export async function recordGoogleCalendarSync(userId: string): Promise<void> {
  const db = getFirestoreDb();
  const nowIso = new Date().toISOString();
  await googleIntegrationDocRef(db, userId).set(
    {
      lastSyncedAt: nowIso,
      updatedAt: nowIso,
    },
    { merge: true },
  );
}

/**
 * Marks the integration revoked when a Calendar API call fails with invalid_grant / 401.
 */
export async function markGoogleIntegrationRevoked(userId: string): Promise<void> {
  const db = getFirestoreDb();
  await googleIntegrationDocRef(db, userId).set(
    {
      status: "revoked",
      updatedAt: new Date().toISOString(),
    },
    { merge: true },
  );
}

/**
 * Revokes the stored Google token (best effort) and removes the encrypted refresh token from Firestore.
 */
export async function disconnectGoogleIntegration(userId: string): Promise<void> {
  const db = getFirestoreDb();
  const ref = googleIntegrationDocRef(db, userId);
  const snap = await ref.get();

  if (snap.exists) {
    const data = snap.data() as Partial<GoogleIntegrationRecord>;
    if (data.encryptedRefreshToken) {
      try {
        const refreshToken = decryptSecret(data.encryptedRefreshToken);
        const oauth2Client = createOAuth2Client();
        await oauth2Client.revokeToken(refreshToken);
      } catch {
        // Best-effort remote revocation; always clear local encrypted credentials.
      }
    }
  }

  await ref.set(
    {
      provider: "google",
      status: "disconnected",
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      updatedAt: new Date().toISOString(),
    },
    { merge: true },
  );
}

