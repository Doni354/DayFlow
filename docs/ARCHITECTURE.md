# Dayflow — System Architecture

## 1. Overview

Dayflow is a production-oriented AI Personal Productivity and Schedule Management application designed to run as a **single stateless Next.js App Router service on Google Cloud Run** (`dayflow-app`), backed by **Cloud Firestore**, **Google Calendar API**, **Google OAuth 2.0**, and **Google Gemini**.

Core architectural boundaries:

1. **Google Calendar is the source of truth for synchronized calendar events.** Dayflow reads and mutates calendar events via the official Google Calendar API on behalf of the authenticated user and does not duplicate full calendar state as an authoritative store.
2. **Dayflow owns personal task management data.** Tasks live in Cloud Firestore under user-isolated subcollections (`users/{userId}/tasks/{taskId}`). Tasks without explicit scheduled windows do not automatically become calendar events.
3. **Deterministic backend scheduling + bounded AI parsing.** Gemini parses natural language (Indonesian and English) into Zod-validated structured proposals (`ParsedEvent`, `ParsedTask`, `MissingInformation`). Gemini never calls Google Calendar directly, never fabricates missing dates/times/durations, and never executes writes without explicit user confirmation.
4. **Strict server-side secret boundary.** OAuth client secrets, refresh tokens, encryption keys, Firebase Admin credentials, and the Gemini API key live strictly on the server.

---

## 2. High-Level Topology

```
Browser (React / Next.js App Router UI)
   │  HttpOnly, Secure, SameSite=Lax Session Cookie + CSRF checks
   ▼
Next.js Server on Google Cloud Run (0.0.0.0:$PORT, Node.js runtime, standalone build)
   ├── App Pages (SSR / Client Components): Dashboard, Calendar, Tasks, AI Assistant, Settings
   └── Route Handlers (/api/*)
          ├── Zod Validation Layer (src/lib/schemas/*)
          ├── Auth & Crypto Service (OAuth 2.0 + PKCE + AES-256-GCM)
          ├── Google Calendar Service (googleapis)
          ├── Task & Preferences Service (firebase-admin -> Cloud Firestore)
          ├── Gemini AI Parser Service (@google/genai -> structured JSON + Zod)
          └── Schedule Intelligence Engine (deterministic conflict & availability math)
```

---

## 3. Repository & Module Structure

```
src/
  app/
    layout.tsx              # Root HTML layout & metadata
    globals.css             # Tailwind CSS v4 + design tokens
    page.tsx                # Application entry / Dashboard shell
    api/
      health/route.ts       # Liveness & non-secret integration readiness
      auth/...              # (Phase 2) Google OAuth 2.0 + session endpoints
      calendar/...          # (Phase 2) Google Calendar CRUD & sync
      tasks/...             # (Phase 3) Task CRUD & deadline queries
      ai/...                # (Phase 4/5) Natural language parse & schedule suggestions
      settings/...          # (Phase 2/3) Preferences & Google integration disconnect
  components/               # (Phase 1+) Shared UI, Calendar, Task, AI, Settings views
  lib/
    utils.ts                # Tailwind class merge helper
    env.ts                  # Zod-validated server/public env & readiness checks
    api/
      response.ts           # Standard ApiOk / ApiError envelope & handleRouteError
    schemas/                # Single source of truth for Zod schemas & TS types
      common.ts             # IANA timezones, ISO dates, reminder presets
      task.ts               # Task model & query schemas
      calendar.ts           # Timed & all-day Google Calendar event schemas
      preferences.ts        # Timezone, reminder, working-hours schemas
      ai.ts                 # ParsedEvent, ParsedTask, MissingInformation schemas
      index.ts              # Barrel export
```

---

## 4. Security & Authentication Architecture

- **OAuth 2.0 Web Application Flow (Server-Side)**:
  - Scopes: `openid`, `email`, `profile`, `https://www.googleapis.com/auth/calendar.events`.
  - Requests `access_type=offline` and `prompt=consent` when needed to obtain a refresh token.
  - Validates cryptographic `state` and PKCE `code_verifier` stored in short-lived `HttpOnly`, `SameSite=Lax` cookies during the redirect round-trip.
- **Token Storage at Rest**:
  - Refresh tokens are encrypted using **AES-256-GCM** with a 256-bit `TOKEN_ENCRYPTION_KEY` stored in Google Cloud Secret Manager.
  - Only the `{ ciphertext, iv, authTag, keyVersion, algorithm }` envelope is persisted in Firestore (`users/{userId}/integrations/google`).
  - Refresh tokens and OAuth client secrets are never serialized to the browser or written to logs.
- **Session & CSRF Protection**:
  - Sessions use signed/encrypted `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookies verified on every protected API request using `SESSION_SECRET`.
  - Mutating endpoints (`POST`, `PATCH`, `DELETE`) verify session ownership and validate `Origin`/`Referer` headers (plus CSRF protection) to prevent cross-site request forgery.
- **Firestore Isolation**:
  - `firestore.rules` denies all direct client reads/writes (`allow read, write: if false;`), routing all persistence through Firebase Admin SDK route handlers that derive `userId` strictly from the verified session.

---

## 5. Timezone & Schedule Intelligence Design

- **Default Timezone**: `Asia/Jakarta` (`UTC+7`), configurable per user via IANA timezone strings validated against `Intl.DateTimeFormat`.
- **Event Separation**:
  - Timed events carry explicit ISO 8601 timestamps with offsets and an IANA `timeZone`.
  - All-day events carry `YYYY-MM-DD` calendar dates without time-of-day drift.
- **Deterministic Backend Rules**:
  - Date arithmetic, working-hours window slicing, and overlap/conflict detection are computed deterministically in TypeScript on the server against real Google Calendar events.
  - Gemini explains alternatives or parses user intent, while backend validation enforces availability before presenting options to the user.

