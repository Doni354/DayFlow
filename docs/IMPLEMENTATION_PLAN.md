# DAYFLOW — MASTER ENGINEERING BRIEF

You are acting as a Senior Software Architect, Full-Stack Engineer, and Technical Lead.

Your task is to design and implement Dayflow, a production-oriented AI-powered Personal Productivity and Schedule Management application.

You are expected to make architectural decisions, implement the application, test it, and prepare it for deployment to Google Cloud Run.

Do not build a superficial prototype. Build a functional application with real integrations.

---

# 1. PRODUCT OVERVIEW

Product Name: Dayflow

Tagline: Your Life, In Sync.

Category: AI Personal Productivity Manager.

Dayflow helps individuals manage scattered personal schedules, tasks, deadlines, and activities in one centralized platform.

The application integrates Google Calendar as the primary calendar provider and uses Google Gemini to understand natural language scheduling requests.

Core value proposition:

"Turn scattered tasks and activities into one organized schedule."

Target users:
- University students.
- Freelancers.
- Professionals.
- Individuals managing multiple personal responsibilities.

Primary problems:
- Activities and deadlines are scattered across different sources.
- Manually creating calendar events is inconvenient.
- Users forget upcoming deadlines.
- Users struggle to identify overlapping schedules.
- Users have difficulty planning available time.

---

# 2. CORE PRODUCT PRINCIPLES

1. Google Calendar is the source of truth for synchronized calendar events.
2. Dayflow owns personal task management data.
3. Tasks and calendar events are different entities.
4. Gemini interprets natural language but must not execute external actions without user confirmation.
5. Never fabricate dates, times, durations, or deadlines.
6. Always distinguish explicit information from inferred information.
7. All external integrations must be real, not mocked in production.
8. Users must remain in control of calendar modifications.
9. Use Asia/Jakarta as the initial default timezone, but allow timezone-aware configuration.
10. Keep the architecture simple enough for a hackathon while maintaining sound engineering practices.

---

# 3. TECHNOLOGY STACK

Use the following stack unless an actual technical blocker requires an alternative.

Frontend:
- Next.js App Router.
- TypeScript with strict mode.
- Tailwind CSS.
- shadcn/ui.
- Lucide icons.
- FullCalendar or an equivalent calendar component.

Backend:
- Next.js Route Handlers.
- Node.js runtime.
- Google APIs Node.js client.
- Google OAuth 2.0.
- Google Gemini SDK.
- Firebase Admin SDK.
- Cloud Firestore.
- Zod for schema validation.

Infrastructure:
- Google Cloud Run.
- Docker.
- Google Cloud Secret Manager.
- Google Cloud Build / Artifact Registry as appropriate.

Do not introduce unnecessary services or dependencies.

The application should be deployable as one Next.js service on Cloud Run.

---

# 4. AUTHENTICATION AND GOOGLE OAUTH

Implement a real server-side Google OAuth 2.0 web application flow.

Required capabilities:

- Sign in with Google.
- Request Calendar authorization.
- Handle OAuth callback.
- Validate OAuth state.
- Implement PKCE where supported.
- Obtain offline access.
- Obtain and securely persist refresh tokens.
- Refresh expired access tokens.
- Handle revoked authorization.
- Disconnect Google account.
- Clear application sessions securely.

Required OAuth scopes:

- openid
- email
- profile
- https://www.googleapis.com/auth/calendar.events

Use incremental authorization if the architecture benefits from separating identity and Calendar permissions.

Security requirements:

- Never expose OAuth client secrets to the browser.
- Never expose refresh tokens to the browser.
- Store refresh tokens encrypted at rest using authenticated encryption such as AES-256-GCM.
- Store encryption keys in Secret Manager.
- Use HttpOnly, Secure, SameSite cookies for production sessions.
- Validate all authenticated requests server-side.
- Implement CSRF protection.
- Prevent cross-user data access.
- Handle OAuth token revocation.
- Never log credentials or tokens.

Use Firestore for user records and encrypted OAuth credentials.

Do not use in-memory token storage as the production persistence layer.

---

# 5. GOOGLE CALENDAR INTEGRATION

Implement actual Google Calendar API integration.

Required operations:

1. List primary calendar events.
2. Support date-range queries.
3. Create events.
4. Update events.
5. Delete events.
6. Handle recurring events where supported.
7. Refresh access tokens automatically.
8. Handle expired or revoked refresh tokens.
9. Map Google Calendar events into a consistent internal event model.

Use the primary calendar by default.

Do not create duplicate events accidentally.

Store external event references when necessary:
- calendarId
- eventId
- provider
- lastSyncedAt

Implement appropriate loading and error states.

Calendar event creation must support:
- Summary.
- Description.
- Start date/time.
- End date/time.
- Timezone.
- Location (optional).
- Reminder configuration.

REMINDER REQUIREMENTS:

Allow the user to select reminder preferences.

Use Google Calendar event reminder overrides when requested.

Support:
- 5 minutes before.
- 10 minutes before.
- 15 minutes before.
- 30 minutes before.
- 1 hour before.
- 1 day before.

Use the appropriate Google Calendar reminder delivery methods, such as popup and email, where supported.

Do not promise delivery independently of Google Calendar user notification settings and platform behavior.

---

# 6. TASK MANAGEMENT

Implement a separate task management module.

Task model:

- id
- userId
- title
- description
- priority
- status
- dueDate
- estimatedDurationMinutes
- scheduledStart
- scheduledEnd
- category
- createdAt
- updatedAt
- completedAt

Task priorities:
- Low
- Medium
- High
- Urgent

Task statuses:
- Todo
- In Progress
- Completed
- Archived

Required features:
- Create task.
- Read tasks.
- Update task.
- Delete task.
- Mark task completed.
- Filter by priority.
- Filter by status.
- Sort by due date.
- Display upcoming deadlines.

Tasks without scheduled times must not automatically become calendar events.

---

# 7. GEMINI AI INTEGRATION

Implement a Gemini-powered Natural Language Schedule Parser.

The user should be able to write requests such as:

"Besok jam 8 pagi meeting dengan klien selama 2 jam, ingatkan 30 menit sebelumnya."

"Jumat ada deadline laporan praktikum."

"Sabtu jam 10 sampai 12 aku ada acara keluarga."

"Besok sore kerjakan laporan selama 2 jam, jangan bentrok dengan jadwal yang sudah ada."

Gemini should extract:

- Activity title.
- Description.
- Activity type.
- Date.
- Start time.
- End time.
- Duration.
- Deadline.
- Reminder preference.
- Missing information.
- Confidence or ambiguity indicators.

Use structured JSON output and validate it with Zod.

Define explicit schemas for:
- ParsedEvent.
- ParsedTask.
- ParsedScheduleRequest.
- MissingInformation.

CRITICAL RULES:

1. Never invent a missing date or time.
2. Resolve relative dates using the user's configured timezone and current date.
3. If the year or date is ambiguous, ask for clarification.
4. If the user only mentions a deadline, create a task with a due date, not an arbitrary calendar event.
5. If duration is missing, do not silently invent a duration.
6. If multiple activities are detected, return multiple structured items.
7. Distinguish deadline from scheduled start/end time.
8. AI must never write to Google Calendar directly.
9. Present extracted information to the user for confirmation.
10. Only execute calendar or task operations after explicit confirmation.

Support natural language input in Indonesian and English.

Create a dedicated AI service layer instead of placing Gemini logic inside API route handlers.

---

# 8. SCHEDULE INTELLIGENCE

Implement deterministic scheduling logic in the backend.

Do not rely exclusively on AI for date arithmetic or conflict detection.

Required functionality:

A. Conflict Detection
- Detect overlapping calendar events.
- Check candidate events against existing Google Calendar events.
- Return conflicting event details.
- Account for timezone differences.
- Handle all-day events separately.

B. Deadline Awareness
- Identify tasks with approaching deadlines.
- Identify overdue tasks.
- Warn users about multiple upcoming deadlines.

C. Available Time
- Calculate available time windows.
- Consider existing calendar events.
- Consider the requested duration.
- Respect configurable working hours.

D. AI Suggestions
- Gemini can explain scheduling alternatives.
- Backend must validate all suggested times against real calendar availability.
- Never create suggested events automatically.

---

# 9. APPLICATION INTERFACE

Build a professional, modern SaaS productivity interface.

Design direction:

- Minimalist.
- Calm and focused.
- Modern productivity dashboard.
- Clear information hierarchy.
- Excellent spacing and typography.
- Responsive desktop and mobile experience.
- Avoid excessive gradients and unnecessary animations.

Main application sections:

A. Dashboard
- Greeting.
- Today's schedule.
- Upcoming tasks.
- Upcoming deadlines.
- Quick add.
- Calendar connection status.

B. Calendar
- Day view.
- Week view.
- Month view if feasible.
- Event details.
- Create/edit/delete event.
- Color-coded categories.

C. Tasks
- Task list.
- Priority indicators.
- Due dates.
- Completion controls.
- Filters and sorting.

D. AI Assistant
- Natural language input.
- Parsed schedule preview.
- Missing information indicators.
- Conflict warnings.
- Confirmation before execution.

E. Settings
- Google account connection.
- Disconnect Google account.
- Timezone preference.
- Default reminder preference.
- Working hours.

The UI must display real backend data after integration.

Mock data may be used during initial UI development, but it must be clearly separated and must never be presented as actual synchronized Google Calendar data.

---

# 10. FIRESTORE DATA MODEL

Design a user-isolated Firestore structure.

Suggested structure:

users/{userId}

users/{userId}/tasks/{taskId}

users/{userId}/preferences/{preferenceId}

users/{userId}/integrations/{integrationId}

Store:
- User profile.
- Task data.
- Preferences.
- Encrypted OAuth refresh token.
- Google connection metadata.

Use Firestore Security Rules to deny unauthorized direct access to private data.

Prefer server-side Firebase Admin operations for sensitive data.

Implement appropriate indexes where needed.

Document the data model.

---

# 11. API DESIGN

Create clean, modular API endpoints.

Suggested endpoint groups:

Authentication:
- GET /api/auth/google
- GET /api/auth/google/callback
- POST /api/auth/logout
- GET /api/auth/session

Calendar:
- GET /api/calendar/events
- POST /api/calendar/events
- PATCH /api/calendar/events/:eventId
- DELETE /api/calendar/events/:eventId

Tasks:
- GET /api/tasks
- POST /api/tasks
- PATCH /api/tasks/:taskId
- DELETE /api/tasks/:taskId

AI:
- POST /api/ai/parse-schedule
- POST /api/ai/suggest-schedule

Settings:
- GET /api/settings
- PATCH /api/settings
- DELETE /api/integrations/google

Use consistent response contracts and proper HTTP status codes.

Validate all incoming payloads.

---

# 12. CLOUD RUN DEPLOYMENT

Prepare the application for Google Cloud Run.

Requirements:

- Production Dockerfile.
- Multi-stage Docker build where appropriate.
- Use Node.js standalone output if supported.
- Listen on the Cloud Run PORT environment variable.
- Bind the server to 0.0.0.0.
- Keep application stateless.
- Store persistent data in Firestore.
- Store credentials in Secret Manager.
- Configure production environment variables.
- Configure production OAuth callback URL.
- Provide a deployment guide.

Suggested deployment service name:

dayflow-app

Never commit secrets or credentials to Git.

---

# 13. TESTING AND QUALITY

Implement tests for critical business logic.

Prioritize:

- OAuth state validation.
- Token refresh handling.
- Task ownership validation.
- Calendar event validation.
- Date and timezone parsing.
- Conflict detection.
- Gemini response schema validation.
- Missing information handling.

Before marking a phase complete:

1. Run TypeScript checks.
2. Run lint.
3. Run relevant tests.
4. Run production build when appropriate.
5. Fix errors before proceeding.

Do not claim an integration is functional without testing it against the actual external API.

---

# 14. DEVELOPMENT WORKFLOW

Work incrementally.

PHASE 0: Inspect the repository and establish the foundation.

PHASE 1: Define architecture, Firestore schema, API contracts, and UI.

PHASE 2: Implement Google OAuth and Calendar integration.

PHASE 3: Implement task management.

PHASE 4: Integrate Gemini natural language parsing.

PHASE 5: Implement scheduling intelligence.

PHASE 6: Perform end-to-end testing.

PHASE 7: Prepare and deploy to Cloud Run.

At the beginning of each phase:
- Explain the objective.
- Identify dependencies.
- Define acceptance criteria.

At the end of each phase:
- Summarize files created or changed.
- Report tests performed.
- Report known limitations.
- Identify required manual configuration.
- State whether the phase is actually complete.

Do not skip phases silently.

Do not ask unnecessary questions when a sensible engineering decision can be made.

For credentials, project IDs, OAuth configuration, and deployment settings, ask the user for values or provide clear configuration instructions. Never fabricate credentials.

---

# 15. IMMEDIATE FIRST ACTION

Do not implement the entire application immediately.

Start by:

1. Inspecting the repository.
2. Checking the available development environment.
3. Creating the architecture document.
4. Creating the implementation roadmap.
5. Defining the Firestore data model.
6. Defining API contracts.
7. Establishing the initial Next.js project.
8. Verifying that the application runs locally.

Create these initial documentation files:

- docs/ARCHITECTURE.md
- docs/DATA_MODEL.md
- docs/API_CONTRACTS.md
- docs/IMPLEMENTATION_PLAN.md
- docs/GOOGLE_OAUTH_SETUP.md
- docs/DEPLOYMENT.md

Keep the implementation practical and prioritize a complete working end-to-end product.

The ultimate objective is a fully functional Dayflow application deployed publicly on Google Cloud Run.

---

# 16. IMPLEMENTATION ROADMAP & PHASE TRACKING

| Phase | Objective | Key Dependencies | Acceptance Criteria | Status |
| --- | --- | --- | --- | --- |
| **Phase 0** | Inspect repository, create initial docs, establish Next.js + TypeScript + Zod + Vitest + Firestore config foundation | Node.js 22, npm | All 6 `docs/*.md` files exist; `src/lib/env.ts`, `src/lib/api/response.ts`, `src/lib/schemas/*`, `GET /api/health`, `firestore.rules`, `firestore.indexes.json` implemented; `typecheck`, `lint`, `test`, `build` (standalone), and local smoke test pass | Completed |
| **Phase 1** | Core UI shell & navigation (Dashboard, Calendar, Tasks, AI Assistant, Settings) | Phase 0 | Responsive SaaS layout, navigation, clearly separated empty/placeholder states before real data integration | Completed |
| **Phase 2** | Server-side Google OAuth 2.0, encrypted refresh token storage, and Google Calendar CRUD | Phase 1, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`, Firestore Admin | Real Google OAuth login/callback/logout/disconnect, AES-256-GCM encrypted token storage, live Calendar list/create/update/delete + reminders verified against Google Calendar | Completed (Verified Live Local OAuth & Calendar Sync) |
| **Phase 3** | Firestore-backed Task Management & User Preferences | Phase 2 | Full task CRUD, filtering, sorting, completion timestamps, upcoming deadlines, user-isolated Firestore persistence, settings persistence | Completed (Firestore Rules, Indexes & Live ADC Verified) |
| **Phase 4** | Gemini AI Natural Language Schedule Parser | Phase 2, Phase 3, `GEMINI_API_KEY` | Dedicated AI service layer parsing EN/ID requests into Zod-validated `ParsedScheduleRequest`, no fabricated dates/durations, explicit confirmation UI before writes | Completed (Live Gemini 4 Hydrogen API Verified) |
| **Phase 5** | Deterministic Schedule Intelligence | Phase 2, Phase 3, Phase 4 | Conflict detection against real Google Calendar events, deadline warnings, available window calculation respecting working hours, backend-validated AI suggestions | Completed |
| **Phase 6** | End-to-End Verification & Hardening | Phase 5 | Full flow tests, error/revocation recovery, accessibility & responsive QA, security review | Completed (36/36 Unit Tests, Build, Live Gemini, Live OAuth/Calendar & Live Cloud Run Smoke Tests Passed) |
| **Phase 7** | Cloud Run Production Deployment | Phase 6, Secret Manager, GCP `dayflow-b722c` | Production `Dockerfile`, Secret Manager bindings, Firestore rules/indexes deployed, live `dayflow-app` verified on Cloud Run | Live on Cloud Run (`https://dayflow-app-1090408087603.asia-southeast2.run.app`) — Finalizing `GOOGLE_REDIRECT_URI` |
