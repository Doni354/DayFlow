# Dayflow — Firestore Data Model

## 1. Design Principles

- **User-isolated hierarchy**: All user-owned documents live under `users/{userId}` where `userId` is the canonical Google subject ID (`sub`) verified during OAuth sign-in.
- **Server-only access**: Direct client SDK reads and writes are denied by [firestore.rules](file:///d:/Project/DayFlow/firestore.rules). Every read and write runs through Next.js Route Handlers using Firebase Admin SDK and verified session `userId`.
- **Source-of-truth split**: Tasks and user preferences live in Firestore; Google Calendar remains the source of truth for calendar events (only optional external event references are stored when linking a task or recording sync metadata).

---

## 2. Collection Hierarchy

```
users/{userId}
├── tasks/{taskId}
├── preferences/default
└── integrations/google
```

---

## 3. Document Schemas

### 3.1 `users/{userId}`

Stores basic user identity profile synced from Google `openid profile email`.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Canonical user ID (matches document ID) |
| `email` | `string` | Yes | User's verified Google email |
| `name` | `string` | Yes | Display name |
| `pictureUrl` | `string \| null` | No | Profile avatar URL |
| `createdAt` | `string` (ISO 8601) | Yes | First sign-in timestamp |
| `updatedAt` | `string` (ISO 8601) | Yes | Last profile update timestamp |
| `lastLoginAt` | `string` (ISO 8601) | Yes | Most recent authenticated login |

### 3.2 `users/{userId}/tasks/{taskId}`

Personal task records owned by Dayflow (validated by `taskSchema` in `src/lib/schemas/task.ts`).

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Task ID (matches document ID) |
| `userId` | `string` | Yes | Owner user ID (must match parent `{userId}`) |
| `title` | `string` | Yes | Task title (1–200 chars) |
| `description` | `string \| null` | No | Optional task notes (max 4000 chars) |
| `priority` | `"low" \| "medium" \| "high" \| "urgent"` | Yes | Task priority (default `"medium"`) |
| `status` | `"todo" \| "in_progress" \| "completed" \| "archived"` | Yes | Lifecycle status (default `"todo"`) |
| `dueDate` | `string \| null` (ISO 8601) | No | Deadline timestamp with offset |
| `estimatedDurationMinutes` | `number \| null` | No | Estimated effort in minutes (`1..1440`) |
| `scheduledStart` | `string \| null` (ISO 8601) | No | Optional planned start (paired with `scheduledEnd`) |
| `scheduledEnd` | `string \| null` (ISO 8601) | No | Optional planned end (`> scheduledStart`) |
| `category` | `string \| null` | No | Optional category label (e.g., `"Study"`, `"Work"`) |
| `externalEventRef` | `object \| null` | No | Optional `{ provider, calendarId, eventId, lastSyncedAt }` |
| `createdAt` | `string` (ISO 8601) | Yes | Creation timestamp |
| `updatedAt` | `string` (ISO 8601) | Yes | Last update timestamp |
| `completedAt` | `string \| null` (ISO 8601) | No | Completion timestamp when `status === "completed"` |

### 3.3 `users/{userId}/preferences/default`

User scheduling and notification defaults (validated by `userPreferencesSchema` in `src/lib/schemas/preferences.ts`).

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `timeZone` | `string` | Yes | IANA time zone (default `"Asia/Jakarta"`) |
| `defaultReminderMinutes` | `5 \| 10 \| 15 \| 30 \| 60 \| 1440` | Yes | Default reminder lead time (default `30`) |
| `defaultReminderMethod` | `"popup" \| "email"` | Yes | Default Google Calendar reminder method (default `"popup"`) |
| `workingHours` | `object` | Yes | `{ start: "09:00", end: "17:00", daysOfWeek: [1,2,3,4,5] }` |
| `updatedAt` | `string` (ISO 8601) | Yes | Last preference update timestamp |

### 3.4 `users/{userId}/integrations/google`

Encrypted Google OAuth credentials and connection metadata. Never returned directly to the browser.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `provider` | `"google"` | Yes | Integration provider identifier |
| `status` | `"connected" \| "revoked" \| "disconnected"` | Yes | Current token/connection state |
| `googleEmail` | `string` | Yes | Connected Google account email |
| `scopes` | `string[]` | Yes | Granted OAuth scopes |
| `encryptedRefreshToken` | `object \| null` | No | AES-256-GCM envelope: `{ algorithm: "aes-256-gcm", keyVersion: 1, iv: string, authTag: string, ciphertext: string }` |
| `accessTokenExpiresAt` | `string \| null` (ISO 8601) | No | Cached expiry metadata (access tokens are refreshed server-side on demand) |
| `lastSyncedAt` | `string \| null` (ISO 8601) | No | Last successful Google Calendar API call |
| `updatedAt` | `string` (ISO 8601) | Yes | Last integration update timestamp |

---

## 4. Composite Indexes

Defined in [firestore.indexes.json](file:///d:/Project/DayFlow/firestore.indexes.json) for efficient filtered & sorted task queries:

1. `tasks`: `(status ASC, dueDate ASC)`
2. `tasks`: `(priority ASC, dueDate ASC)`
3. `tasks`: `(status ASC, priority ASC, dueDate ASC)`

---

## 5. Security Rules

[firestore.rules](file:///d:/Project/DayFlow/firestore.rules) enforces `allow read, write: if false;` for all client SDK paths so that no browser client can bypass session validation, read encrypted OAuth tokens, or access another user's tasks.

