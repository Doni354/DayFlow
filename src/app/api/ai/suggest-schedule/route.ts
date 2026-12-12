import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { explainScheduleSuggestions } from "@/lib/ai/gemini";
import { listCalendarEvents } from "@/lib/google/calendar";
import { suggestScheduleInputSchema } from "@/lib/schemas";
import { findAvailableSlots } from "@/lib/scheduling/engine";
import { getUserPreferences } from "@/lib/settings/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Computes deterministic available time slots against real Google Calendar events
 * and user working hours, then optionally enriches with a Gemini explanation.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const body = await request.json();
    const input = suggestScheduleInputSchema.parse(body);

    const prefs = await getUserPreferences(session.userId);
    const timeZone = input.timeZone ?? prefs.timeZone;

    const existingEvents = await listCalendarEvents(
      session.userId,
      {
        calendarId: "primary",
        timeMin: input.windowStart,
        timeMax: input.windowEnd,
      },
      timeZone,
    );

    const availability = findAvailableSlots({
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      durationMinutes: input.durationMinutes,
      existingEvents,
      workingHours: prefs.workingHours,
      timeZone,
    });

    const explanation = await explainScheduleSuggestions({
      title: input.title,
      durationMinutes: input.durationMinutes,
      slots: availability.suggestedSlots,
      timeZone,
    });

    return apiOk({
      timeZone,
      workingHours: prefs.workingHours,
      availableWindows: availability.availableWindows,
      suggestedSlots: availability.suggestedSlots,
      explanation,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

