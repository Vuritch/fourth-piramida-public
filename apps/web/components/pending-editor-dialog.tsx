"use client";

import type { ReactNode } from "react";
import { EditorDialog } from "@/components/editor-dialog";
import { T } from "@/components/localization-provider";
import { Skeleton } from "@/components/ui/skeleton";

export function PendingEditorDialog({ title, onClose, wide = false, compact = false, closeOnBackdrop = false, contentClassName = "" }: Readonly<{
  title: ReactNode;
  onClose: () => void;
  wide?: boolean;
  compact?: boolean;
  closeOnBackdrop?: boolean;
  contentClassName?: string | undefined;
}>) {
  return (
    <EditorDialog
      title={title}
      description={<T source="Loading…" />}
      descriptionVisuallyHidden
      onClose={onClose}
      wide={wide}
      compact={compact}
      closeOnBackdrop={closeOnBackdrop}
      contentClassName={contentClassName}
    >
      <div role="status" className="space-y-4">
        <span className="sr-only"><T source="Loading…" /></span>
        <Skeleton className="h-9 w-2/3 rounded-lg" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    </EditorDialog>
  );
}
