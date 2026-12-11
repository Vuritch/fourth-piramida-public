import { DashboardSkeleton } from "@/components/ui/page-skeletons";

export default function RootLoading() {
  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <DashboardSkeleton />
    </div>
  );
}
