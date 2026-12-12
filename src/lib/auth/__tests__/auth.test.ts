import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  generateOAuthState,
  generatePkcePair,
  signCookiePayload,
  verifyCookiePayload,
} from "@/lib/auth/crypto";
import {
  assertSameOrigin,
  createSessionToken,
  sanitizeReturnTo,
  verifySessionToken,
} from "@/lib/auth/session";

const TEST_ENC_KEY = Buffer.alloc(32, 9).toString("base64");
const TEST_SESSION_SECRET = "dayflow_test_session_secret_with_at_least_32_bytes";

describe("auth crypto & session security", () => {
  it("encrypts and decrypts refresh tokens with AES-256-GCM", () => {
    const refreshToken = "1//0g_test_refresh_token_value";
    const encrypted = encryptSecret(refreshToken, TEST_ENC_KEY);

    expect(encrypted.algorithm).toBe("aes-256-gcm");
    expect(encrypted.ciphertext).not.toContain(refreshToken);

    const decrypted = decryptSecret(encrypted, TEST_ENC_KEY);
    expect(decrypted).toBe(refreshToken);
  });

  it("rejects tampered AES-256-GCM authTag or ciphertext", () => {
    const encrypted = encryptSecret("1//0g_secret_token", TEST_ENC_KEY);
    const tampered = {
      ...encrypted,
      authTag: Buffer.alloc(16, 0).toString("base64url"),
    };

    expect(() => decryptSecret(tampered, TEST_ENC_KEY)).toThrow();
  });

  it("generates unique OAuth state tokens and valid PKCE pairs", () => {
    const stateA = generateOAuthState();
    const stateB = generateOAuthState();
    expect(stateA).not.toBe(stateB);
    expect(stateA.length).toBeGreaterThanOrEqual(32);

    const pkce = generatePkcePair();
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(32);
    expect(pkce.codeChallenge.length).toBeGreaterThanOrEqual(32);
    expect(pkce.codeChallenge).not.toBe(pkce.codeVerifier);
  });

  it("signs, verifies, and rejects tampered or expired session tokens", () => {
    const now = Date.now();
    const token = createSessionToken(
      {
        userId: "sub-123",
        email: "user@example.com",
        name: "Dayflow Tester",
        pictureUrl: null,
      },
      TEST_SESSION_SECRET,
      now,
    );

    const verified = verifySessionToken(token, TEST_SESSION_SECRET);
    expect(verified?.userId).toBe("sub-123");
    expect(verified?.email).toBe("user@example.com");

    // Tampered token
    expect(verifySessionToken(`${token}x`, TEST_SESSION_SECRET)).toBeNull();

    // Expired payload
    const expiredToken = signCookiePayload(
      {
        userId: "sub-123",
        email: "user@example.com",
        name: "Expired",
        pictureUrl: null,
        iat: now - 10000,
        exp: now - 1000,
      },
      TEST_SESSION_SECRET,
    );
    expect(verifyCookiePayload(expiredToken, TEST_SESSION_SECRET)).toBeNull();
  });

  it("enforces same-origin CSRF checks and safe redirect paths", () => {
    const validPost = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    expect(() => assertSameOrigin(validPost, "http://localhost:3000")).not.toThrow();

    const evilPost = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { origin: "https://evil.example.com" },
    });
    expect(() => assertSameOrigin(evilPost, "http://localhost:3000")).toThrow();

    expect(sanitizeReturnTo("/calendar")).toBe("/calendar");
    expect(sanitizeReturnTo("https://evil.com")).toBe("/");
    expect(sanitizeReturnTo("//evil.com")).toBe("/");
  });
});

