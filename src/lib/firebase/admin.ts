import {
  cert,
  getApps,
  initializeApp,
  applicationDefault,
  type App,
  type ServiceAccount,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getDatabase, type Database } from "firebase-admin/database";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/api/response";
import { getServerEnv } from "@/lib/env";

let cachedApp: App | null = null;

function initFirebaseAdminApp(): App {
  if (cachedApp) return cachedApp;

  const existing = getApps();
  if (existing.length > 0 && existing[0]) {
    cachedApp = existing[0];
    return cachedApp;
  }

  const env = getServerEnv();
  const databaseURL =
    env.FIREBASE_DATABASE_URL ?? env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;

  if (env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    try {
      const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_KEY) as Record<
        string,
        string | undefined
      >;
      const serviceAccount: ServiceAccount = {
        projectId: parsed.projectId ?? parsed.project_id,
        clientEmail: parsed.clientEmail ?? parsed.client_email,
        privateKey: (parsed.privateKey ?? parsed.private_key)?.replace(/\\n/g, "\n"),
      };
      cachedApp = initializeApp({
        credential: cert(serviceAccount),
        projectId: env.GOOGLE_CLOUD_PROJECT ?? serviceAccount.projectId,
        ...(databaseURL ? { databaseURL } : {}),
      });
      return cachedApp;
    } catch {
      throw new ApiError(
        "INTERNAL_ERROR",
        "FIREBASE_SERVICE_ACCOUNT_KEY is not valid JSON.",
        500,
      );
    }
  }

  if (
    env.GOOGLE_APPLICATION_CREDENTIALS ||
    env.K_SERVICE ||
    env.GOOGLE_CLOUD_PROJECT
  ) {
    try {
      cachedApp = initializeApp({
        credential: applicationDefault(),
        projectId: env.GOOGLE_CLOUD_PROJECT,
        ...(databaseURL ? { databaseURL } : {}),
      });
      return cachedApp;
    } catch {
      throw new ApiError(
        "EXTERNAL_API_ERROR",
        "Firebase Admin Application Default Credentials are not configured.",
        503,
      );
    }
  }

  throw new ApiError(
    "EXTERNAL_API_ERROR",
    "Firestore Admin credentials are not configured.",
    503,
  );
}

/**
 * Returns the server-side Cloud Firestore instance via Firebase Admin SDK.
 */
export function getFirestoreDb(): Firestore {
  const app = initFirebaseAdminApp();
  return getFirestore(app);
}

/**
 * Returns the server-side Firebase Realtime Database instance if databaseURL is configured.
 */
export function getRealtimeDb(): Database | null {
  const env = getServerEnv();
  const databaseURL =
    env.FIREBASE_DATABASE_URL ?? env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;
  if (!databaseURL) return null;
  const app = initFirebaseAdminApp();
  return getDatabase(app);
}

/**
 * Returns the server-side Firebase Auth Admin instance.
 */
export function getFirebaseAdminAuth(): Auth {
  const app = initFirebaseAdminApp();
  return getAuth(app);
}

export function userDocRef(db: Firestore, userId: string) {
  return db.collection("users").doc(userId);
}

export function tasksCollectionRef(db: Firestore, userId: string) {
  return userDocRef(db, userId).collection("tasks");
}

export function preferencesDocRef(db: Firestore, userId: string) {
  return userDocRef(db, userId).collection("preferences").doc("default");
}

export function googleIntegrationDocRef(db: Firestore, userId: string) {
  return userDocRef(db, userId).collection("integrations").doc("google");
}
