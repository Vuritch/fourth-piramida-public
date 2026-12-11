import type { ReactNode } from "react";
import { AuthNavbar } from "@/components/auth-navbar";

export default function AuthLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <AuthNavbar />
      <div className="flex-1 min-w-0">
        {children}
      </div>
    </div>
  );
}
