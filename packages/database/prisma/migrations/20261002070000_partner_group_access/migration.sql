ALTER TABLE "products" ADD COLUMN "partner_access_mode" VARCHAR(20) NOT NULL DEFAULT 'PUBLIC',
  ADD CONSTRAINT "products_partner_access_mode_check" CHECK ("partner_access_mode" IN ('PUBLIC','RESTRICTED'));
CREATE TABLE "partner_groups" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "name" VARCHAR(200) NOT NULL, "description" VARCHAR(1000),
  "is_archived" BOOLEAN NOT NULL DEFAULT FALSE, "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(), "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "partner_groups_is_archived_name_idx" ON "partner_groups" ("is_archived", "name");
CREATE TABLE "partner_group_memberships" (
  "group_id" UUID NOT NULL REFERENCES "partner_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "partner_company_id" UUID NOT NULL REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  PRIMARY KEY ("group_id", "partner_company_id")
);
CREATE INDEX "partner_group_memberships_partner_company_id_group_id_idx" ON "partner_group_memberships"("partner_company_id", "group_id");
CREATE TABLE "product_access_rules" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(), "product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "effect" VARCHAR(10) NOT NULL CHECK ("effect" IN ('ALLOW','DENY')),
  "target" VARCHAR(10) NOT NULL CHECK ("target" IN ('PUBLIC','GROUP','PARTNER')),
  "group_id" UUID REFERENCES "partner_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "partner_company_id" UUID REFERENCES "partner_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "start_date" DATE, "end_date" DATE,
  CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date"),
  CHECK (("target"='PUBLIC' AND "group_id" IS NULL AND "partner_company_id" IS NULL) OR
    ("target"='GROUP' AND "group_id" IS NOT NULL AND "partner_company_id" IS NULL) OR
    ("target"='PARTNER' AND "partner_company_id" IS NOT NULL AND "group_id" IS NULL))
);
CREATE INDEX "product_access_rules_product_id_effect_idx" ON "product_access_rules"("product_id", "effect");
CREATE INDEX "product_access_rules_group_id_idx" ON "product_access_rules"("group_id");
CREATE INDEX "product_access_rules_partner_company_id_idx" ON "product_access_rules"("partner_company_id");
