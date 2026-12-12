import crypto from "node:crypto";
import { ApiError } from "@/lib/api/response";
import { getServerEnv } from "@/lib/env";

export interface EncryptedPayload {
  algorithm: "aes-256-gcm";
  keyVersion: number;
  iv: string;
  authTag: string;
  ciphertext: string;
}

/**
 * Decodes a 32-byte AES-256 key from either 64 hex chars or 32-byte base64.
 */
export function parseAes256Key(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  const decoded = Buffer.from(trimmed, "base64");
  if (
    decoded.length !== 32 ||
    decoded.toString("base64").replace(/=+$/, "") !== trimmed.replace(/=+$/, "")
  ) {
    throw new ApiError(
      "INTERNAL_ERROR",
      "TOKEN_ENCRYPTION_KEY must be a 32-byte base64 string or 64-character hex string.",
      500,
    );
  }
  return decoded;
}

function resolveTokenEncryptionKey(explicitKey?: string): Buffer {
  const raw = explicitKey ?? getServerEnv().TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "TOKEN_ENCRYPTION_KEY is not configured.",
      503,
    );
  }
  return parseAes256Key(raw);
}

/**
 * Encrypts sensitive plaintext (such as an OAuth refresh token) using AES-256-GCM.
 */
export function encryptSecret(plaintext: string, rawKey?: string): EncryptedPayload {
  const key = resolveTokenEncryptionKey(rawKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    algorithm: "aes-256-gcm",
    keyVersion: 1,
    iv: iv.toString("base64url"),
    authTag: authTag.toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
  };
}

/**
 * Decrypts an AES-256-GCM payload and verifies its authentication tag.
 */
export function decryptSecret(payload: EncryptedPayload, rawKey?: string): string {
  if (payload.algorithm !== "aes-256-gcm") {
    throw new ApiError("INTERNAL_ERROR", "Unsupported encryption algorithm.", 500);
  }
  const key = resolveTokenEncryptionKey(rawKey);
  const iv = Buffer.from(payload.iv, "base64url");
  const authTag = Buffer.from(payload.authTag, "base64url");
  const ciphertext = Buffer.from(payload.ciphertext, "base64url");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    throw new ApiError(
      "INTERNAL_ERROR",
      "Failed to decrypt stored credential.",
      500,
    );
  }
}

/**
 * Generates a high-entropy OAuth state parameter.
 */
export function generateOAuthState(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Generates an RFC 7636 PKCE verifier and S256 code challenge pair.
 */
export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

function resolveSessionSecret(explicitSecret?: string): string {
  const secret = explicitSecret ?? getServerEnv().SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new ApiError(
      "EXTERNAL_API_ERROR",
      "SESSION_SECRET must be configured and at least 32 characters long.",
      503,
    );
  }
  return secret;
}

/**
 * Signs a JSON-serializable payload with HMAC-SHA256 for HttpOnly cookie storage.
 */
export function signCookiePayload(payload: object, explicitSecret?: string): string {
  const secret = resolveSessionSecret(explicitSecret);
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed cookie token and checks numeric `exp` if present.
 */
export function verifyCookiePayload<T>(
  token: string | undefined,
  explicitSecret?: string,
): T | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  let secret: string;
  try {
    secret = resolveSessionSecret(explicitSecret);
  } catch {
    return null;
  }

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  const actualBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T & {
      exp?: number;
    };
    if (typeof parsed.exp === "number" && Date.now() >= parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

