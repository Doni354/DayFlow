import { describe, expect, it } from "vitest";
import { sanitizeForRtdb } from "@/lib/firebase/rtdb";

describe("Firebase RTDB helpers", () => {
  it("strips undefined keys so RTDB writes never reject payloads", () => {
    const cleaned = sanitizeForRtdb({
      id: "turn-1",
      nested: { a: "ok", b: undefined, c: null },
    });

    expect(cleaned).toEqual({
      id: "turn-1",
      nested: { a: "ok", c: null },
    });
    expect("b" in cleaned.nested).toBe(false);
  });
});

