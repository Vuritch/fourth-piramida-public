"use client";

import { lazy, Suspense, type ComponentProps } from "react";
import { PendingEditorDialog } from "@/components/pending-editor-dialog";
import { T } from "@/components/localization-provider";

const WalletForm = lazy(() => import("@/components/wallet-action-form").then(module => ({ default: module.WalletActionForm })));

export function WalletActionForm(props: ComponentProps<typeof WalletForm>) {
  const width = props.action === "top-up" && !props.admin
    ? "max-w-4xl"
    : props.action === "admin-adjustment" || props.action === "top-up" ? "max-w-2xl" : undefined;
  return (
    <Suspense fallback={<PendingEditorDialog compact title={<T source="Loading wallet action…" />} onClose={props.onClose} contentClassName={width} />}>
      <WalletForm {...props} />
    </Suspense>
  );
}
