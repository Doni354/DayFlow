import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiError, apiError, apiOk, handleRouteError } from "@/lib/api/response";

describe("API response helpers", () => {
  it("builds standard success envelopes", async () => {
    const response = apiOk({ hello: "dayflow" }, { status: 201, meta: { count: 1 } });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toEqual({
      ok: true,
      data: { hello: "dayflow" },
      meta: { count: 1 },
    });
  });

  it("builds standard error envelopes", async () => {
    const response = apiError("UNAUTHORIZED", "Authentication required.", 401);
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toEqual({
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      },
    });
  });

  it("maps ZodError to 400 VALIDATION_ERROR", async () => {
    const parsed = z.object({ title: z.string().min(1) }).safeParse({ title: "" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const response = handleRouteError(parsed.error);
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.details).toBeDefined();
    }
  });

  it("maps ApiError to its declared status and code", async () => {
    const err = new ApiError("OAUTH_REVOKED", "Google authorization was revoked.", 401);
    const response = handleRouteError(err);
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toEqual({
      ok: false,
      error: {
        code: "OAUTH_REVOKED",
        message: "Google authorization was revoked.",
      },
    });
  });

  it("sanitizes unknown internal errors without leaking raw messages", async () => {
    const response = handleRouteError(new Error("SENSITIVE_DB_CONNECTION_STRING_LEAK"));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toEqual({
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      },
    });
    expect(JSON.stringify(body)).not.toContain("SENSITIVE_DB_CONNECTION_STRING_LEAK");
  });
});

