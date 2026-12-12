import { describe, expect, it } from "vitest";
import {
  parseNaturalLanguageSchedule,
  type GeminiInteractionsLike,
} from "@/lib/ai/gemini";

describe("Gemini AI schedule parser normalization & Zod validation", () => {
  it("parses mixed Indonesian event + deadline task and normalizes non-standard reminders", async () => {
    const fakeClient: GeminiInteractionsLike = {
      interactions: {
        async create() {
          return {
            output_text: JSON.stringify({
              detectedLanguage: "id",
              intent: "schedule",
              assistantReply:
                "Siap Doni! Saya sudah menyiapkan preview meeting klien besok jam 08:00–10:00 dan mencatat deadline laporan praktikum hari Jumat.",
              suggestedFollowUps: [
                "Tambah lokasi meeting Zoom",
                "Cek jadwal minggu ini",
              ],
              items: [
                {
                  kind: "event",
                  title: "Meeting dengan klien",
                  date: "2026-12-13",
                  startTime: "08:00",
                  durationMinutes: 120,
                  reminderMinutes: 30,
                  confidence: 0.96,
                },
                {
                  kind: "task",
                  title: "Laporan praktikum",
                  dueDate: "2026-12-18",
                  priority: "high",
                  confidence: 0.9,
                  missingInformation: [
                    {
                      field: "dueTime",
                      reason: "No deadline hour specified.",
                      clarificationQuestion: "Jam berapa deadline laporan praktikum?",
                    },
                  ],
                },
              ],
              missingInformation: [
                {
                  field: "dueTime",
                  reason: "No deadline hour specified.",
                  clarificationQuestion: "Jam berapa deadline laporan praktikum?",
                },
              ],
              needsClarification: true,
              summary: "1 meeting terjadwal dan 1 tugas deadline terdeteksi.",
            }),
          };
        },
      },
    };

    const parsed = await parseNaturalLanguageSchedule(
      {
        text: "Besok jam 8 pagi meeting dengan klien selama 2 jam, ingatkan 30 menit sebelumnya. Jumat ada deadline laporan praktikum.",
        referenceDateTime: "2026-12-12T12:00:00+07:00",
        timeZone: "Asia/Jakarta",
      },
      { client: fakeClient, model: "gemini-4-hydrogen" },
    );

    expect(parsed.detectedLanguage).toBe("id");
    expect(parsed.intent).toBe("schedule");
    expect(parsed.assistantReply).toContain("Doni");
    expect(parsed.suggestedFollowUps).toHaveLength(2);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.needsClarification).toBe(true);

    const first = parsed.items[0];
    expect(first?.kind).toBe("event");
    if (first?.kind === "event") {
      expect(first.endTime).toBe("10:00");
      expect(first.reminderMinutes).toBe(30);
      expect(first.reminderMethod).toBe("popup");
    }

    const second = parsed.items[1];
    expect(second?.kind).toBe("task");
    if (second?.kind === "task") {
      expect(second.dueDate).toBe("2026-12-18");
      expect(second.dueTime).toBeNull();
    }
  });
});

