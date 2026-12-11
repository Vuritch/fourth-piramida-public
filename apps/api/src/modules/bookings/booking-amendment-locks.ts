import { database, databaseSchemaSql } from "../../database.js";

type Tx = Pick<typeof database, "booking" | "product" | "$executeRawUnsafe" | "$queryRawUnsafe">;

/** The booking row is locked by the caller first, as in Delivery 1. */
export async function lockAmendmentInputs(tx: Tx, bookingId: string, targetProductId?: string) {
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId },
    select: { productId: true, partnerCompanyId: true, settlementCurrencyCode: true } });
  for (const id of [...new Set([booking.productId, targetProductId].filter((id): id is string => Boolean(id)))].sort())
    await tx.product.update({ where: { id }, data: { updatedAt: new Date() } });

  // Some catalog writers use ReadCommitted and do not lock a common parent.
  // Row locks alone cannot protect a newly inserted override, access denial,
  // closure or language row. These short-lived shared metadata locks also
  // protect absent rows until approval commits. Never lock or mutate the ledger.
  const metadata = ["product_availability_policies", "product_operating_seasons", "product_date_overrides",
    "product_departure_rules", "product_departure_exceptions", "product_stop_sell_events", "platform_date_stop_sells",
    "guide_assignments", "guides", "guide_absences", "product_access_rules", "partner_groups", "partner_group_memberships",
    "product_age_bands", "product_document_requirements", "product_exception_rules", "product_exception_rule_revisions",
    "product_base_prices", "partner_product_price_overrides", "product_price_components", "product_component_base_prices",
    "partner_product_component_price_overrides", "product_option_groups", "product_option_choices", "product_option_base_prices",
    "partner_product_option_price_overrides", "settlement_currencies", "commercial_fx_rates", "promotions",
    "promotion_products", "promotion_categories", "promotion_redemptions", "booking_tags"].sort();
  await tx.$executeRawUnsafe(`LOCK TABLE ${metadata.map((name) => `${databaseSchemaSql}."${name}"`).join(", ")} IN SHARE MODE`);
  await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.partner_companies WHERE id=$1::uuid FOR SHARE`, booking.partnerCompanyId);
  await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.product_categories WHERE id IN
    (SELECT category_id FROM ${databaseSchemaSql}.products WHERE id=ANY($1::uuid[])) ORDER BY id FOR SHARE`,
  [...new Set([booking.productId, targetProductId].filter(Boolean))]);
}
