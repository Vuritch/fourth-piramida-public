import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { WalletWorkspace } from "@/components/wallet-workspace";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";

export const generateMetadata = () => localizedMetadata("Partner Wallets", "Offline wallet funding, booking reservations and verified withdrawals.");
export default function PartnerWalletsPage() { return <Suspense fallback={<TablePageSkeleton />}><WalletWorkspace mode="platform" /></Suspense>; }
