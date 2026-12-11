import { redirect } from "next/navigation";

type Props = {
  params: Promise<{ productId: string }>;
};

export default async function ProductDirectRedirectPage({ params }: Props) {
  const { productId } = await params;
  redirect(`/products?productId=${encodeURIComponent(productId)}`);
}
