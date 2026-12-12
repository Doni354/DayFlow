import { afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalSessionSecret = process.env.SESSION_SECRET;

  afterEach(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }

    if (originalSessionSecret === undefined) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = originalSessionSecret;
    }
  });

  it("returns 200 OK with readiness booleans and never leaks secrets", async () => {
    process.env.GEMINI_API_KEY = "AQ.super_secret_gemini_key_do_not_leak";
    process.env.SESSION_SECRET = "super_secret_session_value_at_least_32_chars";

    const response = await GET();
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe("ok");
    expect(body.data.service).toBe("dayflow");
    expect(body.data.defaultTimezone).toBe("Asia/Jakarta");
    expect(body.data.integrations.geminiConfigured).toBe(true);

    const rawText = JSON.stringify(body);
    expect(rawText).not.toContain("AQ.super_secret_gemini_key_do_not_leak");
    expect(rawText).not.toContain("super_secret_session_value_at_least_32_chars");
  });
});

