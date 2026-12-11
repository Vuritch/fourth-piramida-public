"use client";
import { T, useT } from "@/components/localization-provider";


import { BadgePercent, Boxes, Plus, Tag } from "lucide-react";
import { Can } from "@/components/access-provider";
import { Button } from "@/components/access-button";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";

import { PageHeader } from "@/components/page-header";
import { AnimatedTabs } from "@/components/ui/animated-tabs";

import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";
import { PendingEditorDialog } from "@/components/pending-editor-dialog";
import type { ProductEditorInitialData, ProductEditorRead, ProductEditorSection } from "@/components/product-dialog";
import type { FixSection } from "@/components/partner-preview-drawer";
import { apiFetch } from "@/lib/api-fetch";

const ProductTable = dynamic(
  () => import("@/components/product-table").then(module => module.ProductTable),
  { loading: () => <TabLoadingSkeleton type="general" /> }
);
const CategoryManagement = dynamic(
  () => import("@/components/category-management").then((module) => module.CategoryManagement),
  {
    loading: () => <TabLoadingSkeleton type="general" />,
  }
);
const ProductDialog = lazy(() => import("@/components/product-dialog").then(module => ({ default: module.ProductDialog })));
const PartnerPreviewModal = dynamic(
  () => import("@/components/partner-preview-drawer").then((module) => module.PartnerPreviewModal),
  {
    ssr: false,
  }
);
const PromotionManagement = dynamic(
  () => import("@/components/promotion-management").then((module) => module.PromotionManagement),
  {
    loading: () => <TabLoadingSkeleton type="pricing" />,
  }
);

type WorkspaceTab = "products" | "categories" | "promotions";
type InitialEditor = { productId: string; section: ProductEditorSection | undefined; groupId: string | undefined };

export function ProductWorkspace({ initialEditor, initialData }: Readonly<{
  initialEditor?: InitialEditor | undefined;
  initialData?: ProductEditorInitialData | undefined;
}>) {
  const translateUi = useT();
  const [dialogProductId, setDialogProductId] = useState<string | null>(initialEditor?.productId ?? null);
  const [deferProductTable, setDeferProductTable] = useState(Boolean(initialEditor));
  const [editorSnapshot, setEditorSnapshot] = useState(initialData);
  const [previewProduct, setPreviewProduct] = useState<{ id: string; name: string; status: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("products");
  const [dialogSection, setDialogSection] = useState(initialEditor?.section);
  const [dialogGroupId, setDialogGroupId] = useState(initialEditor?.groupId);
  const [editorRead, setEditorRead] = useState<ProductEditorRead>();
  const editorReadAbort = useRef<AbortController | null>(null);
  useEffect(() => () => editorReadAbort.current?.abort(), []);

  function openEditor(id: string, section?: ProductEditorSection) {
    editorReadAbort.current?.abort();
    const controller = new AbortController();
    editorReadAbort.current = controller;
    const options = { signal: controller.signal };
    const product = id === "new" ? null : apiFetch<ProductEditorInitialData["product"]>(`/api/platform/catalog/products/${encodeURIComponent(id)}`, options);
    const categories = apiFetch<ProductEditorInitialData["categories"]>("/api/platform/catalog/categories", options);
    setEditorRead(Promise.all([product, categories]).then(
      ([product, categories]) => ({ data: { product, categories } }),
      (error: unknown) => ({ error }),
    ));
    setDialogSection(section);
    setDialogGroupId(undefined);
    setDialogProductId(id);
  }

  function closeEditor() {
    editorReadAbort.current?.abort();
    setEditorRead(undefined);
    setDialogProductId(null);
    setDialogSection(undefined);
    setDialogGroupId(undefined);
    setDeferProductTable(false);
    setEditorSnapshot(undefined);
    setRefreshKey(value => value + 1);
  }

  return (
    <div className="space-y-6" data-admin-theme>
      <PageHeader
        variant="banner"
        eyebrow={translateUi("Commercial Catalog")}
        title={translateUi("Products & Inventory")}
        description={translateUi("Manage tour products, classifications, and commercial promotions.")}
        actions={
          <Can permission="tours.create">
            <Button
              type="button"
              onClick={() => openEditor("new")}
              className="h-10 gap-1.5 rounded-xl bg-[#d4af37] px-4 font-bold text-[#0b1329] shadow-xs transition hover:bg-[#e6c55a] text-xs shrink-0 cursor-pointer"
            >
              <Plus className="size-4" />
              <span className="whitespace-nowrap"><T source={"New Product"} /></span>
            </Button>
          </Can>
        }
      />

      {/* Clean, Minimalist Tab Switcher */}
      <nav
        aria-label={translateUi("Catalog Hub Sections")}
        className="w-full sm:w-auto inline-block p-1 rounded-full border border-border/80 bg-card shadow-2xs overflow-x-auto"
      >
        <AnimatedTabs
          activeId={activeTab}
          className="flex items-center gap-1 min-w-max"
          gliderClassName="font-bold shadow-xs rounded-full"
        >
          <button
            type="button"
            data-tab-id="products"
            onClick={() => setActiveTab("products")}
            className={[
              "flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
              activeTab === "products"
                ? "text-accent-foreground font-bold"
                : "text-muted-foreground hover:text-foreground",
            ].join(" ")}
            aria-current={activeTab === "products" ? "page" : undefined}
          >
            <Boxes className="size-4" aria-hidden="true" />
            <span><T source={"Tour Products"} /></span>
          </button>

          <button
            type="button"
            data-tab-id="categories"
            onClick={() => setActiveTab("categories")}
            className={[
              "flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
              activeTab === "categories"
                ? "text-accent-foreground font-bold"
                : "text-muted-foreground hover:text-foreground",
            ].join(" ")}
            aria-current={activeTab === "categories" ? "page" : undefined}
          >
            <Tag className="size-4" aria-hidden="true" />
            <span><T source={"Categories Taxonomy"} /></span>
          </button>

          <button
            type="button"
            data-tab-id="promotions"
            onClick={() => setActiveTab("promotions")}
            className={[
              "flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
              activeTab === "promotions"
                ? "text-accent-foreground font-bold"
                : "text-muted-foreground hover:text-foreground",
            ].join(" ")}
            aria-current={activeTab === "promotions" ? "page" : undefined}
          >
            <BadgePercent className="size-4" aria-hidden="true" />
            <span><T source={"B2B Promotions"} /></span>
          </button>
        </AnimatedTabs>
      </nav>

      {/* Main Tab Panels */}
      {activeTab === "products" && (deferProductTable ? <TabLoadingSkeleton type="general" /> : (
        <ProductTable
          refreshKey={refreshKey}
          onConfigureProduct={openEditor}
          onPreviewProduct={(product) => setPreviewProduct({ id: product.id, name: product.name, status: product.status })}
          onNewProduct={() => openEditor("new")}
        />
      ))}

      {activeTab === "categories" && <CategoryManagement />}

      {activeTab === "promotions" && <PromotionManagement />}

      {/* Standalone Partner Preview Pop-Up Modal */}
      {previewProduct !== null && (
        <PartnerPreviewModal
          productId={previewProduct.id}
          productName={previewProduct.name}
          productStatus={previewProduct.status}
          isOpen={true}
          onClose={() => setPreviewProduct(null)}
          onFix={(section: FixSection) => {
            const targetId = previewProduct.id;
            setPreviewProduct(null);
            openEditor(targetId, section as ProductEditorSection);
          }}
        />
      )}

      {/* Compact Pop-Up Modal Overlay */}
      {dialogProductId !== null && (
        <Suspense fallback={<PendingEditorDialog wide={dialogProductId !== "new"} closeOnBackdrop
          contentClassName="h-[min(90vh,calc(100dvh-2rem))]"
          title={<T source={dialogProductId === "new" ? "Create new tour" : "Edit tour"} />} onClose={closeEditor} />}>
          <ProductDialog
            key={`${dialogProductId}-${dialogSection ?? "default"}`}
            productId={dialogProductId}
            initialSection={dialogSection}
            initialGroupId={dialogGroupId}
            initialData={editorSnapshot?.product.id === dialogProductId ? editorSnapshot : undefined}
            initialRead={editorRead}
            onProductUpdated={() => setRefreshKey(value => value + 1)}
            onExit={closeEditor}
          />
        </Suspense>
      )}
    </div>
  );
}
