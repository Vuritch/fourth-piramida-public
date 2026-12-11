
import { fetchApiResponse as fetch, requestErrorMessage } from "./api-fetch";
import "server-only";
import { cache } from "react";

import { getInternalApiUrl } from "@/lib/internal-api-proxy";
import { serverLocalization } from "@/lib/localization-server";

export type PublicTripPrice = Readonly<{
  chargeUnit: string;
  amount: string;
  currencyCode: string;
}>;

export type PublicTripAgeBand = Readonly<{
  code: string;
  minAgeYears: number | null;
  maxAgeYears: number | null;
}>;

export type PublicTripChoicePrice = Readonly<{
  unit: string;
  amount: string;
  currencyCode: string;
}>;

export type PublicTripChoice = Readonly<{
  code: string;
  label: string;
  isIncluded: boolean;
  prices: readonly PublicTripChoicePrice[];
}>;

export type PublicTripOptionGroup = Readonly<{
  code: string;
  label: string;
  isRequired: boolean;
  selectionMode: "SINGLE" | "MULTIPLE";
  choices: readonly PublicTripChoice[];
}>;

export type PublicTrip = Readonly<{
  id: string;
  code: string;
  name: string;
  shortDescription: string | null;
  highlights: readonly string[];
  included: readonly string[];
  notIncluded: readonly string[];
  pickupInformation: string | null;
  cancellationCopy: string | null;
  serviceLocation: string;
  durationMinutes: number | null;
  bookingCutoffMinutes: number | null;
  bookingUnit: "PER_PERSON" | "PER_VEHICLE" | "PER_GROUP" | "MIXED";
  guestLanguageCodes: readonly string[];
  guideLanguageMode: string;
  hidePriceOnLanding?: boolean;
  category: Readonly<{ code: string; name: string; sortOrder: number }>;
  coverImage: Readonly<{ url: string; altText: string }> | null;
  gallery?: readonly import("@/components/tour-gallery").TourGalleryPhoto[];
  fromPrice: Readonly<{ amount: string; currencyCode: string; chargeUnit: string;
    basis?: "PERSON" | "VEHICLE" | "GROUP" | "BOOKING" | "SAMPLE_PARTY" }> | null;
  prices: readonly PublicTripPrice[];
  ageBands: readonly PublicTripAgeBand[];
  options: readonly PublicTripOptionGroup[];
}>;

export type VoucherVerificationPassenger = Readonly<{
  name: string;
  ageGroup?: string | undefined;
}>;

export type VoucherVerification = Readonly<{
  valid: boolean;
  status: "CONFIRMED" | "COMPLETED" | "CANCELLED" | "PENDING";
  officialReference: string;
  tourName: string;
  tourCode: string | null;
  serviceLocation: string;
  serviceDate: string | null;
  departureTime: string | null;
  durationMinutes?: number | null | undefined;
  pickupArranged: boolean;
  pickupLocation: string | null;
  roomNumber?: string | null | undefined;
  pickupTime: string | null;
  pickupNote?: string | null | undefined;
  pickupAssignedAt?: string | null | undefined;
  leadGuestName: string;
  guestCount: number;
  adultCount: number;
  childCount: number;
  infantCount: number;
  passengers: readonly VoucherVerificationPassenger[];
  hasPossessionProof: boolean;
  agency: string;
  agencyPhone?: string | null | undefined;
  issuedAt: string;
}>;

export type PublicTripResult =
  | { status: "SUCCESS"; data: PublicTrip }
  | { status: "NOT_FOUND" }
  | { status: "ERROR"; message: string };

export type VoucherVerificationResult =
  | { status: "SUCCESS"; data: VoucherVerification }
  | { status: "NOT_FOUND" }
  | { status: "ERROR"; message: string };

export type PublicCatalogPage = Readonly<{
  items: readonly PublicTrip[]; total: number; catalogTotal: number; nextPage: number | null;
  categories: readonly (PublicTrip["category"] & { count: number })[];
  cities: readonly { name: string; count: number; image: PublicTrip["coverImage"] }[];
  cheapest: PublicTrip | null;
}>;
export const emptyPublicCatalog: PublicCatalogPage = { items: [], total: 0, catalogTotal: 0, nextPage: null, categories: [], cities: [], cheapest: null };
export async function getPublicCatalog(filters: Record<string, string> = {}): Promise<{ trips: readonly PublicTrip[]; page: PublicCatalogPage; error: string | null }> {
  const bootstrap = await serverLocalization();
  const url = new URL("/api/public/catalog/browse", getInternalApiUrl());
  for (const [key, value] of Object.entries(filters)) if (value) url.searchParams.set(key, value);
  if (bootstrap?.locale) url.searchParams.set("locale", bootstrap.locale);
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("Catalog temporarily unavailable (" + response.status + ")");
    const payload = (await response.json()) as { data?: PublicCatalogPage };
    if (!payload.data || !Array.isArray(payload.data.items) || !Number.isInteger(payload.data.total) || !Array.isArray(payload.data.categories) || !Array.isArray(payload.data.cities)) throw new Error("Catalog response is malformed.");
    return { trips: payload.data.items, page: payload.data, error: null };
  } catch (err) { return { trips: [], page: emptyPublicCatalog, error: requestErrorMessage(err, "Service connection error") }; }
}
export async function getPublicTrips(): Promise<readonly PublicTrip[]> { return (await getPublicCatalog()).trips; }

// Direct authoritative trip lookup by tour code (resolves PUBLIC-01 & AG-08: prevents false 404 on 5xx/outages)
export const getPublicTripByCode = cache(async (code: string): Promise<PublicTripResult> => {
  const bootstrap = await serverLocalization();
  const url = new URL(`/api/public/catalog/trips/${encodeURIComponent(code)}`, getInternalApiUrl());
  if (bootstrap?.locale) url.searchParams.set("locale", bootstrap.locale);
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (response.status === 404) return { status: "NOT_FOUND" };
    if (!response.ok) return { status: "ERROR", message: `Tour service temporarily unavailable (${response.status})` };
    const payload = (await response.json()) as { data?: PublicTrip };
    if (!payload || !payload.data) return { status: "ERROR", message: "Malformed tour response." };
    return { status: "SUCCESS", data: payload.data };
  } catch (err) {
    const message = requestErrorMessage(err, "Service connection error");
    return { status: "ERROR", message };
  }
});

// Public voucher verification endpoint for QR code scanner (resolves DOC-01, AG-01, AG-08)
export async function verifyVoucher(ref: string, token?: string): Promise<VoucherVerificationResult> {
  const url = new URL("/api/public/catalog/verify-voucher", getInternalApiUrl());
  url.searchParams.set("ref", ref);
  if (token) url.searchParams.set("token", token);
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (response.status === 404) return { status: "NOT_FOUND" };
    if (!response.ok) return { status: "ERROR", message: `Verification service temporarily unavailable (${response.status})` };
    const payload = (await response.json()) as { data?: VoucherVerification };
    if (!payload || !payload.data) return { status: "ERROR", message: "Malformed verification response." };
    return { status: "SUCCESS", data: payload.data };
  } catch (err) {
    const message = requestErrorMessage(err, "Service connection error");
    return { status: "ERROR", message };
  }
}
