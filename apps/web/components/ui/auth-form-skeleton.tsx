import { T } from "@/components/localization-provider";
import { cn } from "@/lib/utils";
import { Skeleton } from "./skeleton";

export function AuthFormSkeleton({ variant = "centered" }: { variant?: "centered" | "login" | "register" | "two-factor" }) {
  const split = variant !== "centered";
  const registration = variant === "register";
  return (
    <main className={cn("grid min-h-[calc(100vh-4rem)] bg-background",
      split && (registration ? "lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)] xl:grid-cols-[47%_minmax(0,1fr)]"
        : "lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"))}>
      <p role="status" className="sr-only"><T source="Loading page…" /></p>
      {split && <div className="hidden border-e bg-muted/40 lg:flex lg:flex-col lg:justify-between lg:p-12" aria-hidden="true">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-4 w-60 max-w-full" />
      </div>}
      <div className={cn("min-w-0 px-6 py-8 sm:px-10",
        registration ? "lg:px-10 xl:px-14" : "flex flex-col justify-center lg:px-14")}>
        <div className={cn("mx-auto w-full space-y-6", registration ? "max-w-2xl" : "max-w-md")}>
          <div className="space-y-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-9 w-60 max-w-full" />
            <Skeleton className="h-4 w-full max-w-xs" />
          </div>
          <div className={cn("grid gap-4", registration && "rounded-2xl border bg-card p-4 sm:grid-cols-2")}>
            {Array.from({ length: registration ? 6 : variant === "two-factor" ? 1 : 2 }, (_, index) => (
              <div className="space-y-2" key={index}>
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-11 w-full" />
              </div>
            ))}
            <Skeleton className="h-11 w-full rounded-full sm:col-span-full" />
          </div>
        </div>
      </div>
    </main>
  );
}
