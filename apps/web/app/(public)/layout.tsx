import type { ReactNode } from "react";
import { SmoothScrollProvider } from "@/components/smooth-scroll-provider";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <SmoothScrollProvider>{children}</SmoothScrollProvider>;
}
