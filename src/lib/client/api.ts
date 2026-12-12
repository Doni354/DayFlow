import type { ApiErrorResponse, ApiSuccessResponse } from "@/lib/api/response";
import type { IntegrationReadiness } from "@/lib/env";
import type { PersistedChatTurn } from "@/lib/firebase/rtdb";
import type { GoogleIntegrationMetadata } from "@/lib/google/oauth";
import type { CalendarEvent, ParsedScheduleRequest, Task, UserPreferences } from "@/lib/schemas";
import type {
  AvailableTimeSlot,
  ConflictDetectionResult,
  DeadlineAnalysis,
} from "@/lib/scheduling/engine";

export interface SessionInfo {
  authenticated: boolean;
  user: {
    userId: string;
    email: string;
    name: string;
    pictureUrl: string | null;
  } | null;
  calendarConnected: boolean;
  integrationStatus: "connected" | "revoked" | "disconnected";
  googleEmail: string | null;
  lastSyncedAt: string | null;
  readiness: IntegrationReadiness;
}

export interface TasksResponseData {
  tasks: Task[];
  deadlines: DeadlineAnalysis;
}

export interface CalendarEventsResponseData {
  events: CalendarEvent[];
}

export interface SettingsResponseData {
  preferences: UserPreferences;
  integration: GoogleIntegrationMetadata;
}

export interface ParseScheduleResponseData {
  turnId: string;
  turn: PersistedChatTurn;
  parsed: ParsedScheduleRequest;
  calendarChecked: boolean;
  conflictsByIndex: Array<ConflictDetectionResult | null>;
  requiresSignInToSync?: boolean;
}

export interface FirebasePublicClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  databaseURL: string;
}

export interface FirebaseTokenResponseData {
  customToken: string | null;
  uid: string;
  databaseUrl: string | null;
  firebaseConfig: FirebasePublicClientConfig | null;
  mode: "rtdb-websocket" | "rest-fallback";
}

export interface ChatHistoryResponseData {
  turns: PersistedChatTurn[];
}

export interface SuggestScheduleResponseData {
  timeZone: string;
  workingHours: UserPreferences["workingHours"];
  availableWindows: AvailableTimeSlot[];
  suggestedSlots: AvailableTimeSlot[];
  explanation: string;
}

export class ClientApiError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ClientApiError";
    this.code = code;
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  const payload = (await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
  if (!response.ok || !payload.ok) {
    const errorCode = !payload.ok ? payload.error.code : "INTERNAL_ERROR";
    const errorMessage = !payload.ok
      ? payload.error.message
      : `Request failed with status ${response.status}`;
    throw new ClientApiError(errorCode, errorMessage, response.status);
  }

  return payload.data;
}

