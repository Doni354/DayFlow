"use client";

import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, signInWithCustomToken } from "firebase/auth";
import { getDatabase, onValue, ref } from "firebase/database";
import type { FirebasePublicClientConfig } from "@/lib/client/api";
import type {
  PersistedChatTurn,
  RealtimeSyncSignal,
} from "@/lib/firebase/rtdb";

let clientApp: FirebaseApp | null = null;

function getClientFirebaseApp(
  runtimeConfig?: FirebasePublicClientConfig | null,
  databaseUrl?: string,
): FirebaseApp | null {
  if (typeof window === "undefined") return null;
  if (clientApp) return clientApp;

  const existing = getApps();
  if (existing.length > 0 && existing[0]) {
    clientApp = existing[0];
    return clientApp;
  }

  const apiKey = runtimeConfig?.apiKey ?? process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const authDomain =
    runtimeConfig?.authDomain ?? process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  const projectId =
    runtimeConfig?.projectId ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const appId = runtimeConfig?.appId ?? process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
  const dbUrl =
    runtimeConfig?.databaseURL ??
    databaseUrl ??
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;

  if (!apiKey || !projectId || !appId || !dbUrl) {
    return null;
  }

  clientApp = initializeApp({
    apiKey,
    authDomain,
    projectId,
    storageBucket:
      runtimeConfig?.storageBucket ?? process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId:
      runtimeConfig?.messagingSenderId ??
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId,
    databaseURL: dbUrl,
  });

  return clientApp;
}

export interface SubscribeRealtimeOptions {
  customToken: string;
  uid: string;
  databaseUrl: string;
  firebaseConfig?: FirebasePublicClientConfig | null;
  onSyncSignal: (signal: RealtimeSyncSignal) => void;
  onChatTurns: (turns: PersistedChatTurn[]) => void;
  onConnectionChange: (connected: boolean) => void;
}

/**
 * Authenticates the browser with Firebase Custom Token and subscribes over RTDB WebSockets
 * to users/{uid}/sync and users/{uid}/chat/turns.
 */
export async function subscribeToUserRealtime(
  options: SubscribeRealtimeOptions,
): Promise<() => void> {
  const app = getClientFirebaseApp(options.firebaseConfig, options.databaseUrl);
  if (!app) {
    options.onConnectionChange(false);
    return () => {};
  }

  const auth = getAuth(app);
  if (auth.currentUser?.uid !== options.uid) {
    await signInWithCustomToken(auth, options.customToken);
  }

  const db = getDatabase(app);
  const unsubscribers: Array<() => void> = [];

  const connectedRef = ref(db, ".info/connected");
  unsubscribers.push(
    onValue(connectedRef, (snap) => {
      options.onConnectionChange(Boolean(snap.val()));
    }),
  );

  const syncRef = ref(db, `users/${options.uid}/sync`);
  unsubscribers.push(
    onValue(syncRef, (snap) => {
      if (snap.exists()) {
        options.onSyncSignal(snap.val() as RealtimeSyncSignal);
      }
    }),
  );

  const chatRef = ref(db, `users/${options.uid}/chat/turns`);
  unsubscribers.push(
    onValue(chatRef, (snap) => {
      if (!snap.exists()) {
        options.onChatTurns([]);
        return;
      }
      const raw = snap.val() as Record<string, Partial<PersistedChatTurn>>;
      const normalized = Object.values(raw)
        .filter((t): t is Partial<PersistedChatTurn> & { id: string } => Boolean(t?.id))
        .map((t) => ({
          id: t.id,
          createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
          userText: t.userText ?? "",
          assistantReply: t.assistantReply ?? t.summary ?? "",
          summary: t.summary ?? "",
          intent: t.intent ?? "schedule",
          detectedLanguage: t.detectedLanguage ?? "id",
          timeZone: t.timeZone ?? "Asia/Jakarta",
          needsClarification: Boolean(t.needsClarification),
          missingInformation: Array.isArray(t.missingInformation)
            ? t.missingInformation
            : [],
          suggestedFollowUps: Array.isArray(t.suggestedFollowUps)
            ? t.suggestedFollowUps
            : [],
          events: Array.isArray(t.events) ? t.events : [],
          tasks: Array.isArray(t.tasks) ? t.tasks : [],
        }))
        .sort((a, b) => a.createdAt - b.createdAt);
      options.onChatTurns(normalized);
    }),
  );

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
    options.onConnectionChange(false);
  };
}

