# Dayflow — Google Cloud Run Deployment Guide

Target service: **`dayflow-app`**  
Target GCP / Firebase project: **`dayflow-b722c`**

---

## 1. Architecture & Runtime Requirements

- Single stateless **Next.js App Router** service built with `output: "standalone"` (see [next.config.ts](file:///d:/Project/DayFlow/next.config.ts)).
- Listens on Cloud Run's injected `PORT` environment variable (default `8080`) bound to `0.0.0.0`.
- Persistent state stored in **Cloud Firestore** (`dayflow-b722c`).
- Sensitive credentials stored in **Google Cloud Secret Manager** and mounted as environment variables at runtime.

> **Local Environment Note**: Docker is not required locally. Cloud Run and Cloud Build can build the container image remotely directly from source using `gcloud builds submit` or `gcloud run deploy --source .`.

---

## 2. Production Dockerfile Specification (Added in Phase 7)

The Phase 7 `Dockerfile` will use a multi-stage Node 22 Alpine build:
1. `deps`: install dependencies with `npm ci`.
2. `builder`: run `npm run build` producing `.next/standalone`, `.next/static`, and `public/`.
3. `runner`: minimal non-root Node 22 runtime setting `ENV HOSTNAME=0.0.0.0`, `ENV PORT=8080`, copying `.next/standalone`, `.next/static`, and `public/`, and starting `node server.js`.

---

## 3. Secret Manager Setup

Store all production secrets in Secret Manager inside `dayflow-b722c`:

```powershell
gcloud config set project dayflow-b722c

# Create each secret (pipe value without trailing newline)
# Example:
# [System.Text.Encoding]::UTF8.GetBytes($val) | gcloud secrets create GEMINI_API_KEY --data-file=-
```

Required secrets:
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `TOKEN_ENCRYPTION_KEY`
- `SESSION_SECRET`
- `GEMINI_API_KEY`

Grant the Cloud Run runtime service account `roles/secretmanager.secretAccessor` and `roles/datastore.user` (for Firestore).

---

## 4. Deploy Firestore Rules & Indexes

```powershell
firebase deploy --only firestore:rules,firestore:indexes --project dayflow-b722c
```

---

## 5. Build & Deploy to Cloud Run (Remote Cloud Build)

```powershell
gcloud run deploy dayflow-app `
  --source . `
  --project dayflow-b722c `
  --region asia-southeast2 `
  --platform managed `
  --allow-unauthenticated `
  --set-env-vars "NODE_ENV=production,DEFAULT_TIMEZONE=Asia/Jakarta,GOOGLE_CLOUD_PROJECT=dayflow-b722c,GEMINI_MODEL=gemini-4-hydrogen" `
  --set-secrets "GOOGLE_CLIENT_ID=GOOGLE_CLIENT_ID:latest,GOOGLE_CLIENT_SECRET=GOOGLE_CLIENT_SECRET:latest,TOKEN_ENCRYPTION_KEY=TOKEN_ENCRYPTION_KEY:latest,SESSION_SECRET=SESSION_SECRET:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest"
```

After the first deploy returns the Cloud Run HTTPS URL (e.g. `https://dayflow-app-xxxxx-et.a.run.app`):
1. Update `APP_URL` and `GOOGLE_REDIRECT_URI` (`https://<service-url>/api/auth/google/callback`) on the Cloud Run service.
2. Add the same HTTPS callback URL and origin to the Google OAuth Web Client in Google Cloud Console.

---

## 6. Post-Deployment Verification

- `GET https://<service-url>/api/health` returns `200 OK` with `ok: true` and all production readiness booleans `true`.
- Sign in with Google completes OAuth callback and persists encrypted refresh token in Firestore.
- Calendar event list/create/update/delete, task CRUD, Gemini schedule parsing, and deterministic conflict detection work end-to-end.

