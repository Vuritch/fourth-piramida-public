import { createRoot } from "react-dom/client";
import { ProductTable } from "@/components/product-table";
import { EmailCenterWorkspace } from "@/components/email-center-workspace";
import { LocalizationProvider } from "@/components/localization-provider";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { ToastProvider } from "@/components/ui/toast";

const category = { id: "category-1", code: "TEST", name: "Test", isActive: true, sortOrder: 0 };
const product = { id: "tour-1", code: "TEST", name: "Test tour", categoryId: category.id, category,
  serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "DRAFT", bookingCutoffMinutes: 120,
  durationMinutes: 120, publishedAt: null, archivedAt: null, createdAt: "2099-01-01", updatedAt: "2099-01-01" };
const state = { status: 0, requests: [] as { path: string; query: string }[], writes: [] as string[] };
Object.assign(window, { recoveryTest: state });
const params = new URLSearchParams(location.search);
product.status = params.get("productStatus") ?? "DRAFT";
window.fetch = async (input, init) => {
  const url = new URL(String(input), location.origin), path = url.pathname;
  state.requests.push({ path, query: url.search });
  let data: unknown = [];
  if (path.endsWith("/status") && init?.method === "POST") {
    const target = JSON.parse(String(init?.body)).status;
    state.writes.push(target); product.status = target; data = product;
  } else if (path.endsWith("/categories")) data = [category];
  else if (path.endsWith("/products")) {
    if (state.status) return new Response(JSON.stringify({ message: "Test rate limit" }), { status: state.status,
      headers: { "content-type": "application/json", "retry-after": params.get("retryAfter") ?? "120" } });
    const filtered = !url.searchParams.has("status") || url.searchParams.get("status") === product.status;
    data = { items: filtered ? [product] : [], nextCursor: null, total: filtered ? 1 : 0, stats: { total: 1,
      published: Number(product.status === "PUBLISHED"), unpublished: Number(product.status === "UNPUBLISHED"),
      draft: Number(product.status === "DRAFT"), archived: Number(product.status === "ARCHIVED") } };
  } else if (path.endsWith("/mail-delivery/status")) data = { configured: true, workerJob: null };
  else if (path.endsWith("/mail-delivery")) data = { items: [{ id: "mail-1", status: "SENT", attempts: 1,
    createdAt: "2026-10-18T00:00:00Z", sentAt: null, nextAttemptAt: "2026-10-18T00:00:00Z", lastError: null,
    recipient: "fixture@example.invalid", subject: "موعد التجمع للمغادرة", category: params.get("category"),
    classification: "OPERATIONAL", hasAttachments: false, hasPayload: true }], nextCursor: null, summary: { SENT: 1 } };
  return new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
};
const bootstrap = { locale: "en", defaultLocale: "en", direction: "LTR" as const,
  languages: [{ code: "en", name: "English", nativeName: "English", direction: "LTR" as const, isDefault: true }], messages: {}, templates: [] };
createRoot(document.getElementById("root")!).render(
  <LocalizationProvider initialLocale="en" initialDirection="LTR" initialBootstrap={bootstrap}>
    <ToastProvider><ConfirmationProvider>
      {params.has("mail") ? <EmailCenterWorkspace /> : <ProductTable onConfigureProduct={() => {}} onNewProduct={() => {}} />}
    </ConfirmationProvider></ToastProvider>
  </LocalizationProvider>,
);
