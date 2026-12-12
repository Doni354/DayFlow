import { beforeEach, describe, expect, it } from "vitest";
import {
  checkRateLimit,
  getClientIp,
  resetRateLimitBuckets,
} from "@/lib/api/rate-limit";

describe("rate limiter", () => {
  beforeEach(() => {
    resetRateLimitBuckets();
  });

  it("allows requests within window and blocks excess requests until window resets", () => {
    const start = 1_000_000;
    expect(checkRateLimit("parse:1.2.3.4", 2, 60_000, start).allowed).toBe(true);
    expect(checkRateLimit("parse:1.2.3.4", 2, 60_000, start + 1000).allowed).toBe(true);

    const blocked = checkRateLimit("parse:1.2.3.4", 2, 60_000, start + 2000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    const afterWindow = checkRateLimit("parse:1.2.3.4", 2, 60_000, start + 61_000);
    expect(afterWindow.allowed).toBe(true);
  });

  it("extracts client IP safely from forwarding headers", () => {
    const req = new Request("http://localhost:3000/api/ai/parse-schedule", {
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    });
    expect(getClientIp(req)).toBe("203.0.113.9");
  });
});

