import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service — Dayflow",
  description: "Terms of Service for using Dayflow personal schedule and productivity assistant.",
};

export default function TermsOfServicePage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs sm:p-10">
      <header className="border-b border-[var(--border)] pb-5">
        <p className="text-xs font-medium uppercase tracking-wider text-[var(--accent)]">
          Legal
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-3xl">
          Dayflow Terms of Service
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          Last updated: December 12, 2026
        </p>
      </header>

      <section className="space-y-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          1. Acceptance of Terms
        </h2>
        <p>
          By accessing or using Dayflow, you agree to these Terms of Service and our{" "}
          <Link href="/privacy" className="font-medium text-[var(--accent)] underline">
            Privacy Policy
          </Link>
          .
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          2. Service Description &amp; User Control
        </h2>
        <p>
          Dayflow provides natural language schedule parsing, personal task tracking,
          conflict detection, and Google Calendar synchronization. You are responsible for
          reviewing AI-generated schedule proposals before confirming any writes to your
          Google Calendar.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          3. Third-Party Services &amp; Notifications
        </h2>
        <p>
          Calendar storage and reminder delivery (popup/email) depend on your Google Calendar
          account settings and platform availability. Dayflow is not responsible for missed
          notifications resulting from third-party outages or revoked permissions.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          4. Acceptable Use &amp; Termination
        </h2>
        <p>
          You agree not to abuse API endpoints, attempt unauthorized access to other users&apos;
          data, or use Dayflow for unlawful activities. You may stop using Dayflow and
          disconnect your Google account at any time from Settings.
        </p>
      </section>

      <section className="space-y-2 border-t border-[var(--border)] pt-5 text-sm text-[var(--muted-foreground)]">
        <h2 className="text-base font-semibold text-[var(--foreground)]">5. Contact</h2>
        <p>
          Questions regarding these terms may be sent to{" "}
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

