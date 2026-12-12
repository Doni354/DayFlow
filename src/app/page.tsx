import { Suspense } from "react";
import { ScheduleStudio } from "@/components/planner/schedule-studio";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--muted-foreground)]">
          Loading Dayflow Schedule Studio…
        </div>
      }
    >
      <ScheduleStudio />
    </Suspense>
  );
}
