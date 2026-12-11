import { Suspense } from "react";
import { localizedMetadata, serverLocalization } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { PartnerProductCatalog, type CatalogPage } from "@/components/partner-product-catalog";
import { readWorkspaceInitialData } from "@/lib/workspace-initial-data";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";
import { partnerCatalogPageSize, partnerCatalogPath } from "@/lib/partner-catalog-query";

async function CatalogContent() {
  const bootstrap = await serverLocalization();
  const locale = bootstrap?.locale;
  const page = locale && await readWorkspaceInitialData<CatalogPage>(
    `${partnerCatalogPath}?${new URLSearchParams({ locale, paged: "1", pageSize: String(partnerCatalogPageSize) })}`
  );
  const initialPage = locale && page && Array.isArray(page.items) && Number.isInteger(page.total) &&
    (page.nextCursor === null || typeof page.nextCursor === "string") ? { locale, page } : undefined;
  return <PartnerProductCatalog initialPage={initialPage} />;
}

export const generateMetadata = () => localizedMetadata(
  "Products",
  "Confidential wholesale experiences catalog, B2B pricing, and availability."
);

export default async function PartnerProductsPage() {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="products"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <CatalogContent />
    </Suspense>
  );
}
