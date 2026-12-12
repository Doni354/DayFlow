import { apiOk, handleRouteError } from "@/lib/api/response";
import { assertSameOrigin, requireSession } from "@/lib/auth/session";
import { publishRealtimeSignal } from "@/lib/firebase/rtdb";
import {
  deleteCalendarEvent,
  updateCalendarEvent,
} from "@/lib/google/calendar";
import { updateCalendarEventInputSchema } from "@/lib/schemas";

export const runtime = "nodejs";

/**
 * Updates an existing Google Calendar event.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { eventId } = await context.params;
    const body = await request.json();
    const input = updateCalendarEventInputSchema.parse(body);

    const event = await updateCalendarEvent(session.userId, eventId, input);
    await publishRealtimeSignal(session.userId, { calendarUpdatedAt: Date.now() });
    return apiOk({ event });
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * Deletes a Google Calendar event.
 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { eventId } = await context.params;
    const url = new URL(request.url);
    const calendarId = url.searchParams.get("calendarId") ?? "primary";

    await deleteCalendarEvent(session.userId, eventId, calendarId);
    await publishRealtimeSignal(session.userId, { calendarUpdatedAt: Date.now() });
    return apiOk({ deleted: true, eventId });
  } catch (error) {
    return handleRouteError(error);
  }
}

