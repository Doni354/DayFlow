import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMEZONE,
  getIntegrationReadiness,
  getServerEnv,
  isValidAes256Key,
} from "@/lib/env";

describe("env validation", () => {
  it("defaults DEFAULT_TIMEZONE to Asia/Jakarta when unset", () => {
    const env = getServerEnv({});
    expect(env.DEFAULT_TIMEZONE).toBe(DEFAULT_TIMEZONE);
    expect(env.DEFAULT_TIMEZONE).toBe("Asia/Jakarta");
  });

  it("rejects invalid IANA timezones", () => {
    expect(() =>
      getServerEnv({
        DEFAULT_TIMEZONE: "Mars/Olympus_Mons",
      }),
    ).toThrow();
  });

  it("accepts Gemini API keys regardless of prefix format", () => {
    const aqKey = "AQ.test_key_placeholder_123456";
    const aizaKey = "AIzaTestPlaceholder123456";

    expect(getServerEnv({ GEMINI_API_KEY: aqKey }).GEMINI_API_KEY).toBe(aqKey);
    expect(getServerEnv({ GEMINI_API_KEY: aizaKey }).GEMINI_API_KEY).toBe(aizaKey);
  });

  it("validates AES-256 keys (32-byte base64 and 64-char hex)", () => {
    const validBase64 = Buffer.alloc(32, 7).toString("base64");
    const validHex = "a".repeat(64);

    expect(isValidAes256Key(validBase64)).toBe(true);
    expect(isValidAes256Key(validHex)).toBe(true);
    expect(isValidAes256Key("too-short")).toBe(false);
    expect(isValidAes256Key(undefined)).toBe(false);
  });

  it("computes boolean-only integration readiness without exposing secrets", () => {
    const readiness = getIntegrationReadiness({
      NEXT_PUBLIC_FIREBASE_API_KEY: "pub-key",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "dayflow.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "dayflow-test",
      NEXT_PUBLIC_FIREBASE_APP_ID: "1:123:web:abc",
      GOOGLE_CLOUD_PROJECT: "dayflow-test",
      GEMINI_API_KEY: "AQ.secret_test_value",
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      SESSION_SECRET: "s".repeat(32),
    });

    expect(readiness).toEqual({
      firebasePublicConfigured: true,
      firebaseAdminConfigured: false,
      googleOAuthConfigured: false,
      securitySecretsConfigured: true,
      geminiConfigured: true,
    });

    const serialized = JSON.stringify(readiness);
    expect(serialized).not.toContain("AQ.secret_test_value");
    expect(serialized).not.toContain("pub-key");
  });
});

