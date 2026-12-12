# Dayflow

**Your Life, In Sync.** — AI-powered Personal Productivity and Schedule Management integrating **Google Calendar**, **Cloud Firestore**, and **Google Gemini**.

## Quickstart (Local Development)

1. Install dependencies:
   ```powershell
   npm install
   ```
2. Copy `.env.example` to `.env.local` and configure required values (see [GOOGLE_OAUTH_SETUP.md](file:///d:/Project/DayFlow/docs/GOOGLE_OAUTH_SETUP.md)).
3. Run quality checks and tests:
   ```powershell
   npm run typecheck
   npm run lint
   npm test
   ```
4. Start the development server:
   ```powershell
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) and [http://localhost:3000/api/health](http://localhost:3000/api/health).

## Documentation

- [System Architecture](file:///d:/Project/DayFlow/docs/ARCHITECTURE.md)
- [Firestore Data Model](file:///d:/Project/DayFlow/docs/DATA_MODEL.md)
- [API Contracts](file:///d:/Project/DayFlow/docs/API_CONTRACTS.md)
- [Implementation Plan & Roadmap](file:///d:/Project/DayFlow/docs/IMPLEMENTATION_PLAN.md)
- [Google OAuth & Credentials Setup](file:///d:/Project/DayFlow/docs/GOOGLE_OAUTH_SETUP.md)
- [Cloud Run Deployment Guide](file:///d:/Project/DayFlow/docs/DEPLOYMENT.md)
