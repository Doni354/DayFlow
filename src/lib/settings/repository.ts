import { DEFAULT_TIMEZONE } from "@/lib/env";
import { getFirestoreDb, preferencesDocRef } from "@/lib/firebase/admin";
import {
  userPreferencesSchema,
  type UpdatePreferencesInput,
  type UserPreferences,
} from "@/lib/schemas";

export function buildDefaultPreferences(nowIso: string = new Date().toISOString()): UserPreferences {
  return userPreferencesSchema.parse({
    timeZone: DEFAULT_TIMEZONE,
    defaultReminderMinutes: 30,
    defaultReminderMethod: "popup",
    workingHours: {
      start: "09:00",
      end: "17:00",
      daysOfWeek: [1, 2, 3, 4, 5],
    },
    updatedAt: nowIso,
  });
}

/**
 * Loads user preferences from Firestore, returning defaults if none have been persisted yet.
 */
export async function getUserPreferences(userId: string): Promise<UserPreferences> {
  const db = getFirestoreDb();
  const doc = await preferencesDocRef(db, userId).get();
  if (!doc.exists) {
    return buildDefaultPreferences();
  }

  const parsed = userPreferencesSchema.safeParse(doc.data());
  if (!parsed.success) {
    return buildDefaultPreferences();
  }
  return parsed.data;
}

/**
 * Merges and persists user preferences to Firestore.
 */
export async function updateUserPreferences(
  userId: string,
  input: UpdatePreferencesInput,
): Promise<UserPreferences> {
  const existing = await getUserPreferences(userId);
  const next = userPreferencesSchema.parse({
    ...existing,
    ...input,
    workingHours: input.workingHours ?? existing.workingHours,
    updatedAt: new Date().toISOString(),
  });

  const db = getFirestoreDb();
  await preferencesDocRef(db, userId).set(next);
  return next;
}

