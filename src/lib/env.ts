import { z } from "zod";

export const DEFAULT_TIMEZONE = "Asia/Jakarta";

/**
 * Validates that a string is a valid IANA time zone identifier supported by Intl.DateTimeFormat.
 */
export function isValidIanaTimeZone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

const optionalNonEmptyString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

const ianaTimeZoneEnvSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : DEFAULT_TIMEZONE))
  .refine(isValidIanaTimeZone, {
    message: "DEFAULT_TIMEZONE must be a valid IANA time zone (e.g. Asia/Jakarta)",
  });

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_FIREBASE_API_KEY: optionalNonEmptyString,
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: optionalNonEmptyString,
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: optionalNonEmptyString,
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: optionalNonEmptyString,
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: optionalNonEmptyString,
  NEXT_PUBLIC_FIREBASE_APP_ID: optionalNonEmptyString,
  NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: optionalNonEmptyString,
  NEXT_PUBLIC_FIREBASE_DATABASE_URL: optionalNonEmptyString,
});

export const serverEnvSchema = publicEnvSchema.extend({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : "http://localhost:3000"))
    .pipe(z.string().url()),
  DEFAULT_TIMEZONE: ianaTimeZoneEnvSchema,
  GOOGLE_CLOUD_PROJECT: optionalNonEmptyString,
  FIREBASE_DATABASE_URL: optionalNonEmptyString,
  FIREBASE_SERVICE_ACCOUNT_KEY: optionalNonEmptyString,
  GOOGLE_APPLICATION_CREDENTIALS: optionalNonEmptyString,
  K_SERVICE: optionalNonEmptyString,
  GOOGLE_CLIENT_ID: optionalNonEmptyString,
  GOOGLE_CLIENT_SECRET: optionalNonEmptyString,
  GOOGLE_REDIRECT_URI: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .pipe(z.string().url().optional()),
  TOKEN_ENCRYPTION_KEY: optionalNonEmptyString,
  SESSION_SECRET: optionalNonEmptyString,
  GEMINI_API_KEY: optionalNonEmptyString,
  GEMINI_MODEL: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : "gemini-4-hydrogen")),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export interface IntegrationReadiness {
  firebasePublicConfigured: boolean;
  firebaseAdminConfigured: boolean;
  googleOAuthConfigured: boolean;
  securitySecretsConfigured: boolean;
  geminiConfigured: boolean;
}

/**
 * Checks whether a key string encodes a valid 32-byte AES-256 key (64 hex chars or 32-byte base64).
 */
export function isValidAes256Key(rawKey: string | undefined): boolean {
  if (!rawKey) return false;
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return true;
  }
  try {
    const decoded = Buffer.from(trimmed, "base64");
    return decoded.length === 32 && decoded.toString("base64").replace(/=+$/, "") === trimmed.replace(/=+$/, "");
  } catch {
    return false;
  }
}

/**
 * Parses public NEXT_PUBLIC_* environment variables using strict Zod validation.
 */
export function getPublicEnv(source: Record<string, string | undefined> = process.env): PublicEnv {
  return publicEnvSchema.parse({
    NEXT_PUBLIC_FIREBASE_API_KEY: source.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: source.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: source.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: source.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: source.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: source.NEXT_PUBLIC_FIREBASE_APP_ID,
    NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: source.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
    NEXT_PUBLIC_FIREBASE_DATABASE_URL: source.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
  });
}

/**
 * Parses server-side and public environment variables using strict Zod validation.
 */
export function getServerEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  return serverEnvSchema.parse(source);
}

/**
 * Computes boolean-only readiness flags for external integrations without exposing secret values.
 */
export function getIntegrationReadiness(
  source: Record<string, string | undefined> = process.env,
): IntegrationReadiness {
  const env = getServerEnv(source);

  const firebasePublicConfigured = Boolean(
    env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      env.NEXT_PUBLIC_FIREBASE_APP_ID,
  );

  const firebaseAdminConfigured = Boolean(
    env.GOOGLE_CLOUD_PROJECT &&
      (env.FIREBASE_SERVICE_ACCOUNT_KEY ||
        env.GOOGLE_APPLICATION_CREDENTIALS ||
        env.K_SERVICE),
  );

  const googleOAuthConfigured = Boolean(
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI,
  );

  const securitySecretsConfigured = Boolean(
    isValidAes256Key(env.TOKEN_ENCRYPTION_KEY) &&
      env.SESSION_SECRET &&
      env.SESSION_SECRET.length >= 32,
  );

  const geminiConfigured = Boolean(env.GEMINI_API_KEY);

  return {
    firebasePublicConfigured,
    firebaseAdminConfigured,
    googleOAuthConfigured,
    securitySecretsConfigured,
    geminiConfigured,
  };
}

