
import { T } from "@/components/localization-provider";
import { localizedMetadata } from "@/lib/localization-server";

import { ShieldX } from "lucide-react";

import { AccessDeniedActions } from "@/components/access-denied-actions";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export const generateMetadata = () => localizedMetadata("Access unavailable");

export default function AccessDeniedPage() {
  return (
    <main className="relative flex min-h-screen items-center justify-center bg-background px-4 py-8 text-foreground sm:px-6">
      <div className="absolute end-4 top-4 sm:end-6 sm:top-6">
        <ThemeToggle />
      </div>

      <Card className="w-full max-w-md">
        <CardHeader className="gap-4">
          <div className="grid size-11 place-items-center rounded-xl bg-destructive/10">
            <ShieldX className="size-5 text-destructive" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight"><T source={"Workspace unavailable"} /></h1>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground"><T source={"You are signed in, but your account does not have permission to open this page."} /></p>
          </div>
        </CardHeader>
        <CardContent>
          <AccessDeniedActions />
        </CardContent>
      </Card>
    </main>
  );
}
