import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — Dayflow",
  description: "How Dayflow handles Google Account, Google Calendar, and personal task data.",
};

export default function PrivacyPolicyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs sm:p-10">
      <header className="border-b border-[var(--border)] pb-5">
        <p className="text-xs font-medium uppercase tracking-wider text-[var(--accent)]">
          Legal &amp; Data Protection
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-3xl">
          Dayflow Privacy Policy
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          Last updated: December 12, 2026
        </p>
      </header>

      <section className="space-y-3 text-sm leading-relaxed text-[var(--foreground)]">
        <h2 className="text-base font-semibold">1. Information We Access</h2>
        <p className="text-[var(--muted-foreground)]">
          When you sign in with Google and connect your calendar, Dayflow requests only the
          minimum OAuth scopes needed to provide schedule management:
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-[var(--muted-foreground)]">
          <li>
            <strong>Identity (`openid`, `email`, `profile`)</strong>: Your name, email address,
            and profile picture to identify your private workspace.
          </li>
          <li>
            <strong>Google Calendar (`https://www.googleapis.com/auth/calendar.events`)</strong>:
            Used to list your calendar events for conflict checks and timeline display, and to
            create, edit, or delete events strictly after your explicit confirmation.
          </li>
        </ul>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-[var(--foreground)]">
        <h2 className="text-base font-semibold">2. How We Use &amp; Protect Your Data</h2>
        <ul className="list-disc space-y-1.5 pl-5 text-[var(--muted-foreground)]">
          <li>
            <strong>Google Calendar as Source of Truth</strong>: Dayflow does not sell, share,
            or use your Google Calendar data for advertising or training third-party AI models.
          </li>
          <li>
            <strong>Human-in-the-Loop AI</strong>: Natural language messages sent to the
            schedule assistant are processed via Google Gemini API solely to parse your
            scheduling intent. Gemini never writes directly to Google Calendar without your
            explicit click on Sync/Confirm.
          </li>
          <li>
            <strong>Encryption at Rest</strong>: OAuth refresh tokens are encrypted server-side
            using AES-256-GCM before storage in Cloud Firestore and are never exposed to the
            browser. Personal tasks, preferences, and chat history are isolated strictly per
            authenticated user ID.
          </li>
        </ul>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-[var(--foreground)]">
        <h2 className="text-base font-semibold">
          3. Google API Services User Data Policy Compliance
        </h2>
        <p className="text-[var(--muted-foreground)]">
          Dayflow&apos;s use and transfer to any other app of information received from Google
          APIs adheres to the{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[var(--accent)] underline underline-offset-2"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-[var(--foreground)]">
        <h2 className="text-base font-semibold">4. Revoking Access &amp; Data Deletion</h2>
        <p className="text-[var(--muted-foreground)]">
          You remain in full control of your data. At any time, you can disconnect Google
          Calendar in{" "}
          <Link href="/settings" className="font-medium text-[var(--accent)] underline">
            Dayflow Settings
          </Link>{" "}
          to revoke your token and permanently delete your encrypted refresh token from
          Firestore, or revoke access directly from your{" "}
          <a
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[var(--accent)] underline underline-offset-2"
          >
            Google Account Permissions
          </a>{" "}
          page.
        </p>
      </section>

      <section className="space-y-2 border-t border-[var(--border)] pt-5 text-sm text-[var(--muted-foreground)]">
        <h2 className="text-base font-semibold text-[var(--foreground)]">5. Contact</h2>
        <p>
          For privacy questions or account data deletion requests, contact{" "}
          <a
            href="mailto:doni.smpn1@gmail.com"
            className="font-medium text-[var(--accent)] underline"
          >
            doni.smpn1@gmail.com
          </a>
          .
        </p>
      </section>
    </article>
  );
}

