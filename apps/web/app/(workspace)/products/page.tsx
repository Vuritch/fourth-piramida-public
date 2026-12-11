import { localizedMetadata } from "@/lib/localization-server";
import { ProductWorkspace } from "@/components/product-workspace";
import type { ProductEditorInitialData, ProductEditorSection } from "@/components/product-dialog";
import { readWorkspaceInitialData } from "@/lib/workspace-initial-data";

export const generateMetadata = () => localizedMetadata(
  "Products",
  "Curated experiences, pricing policies, options, and operational rules."
);

export default async function ProductsPage({ searchParams }: {
  searchParams: Promise<{ productId?: string | string[]; section?: string | string[]; groupId?: string | string[] }>;
}) {
  const { productId, section, groupId } = await searchParams;
  const initialSection: ProductEditorSection | undefined =
    section === "guides" || section === "access" || section === "publish" || section === "preview" ? section : undefined;
  const initialGroupId = typeof groupId === "string" && /^[a-f0-9-]{36}$/i.test(groupId) ? groupId : undefined;
  const initialEditor = typeof productId === "string" && productId
    ? { productId, section: initialSection, groupId: initialGroupId } : undefined;
  let initialData: ProductEditorInitialData | undefined;
  if (initialEditor && /^[a-f0-9-]{36}$/i.test(initialEditor.productId)) {
    const [product, categories] = await Promise.all([
      readWorkspaceInitialData<ProductEditorInitialData["product"]>(`/api/platform/catalog/products/${encodeURIComponent(initialEditor.productId)}`),
      readWorkspaceInitialData<ProductEditorInitialData["categories"]>("/api/platform/catalog/categories"),
    ]);
    if (product?.id === initialEditor.productId && Array.isArray(categories)) {
      initialData = { product, categories: categories.filter(category => category.isActive) };
    }
  }
  return <ProductWorkspace key={JSON.stringify(initialEditor)} initialEditor={initialEditor} initialData={initialData} />;
}
