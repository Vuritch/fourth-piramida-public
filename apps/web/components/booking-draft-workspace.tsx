"use client";
import { lazy, Suspense, useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import { BookingTable } from "@/components/booking-table";
import type { Mode } from "@/components/booking-dialog";
import { T } from "@/components/localization-provider";
import { PendingEditorDialog } from "@/components/pending-editor-dialog";

const BookingDialog = lazy(() => import("@/components/booking-dialog")
  .then((module) => ({ default: module.BookingDialog })));

export function BookingDraftWorkspace({ mode }: Readonly<{ mode: Mode }>) {
  // activeDialogDraftId: null -> table view; "new" -> new reservation dialog; string -> edit existing draft
  const [dialogDraftId, setDialogDraftId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const editDraft = useCallback((id: string) => setDialogDraftId(id), []);
  const router = useRouter();
  function closeDialog() {
    setDialogDraftId(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("bookingId") || url.searchParams.has("draftId")) {
      url.searchParams.delete("bookingId"); url.searchParams.delete("draftId");
      router.replace(`${url.pathname}${url.search}`, { scroll: false });
    }
  }

  return (
    <div className="min-w-0">
      <Suspense fallback={<p role="status" className="py-8 text-sm text-muted-foreground"><T source="Loading bookings…" /></p>}><BookingTable
        mode={mode}
        refreshKey={refreshKey}
        onNewReservation={() => {
          if (mode === "partner") router.push("/partner/products");
          else setDialogDraftId("new");
        }}
        onEditDraft={editDraft}
      /></Suspense>

      {/* Compact Pop-Up Modal Overlay Dialog */}
      {dialogDraftId !== null && (
        <Suspense fallback={<PendingEditorDialog wide contentClassName="h-[min(90vh,calc(100dvh-2rem))]"
          title={<T source={dialogDraftId === "new" ? "New Reservation" : "Booking Details"} />} onClose={closeDialog} />}>
          <BookingDialog
            key={dialogDraftId}
            mode={mode}
            initialDraftId={dialogDraftId === "new" ? null : dialogDraftId}
            onExit={closeDialog}
            onSaved={() => setRefreshKey(value => value + 1)}
            onSubmitted={() => { closeDialog(); setRefreshKey(value => value + 1); }}
          />
        </Suspense>
      )}
    </div>
  );
}
