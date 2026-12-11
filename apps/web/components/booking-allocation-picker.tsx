"use client";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { useEffect, useRef, useState } from "react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, LoaderCircle, Search, Ticket, X } from "lucide-react";

type Booking = { id: string; officialReference: string | null; leadGuestName: string | null };
type Page = { items: readonly Booking[]; selected: Booking | null; nextCursor: string | null };

export function BookingAllocationPicker({
  partnerId,
  currencyCode,
  value,
  onChange,
}: Readonly<{
  partnerId: string;
  currencyCode: string;
  value: string;
  onChange: (id: string) => void;
}>) {
  const translateUi = useT();
  const translate = useT();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<readonly Booking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);
  const pages = useCursorPagination(JSON.stringify([partnerId, currencyCode, query]), 25);

  const url = (after: string | null = pages.cursor) =>
    `/api/platform/bookings/allocation-lookup?${new URLSearchParams({
      partnerCompanyId: partnerId,
      currencyCode,
      search: query,
      limit: String(pages.size),
      ...(value ? { selectedId: value } : {}),
      ...(after ? { cursor: after } : {}),
    })}`;

  async function read(response: Response): Promise<Page> {
    const payload = await response.json();
    if (!response.ok || !payload.data) throw new Error(translate("Unable to load bookings."));
    return payload.data;
  }

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 200);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const request = ++sequence.current;
    if (!partnerId || !currencyCode) {
      setItems([]);
      setCursor(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void fetch(url(), { cache: "no-store", signal: controller.signal })
      .then(read)
      .then((page) => {
        if (request !== sequence.current || controller.signal.aborted) return;
        if (page.selected) {
          setSelectedBooking(page.selected);
        }
        setItems(page.items);
        setCursor(page.nextCursor);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted && request === sequence.current)
          setError(requestErrorMessage(cause, translate("Unable to load bookings.")));
      })
      .finally(() => {
        if (request === sequence.current) setLoading(false);
      });
    return () => controller.abort();
  }, [partnerId, currencyCode, value, query, pages.cursor, pages.size]);

  // If a booking is selected, show the clean Selected Card
  if (value) {
    return (
      <div className="space-y-1.5 animate-in fade-in duration-150">
        <label className="text-xs font-semibold text-foreground">
          <T source="Selected Target Booking" />
        </label>
        <div className="flex items-center justify-between p-3 rounded-2xl border border-primary/30 bg-primary/5 text-xs shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid size-8 place-items-center rounded-xl bg-primary/15 text-primary shrink-0">
              <Ticket className="size-4" />
            </div>
            <div className="min-w-0">
              <span className="font-mono font-bold text-foreground block truncate">
                {selectedBooking?.officialReference ?? value.slice(0, 12)}
              </span>
              {selectedBooking?.leadGuestName && (
                <p className="text-[11px] text-muted-foreground truncate">
                  {selectedBooking.leadGuestName}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedBooking(null);
              onChange("");
              setSearch("");
            }}
            className="h-7 text-xs text-muted-foreground hover:text-foreground cursor-pointer gap-1 px-2.5 rounded-lg"
          >
            <X className="size-3.5" />
            <span className="text-[11px]"><T source="Change" /></span>
          </Button>
        </div>
      </div>
    );
  }

  // When no booking is selected, show the single searchable picker
  return (
    <div className="space-y-2 animate-in fade-in duration-150">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-foreground">
          <T source="Search Booking Reference or Guest" />
        </label>
        <span className="text-[10px] text-muted-foreground">
          <T source="Select from list below" />
        </span>
      </div>

      <div className="relative">
        <Search className="size-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          maxLength={100}
          placeholder={translate("Type booking reference (e.g. FP-...) or guest name...")}
          className="h-9 text-xs ps-8.5 pe-8 rounded-xl bg-background shadow-2xs"
          autoFocus
        />
        {loading && (
          <LoaderCircle className="size-3.5 absolute end-3 top-1/2 -translate-y-1/2 text-primary animate-spin pointer-events-none" />
        )}
      </div>

      {error && <p className="text-xs text-destructive">{translateUi(String(error ?? ""))}</p>}

      {/* Results Dropdown List */}
      <div className="max-h-40 overflow-y-auto rounded-xl border border-border/80 bg-card divide-y divide-border/60 shadow-xs">
        {items.length === 0 ? (
          <p className="p-3 text-center text-xs text-muted-foreground">
            {loading ? <T source="Searching bookings..." /> : <T source="No matching bookings found for this partner." />}
          </p>
        ) : (
          items.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => {
                setSelectedBooking(row);
                onChange(row.id);
              }}
              className="w-full text-start p-2.5 hover:bg-primary/5 transition-colors flex items-center justify-between gap-2 text-xs cursor-pointer group"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Ticket className="size-3.5 text-muted-foreground group-hover:text-primary shrink-0 transition-colors" />
                <div className="min-w-0">
                  <span className="font-mono font-bold text-foreground group-hover:text-primary transition-colors block truncate">
                    {row.officialReference ?? row.id.slice(0, 10)}
                  </span>
                  {row.leadGuestName && (
                    <span className="text-[11px] text-muted-foreground block truncate">
                      {row.leadGuestName}
                    </span>
                  )}
                </div>
              </div>
              <span className="text-[10px] text-primary font-bold opacity-0 group-hover:opacity-100 shrink-0 transition-opacity flex items-center gap-0.5">
                <Check className="size-3" />
                <T source="Select" />
              </span>
            </button>
          ))
        )}
        {(cursor || pages.page > 1) && (
          <div className="p-2 border-t border-border/60 bg-muted/20">
            <Pagination navigation={pages} nextCursor={cursor} count={items.length} busy={loading} />
          </div>
        )}
      </div>
    </div>
  );
}
