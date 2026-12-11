"use client";
import { useEffect, useState } from "react";
import { requestErrorMessage, apiFetch } from "./api-fetch";

export type CancellationReview = { bookingId: string; bookingVersion: number; caseId: string | null; currencyCode: string; unitsPerUsd: string;
  entitlement: string; policyFee: string; finalFee: string; valueReleased: string; retainedConsumedAmount: string; previousFee: string | null;
  counts: { adultCount: number; childCount: number; infantCount: number }; reviewToken: string; expiresAt: string };
export function useCancellationReview(path: string, input: object | null, retry: number) {
  const key = input ? JSON.stringify(input) : "";
  const [result, setResult] = useState<{ key: string; value: CancellationReview } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [tick,setTick] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController(); let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    setResult(null); setFailure(null);
    const timer = setTimeout(() => void apiFetch<CancellationReview>(`${path}/cancellation-review`, {
      method: "POST", headers: { "content-type": "application/json" }, body: key, signal: controller.signal,
    }).then(value => {
      if (controller.signal.aborted) return;
      const requested = JSON.parse(key) as { expectedVersion: number; caseId?: string };
      if (!value || value.bookingVersion !== requested.expectedVersion || value.caseId !== (requested.caseId ?? null) ||
        !/^[A-Z]{3}$/.test(value.currencyCode) || !/^\d+\.\d{8}$/.test(value.unitsPerUsd) || !Number.isFinite(Date.parse(value.expiresAt)) ||
        Date.parse(value.expiresAt) <= Date.now() || typeof value.reviewToken !== "string" || value.reviewToken.length < 20 ||
        !value.counts || !Object.values(value.counts).every(n => Number.isInteger(n) && n >= 0) ||
        ![value.entitlement,value.policyFee,value.finalFee,value.valueReleased,value.retainedConsumedAmount].every(amount => /^\d+\.\d{2}$/.test(amount)))
        throw Error("The cancellation review is invalid. Retry before confirming.");
      setResult({key,value}); expiryTimer = setTimeout(() => { setResult(null); setTick(n => n+1); },Math.max(1,Date.parse(value.expiresAt)-Date.now()));
    }).catch(cause => { if (!controller.signal.aborted) setFailure({key,message:requestErrorMessage(cause, "Unable to review cancellation fees. Please retry.")}); }),200);
    return () => { clearTimeout(timer); clearTimeout(expiryTimer); controller.abort(); };
  },[path,key,retry,tick]);
  return { review: result?.key === key ? result.value : null, error: failure?.key === key ? failure.message : "", loading: Boolean(key && result?.key !== key && failure?.key !== key) };
}
