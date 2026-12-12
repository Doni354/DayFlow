# Dayflow — Google OAuth 2.0 & Credentials Setup

Target Google Cloud / Firebase project: **`dayflow-b722c`**

---

## 1. Enable Required Google Cloud APIs

Switch `gcloud` to the Dayflow project and enable the Google Calendar, Firestore, and Secret Manager APIs:

```powershell
gcloud config set project dayflow-b722c
gcloud services enable calendar-json.googleapis.com firestore.googleapis.com secretmanager.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

For local server-side Firestore access without downloading a service account JSON key, configure Application Default Credentials (ADC):

```powershell
gcloud auth application-default login
```

---

## 2. Configure the OAuth Consent Screen

1. Open **Google Cloud Console → APIs & Services → OAuth consent screen** for project `dayflow-b722c`.
2. Choose **External** (or **Internal** if restricted to a Workspace org) and fill in:
   - App name: `Dayflow`
   - User support email: your Google account email
   - Developer contact email: your Google account email
3. Add the required scopes:
   - `openid`
   - `https://www.googleapis.com/auth/userinfo.email`
   - `https://www.googleapis.com/auth/userinfo.profile`
   - `https://www.googleapis.com/auth/calendar.events`
4. While the app is in **Testing** publishing status, add your Google account(s) under **Test users**.

---

## 3. Create the Web Application OAuth 2.0 Client

1. Open **APIs & Services → Credentials → Create Credentials → OAuth client ID**.
2. Application type: **Web application** (`dayflow-web`).
3. **Authorized JavaScript origins**:
   - Local: `http://localhost:3000`
   - Production: `https://<your-cloud-run-url>` (add after first Cloud Run deploy)
4. **Authorized redirect URIs**:
   - Local: `http://localhost:3000/api/auth/google/callback`
   - Production: `https://<your-cloud-run-url>/api/auth/google/callback`
5. Copy the **Client ID** and **Client Secret** into `.env.local` (never commit `.env.local`).

---

## 4. Generate Local Cryptography Secrets

Generate a 32-byte AES-256-GCM encryption key (`TOKEN_ENCRYPTION_KEY`) and a 48-byte session signing secret (`SESSION_SECRET`) using Node.js:

```powershell
node -e "console.log('TOKEN_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64')); console.log('SESSION_SECRET=' + require('crypto').randomBytes(48).toString('base64url'));"
```

Paste the generated values into `.env.local` for local development. For Cloud Run production, store **distinct** production secrets in **Google Cloud Secret Manager** (see [DEPLOYMENT.md](file:///d:/Project/DayFlow/docs/DEPLOYMENT.md)).

---

## 5. Security Checklist

- Never expose `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`, `FIREBASE_SERVICE_ACCOUNT_KEY`, or `GEMINI_API_KEY` via `NEXT_PUBLIC_*` variables.
- Never commit `.env.local` or service account JSON files to Git.
- Rotate any API key if it was ever shared in plain text before making the service public.

