import { apiOk, handleRouteError } from "@/lib/api/response";
import { requireSession } from "@/lib/auth/session";
import { getPublicEnv, getServerEnv } from "@/lib/env";
import { getFirebaseAdminAuth } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Issues a short-lived Firebase Auth Custom Token scoped strictly to session.userId
 * plus public runtime Firebase Web Config so the browser can connect to RTDB WebSockets
 * even when deployed as a build-once Cloud Run container.
 */
export async function GET() {
  try {
    const session = await requireSession();
    const env = getServerEnv();
    const pub = getPublicEnv();
    const databaseUrl =
      env.FIREBASE_DATABASE_URL ?? pub.NEXT_PUBLIC_FIREBASE_DATABASE_URL ?? null;

    const firebaseConfig =
      pub.NEXT_PUBLIC_FIREBASE_API_KEY &&
      pub.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      pub.NEXT_PUBLIC_FIREBASE_APP_ID &&
      databaseUrl
        ? {
            apiKey: pub.NEXT_PUBLIC_FIREBASE_API_KEY,
            authDomain: pub.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
            projectId: pub.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
            storageBucket: pub.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
            messagingSenderId: pub.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
            appId: pub.NEXT_PUBLIC_FIREBASE_APP_ID,
            databaseURL: databaseUrl,
          }
        : null;

    if (!databaseUrl || !firebaseConfig) {
      return apiOk({
        customToken: null,
        uid: session.userId,
        databaseUrl,
        firebaseConfig,
        mode: "rest-fallback" as const,
      });
    }

    try {
      const customToken = await getFirebaseAdminAuth().createCustomToken(
        session.userId,
      );
      return apiOk({
        customToken,
        uid: session.userId,
        databaseUrl,
        firebaseConfig,
        mode: "rtdb-websocket" as const,
      });
    } catch {
      return apiOk({
        customToken: null,
        uid: session.userId,
        databaseUrl,
        firebaseConfig,
        mode: "rest-fallback" as const,
      });
    }
  } catch (error) {
    return handleRouteError(error);
  }
}
