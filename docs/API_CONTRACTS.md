# Dayflow — API Contracts

All API routes live under `/api/*` as Next.js Route Handlers running on the Node.js runtime. Every request payload and query parameter is validated with Zod (`src/lib/schemas/*`).

---

## 1. Standard Response Envelope

Defined in [response.ts](file:///d:/Project/DayFlow/src/lib/api/response.ts).

### Success (`2xx`)

```json
{
  "ok": true,
  "data": {},
  "meta": {}
}
```

### Error (`4xx` / `5xx`)

```json
{
  "ok": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": {}
  }
}
```

### Standard Error Codes

| Code | HTTP Status | Meaning |
| --- | --- | --- |
| `VALIDATION_ERROR` | `400` | Zod schema validation failed |
| `UNAUTHORIZED` | `401` | Missing or invalid session cookie |
| `OAUTH_REVOKED` | `401` | Google OAuth refresh token revoked or expired; user must reconnect |
| `FORBIDDEN` | `403` | Ownership or CSRF check failed |
| `NOT_FOUND` | `404` | Target resource does not exist |
| `CONFLICT` | `409` | Scheduling conflict or duplicate guard triggered |
| `RATE_LIMITED` | `429` | Upstream API or application rate limit hit |
| `EXTERNAL_API_ERROR` | `502` | Google Calendar or Gemini upstream call failed |
| `NOT_IMPLEMENTED` | `501` | Endpoint scheduled for a later phase |
| `INTERNAL_ERROR` | `500` | Unexpected server error (details omitted) |

---

## 2. Health Endpoint (Phase 0 — Implemented)

### `GET /api/health`
- **Auth**: Public
- **Response (`200`)**:
  ```json
  {
    "ok": true,
    "data": {
      "status": "ok",
      "service": "dayflow",
      "timestamp": "2026-12-12T05:45:00.000Z",
      "defaultTimezone": "Asia/Jakarta",
      "integrations": {
        "firebasePublicConfigured": true,
        "firebaseAdminConfigured": false,
        "googleOAuthConfigured": false,
        "securitySecretsConfigured": false,
        "geminiConfigured": true
      }
    }
  }
  ```

---

## 3. Authentication Endpoints (Phase 2)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/google` | Public | Generates OAuth `state` + PKCE challenge cookies and redirects to Google OAuth consent URL |
| `GET` | `/api/auth/google/callback` | Public | Validates `state` + PKCE, exchanges code for tokens, encrypts refresh token in Firestore, sets `HttpOnly` session cookie |
| `POST` | `/api/auth/logout` | Session | Clears session cookie securely |
| `GET` | `/api/auth/session` | Optional | Returns `{ authenticated, user, calendarConnected, integrationStatus }` (never tokens) |

---

## 4. Google Calendar Endpoints (Phase 2)

All Calendar routes require an authenticated session and a connected Google integration.

| Method | Path | Query / Body Schema | Description |
| --- | --- | --- | --- |
| `GET` | `/api/calendar/events` | `calendarQuerySchema` (`timeMin`, `timeMax`, `calendarId?`) | Lists Google Calendar events normalized to `CalendarEvent[]` |
| `POST` | `/api/calendar/events` | `createCalendarEventInputSchema` | Creates a Google Calendar event with optional reminder overrides (`5/10/15/30/60/1440` min, `popup`/`email`) |
| `PATCH` | `/api/calendar/events/:eventId` | `updateCalendarEventInputSchema` | Updates an existing Google Calendar event |
| `DELETE` | `/api/calendar/events/:eventId` | `calendarId?` | Deletes a Google Calendar event |

---

## 5. Task Management Endpoints (Phase 3)

All Task routes require an authenticated session and enforce `userId` ownership in `users/{userId}/tasks/{taskId}`.

| Method | Path | Query / Body Schema | Description |
| --- | --- | --- | --- |
| `GET` | `/api/tasks` | `taskQuerySchema` (`status?`, `priority?`, `sortBy`, `sortOrder`) | Lists user tasks filtered & sorted |
| `POST` | `/api/tasks` | `createTaskInputSchema` | Creates a new task in Firestore |
| `PATCH` | `/api/tasks/:taskId` | `updateTaskInputSchema` | Updates task fields or marks completed (`completedAt` managed server-side) |
| `DELETE` | `/api/tasks/:taskId` | — | Deletes a task owned by the session user |

---

## 6. AI & Schedule Intelligence Endpoints (Phase 4 & Phase 5)

| Method | Path | Body Schema | Description |
| --- | --- | --- | --- |
| `POST` | `/api/ai/parse-schedule` | `parseScheduleInputSchema` (`text`, `timeZone?`) | Parses Indonesian/English natural language into `ParsedScheduleRequest` for live timeline preview (rate-limited for unauthenticated preview; checks Google Calendar conflicts when signed in; never writes to Calendar/Firestore automatically) |
| `POST` | `/api/ai/suggest-schedule` | `suggestScheduleInputSchema` | Authenticated: runs deterministic free-slot calculation against Google Calendar + working hours, then enriches alternatives with Gemini explanation |

---

## 7. Settings & Integration Endpoints (Phase 2 & Phase 3)

| Method | Path | Body Schema | Description |
| --- | --- | --- | --- |
| `GET` | `/api/settings` | — | Returns user preferences (`Asia/Jakarta` default, reminder defaults, working hours) and Google connection status |
| `PATCH` | `/api/settings` | `updatePreferencesInputSchema` | Updates user preferences in Firestore |
| `DELETE` | `/api/integrations/google` | — | Revokes/deletes stored encrypted Google OAuth refresh token and marks integration disconnected |

