import { T } from "@/components/localization-provider";
import { Skeleton } from "@/components/ui/skeleton";

export default function PartnerProductsLoading() {
  return <div aria-busy="true" className="min-w-0 space-y-6">
    <p role="status" className="sr-only"><T source="Loading tours…" /></p>
    <div className="space-y-2"><Skeleton className="h-8 w-64 max-w-full motion-reduce:animate-none" /><Skeleton className="h-4 w-20 motion-reduce:animate-none" /></div>
    <Skeleton className="h-12 rounded-xl motion-reduce:animate-none" />
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-6">{[0, 1, 2, 3, 4, 5].map((index) => <div key={index} className="overflow-hidden rounded-2xl border bg-card"><Skeleton className="aspect-[16/10] rounded-none motion-reduce:animate-none" /><div className="space-y-4 p-5"><Skeleton className="h-5 w-3/4 motion-reduce:animate-none" /><Skeleton className="h-4 w-full motion-reduce:animate-none" /><Skeleton className="h-11 w-full motion-reduce:animate-none" /></div></div>)}</div>
  </div>;
}
