"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { BookingDateDay } from "@fourth-piramida/access";
import { requestErrorMessage, fetchApiResponse, readApiData } from "@/lib/api-fetch";
import { calendarRange } from "@/components/partner-date-calendar";
export function usePartnerBookingDates(base: string, productId: string, partnerCompanyId: string, serviceDate: string, enabled: boolean) {
  const [month, setMonth] = useState(() => serviceDate.slice(0, 7) || new Date().toISOString().slice(0, 7));
  const [retry, setRetry] = useState(0);
  const [timeZone, setTimeZone] = useState("UTC");
  const changeMonth = useCallback((next: string) => {
    setMonth(next);
    setRetry(value => value + 1);
  }, []);
  useEffect(() => {
    const refresh = () => setRetry(value => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  const key = JSON.stringify([base, productId, partnerCompanyId, month, retry]);
  const [state, setState] = useState<{
    key: string;
    days: BookingDateDay[];
    loading: boolean;
    error: string;
  }>({
    key: "",
    days: [],
    loading: true,
    error: ""
  });
  const [selected, setSelected] = useState<{
    key: string;
    day: BookingDateDay | null;
  }>({
    key: "",
    day: null
  });
  const selectionKey = JSON.stringify([base, productId, partnerCompanyId, serviceDate, retry]);
  useEffect(() => {
    const controller = new AbortController();
    if (!enabled || !productId) return () => controller.abort();
    setState(prev => ({
      key,
      days: prev.days,
      loading: true,
      error: ""
    }));
    const range = calendarRange(month);
    const query = new URLSearchParams({
      ...range,
      ...(partnerCompanyId ? {
        partnerCompanyId
      } : {})
    });
    void fetchApiResponse(`${base}/products/${productId}/booking-dates?${query}`, {
      signal: controller.signal,
      cache: "no-store"
    }).then(response => readApiData<{
      days: BookingDateDay[];
      serviceFrom: string;
      serviceTo: string;
      timeZone: string;
    }>(response)).then(data => {
      if (!Array.isArray(data.days) || data.serviceFrom !== range.serviceFrom || data.serviceTo !== range.serviceTo || data.days.length !== 42 || data.days.some(day => typeof day.date !== "string" || typeof day.bookable !== "boolean" || typeof day.reason !== "string")) throw new Error("Available dates could not be loaded.");
      if (!controller.signal.aborted) {
        setTimeZone(data.timeZone);
        setState({
          key,
          days: data.days,
          loading: false,
          error: ""
        });
      }
    }).catch(cause => {
      if (!controller.signal.aborted) setState({
        key,
        days: [],
        loading: false,
        error: requestErrorMessage(cause, "Available dates could not be loaded.")
      });
    });
    return () => controller.abort();
  }, [base, productId, partnerCompanyId, month, retry, key, enabled]);
  // Recheck restored and typed dates even when they are outside the displayed month.
  useEffect(() => {
    const controller = new AbortController();
    setSelected(prev => ({
      key: selectionKey,
      day: prev.day?.date === serviceDate ? prev.day : null
    }));
    if (!enabled || !productId || !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) return () => controller.abort();
    const query = new URLSearchParams({
      serviceFrom: serviceDate,
      serviceTo: serviceDate,
      ...(partnerCompanyId ? {
        partnerCompanyId
      } : {})
    });
    void fetchApiResponse(`${base}/products/${productId}/booking-dates?${query}`, {
      signal: controller.signal,
      cache: "no-store"
    }).then(response => readApiData<{
      days: BookingDateDay[];
    }>(response)).then(data => {
      const day = data.days?.[0];
      if (!day || day.date !== serviceDate || typeof day.bookable !== "boolean") throw new Error("Available dates could not be loaded.");
      if (!controller.signal.aborted) setSelected({
        key: selectionKey,
        day
      });
    }).catch(() => {
      if (!controller.signal.aborted) setSelected({
        key: selectionKey,
        day: {
          date: serviceDate,
          bookable: false,
          reason: "This date could not be checked. Retry available dates."
        }
      });
    });
    return () => controller.abort();
  }, [base, productId, partnerCompanyId, serviceDate, retry, selectionKey, enabled]);
  const days = useMemo(() => new Map((state.key === key ? state.days : []).map(day => [day.date, day])), [state, key]);
  const loading = !enabled || state.key !== key || state.loading;
  const allowed = useCallback((date: string) => enabled && !loading && !state.error && (selected.key === selectionKey && selected.day?.date === date ? selected.day.bookable : days.get(date)?.bookable === true), [enabled, selected, selectionKey, loading, days, state.error]);
  const reason = useCallback((date: string) => state.key === key && state.error ? state.error : loading ? "Loading available dates…" : days.get(date)?.reason ?? "This date is unavailable.", [state, key, loading, days]);
  const retryDates = useCallback(() => setRetry(value => value + 1), []);
  return useMemo(() => ({
    month,
    timeZone,
    onMonthChange: changeMonth,
    loading,
    error: state.key === key ? state.error : "",
    days: state.key === key ? state.days : [],
    allowed,
    reason,
    selectedDay: selected.key === selectionKey ? selected.day : null,
    retry: retryDates
  }), [month, timeZone, loading, state, key, allowed, reason, selected, selectionKey, retryDates, changeMonth]);
}
