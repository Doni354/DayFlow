import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { publishRealtimeSignal } from "@/lib/firebase/rtdb";
import {
  createCalendarEvent,
  listCalendarEvents,
} from "@/lib/google/calendar";
import {
  calendarQuerySchema,
  createCalendarEventInputSchema,
  DEFAULT_TIMEZONE,
} from "@/lib/schemas";
import { getUserPreferences } from "@/lib/settings/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lists Google Calendar events for the authenticated user within timeMin..timeMax.
 */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const query = calendarQuerySchema.parse({
      timeMin: url.searchParams.get("timeMin"),
      timeMax: url.searchParams.get("timeMax"),
      calendarId: url.searchParams.get("calendarId") ?? "primary",
    });

    let fallbackTimeZone = DEFAULT_TIMEZONE;
    try {
      const prefs = await getUserPreferences(session.userId);
      fallbackTimeZone = prefs.timeZone;
    } catch {
      // Fallback to default timezone if preferences have not been created yet.
    }

    const events = await listCalendarEvents(session.userId, query, fallbackTimeZone);
    return apiOk(
      { events },
      {
        meta: {
          count: events.length,
          calendarId: query.calendarId,
          timeZone: fallbackTimeZone,
        },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * Creates a Google Calendar event after explicit user confirmation.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const body = await request.json();
    const input = createCalendarEventInputSchema.parse(body);

    const event = await createCalendarEvent(session.userId, input);
    await publishRealtimeSignal(session.userId, { calendarUpdatedAt: Date.now() });
    return apiOk({ event }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

