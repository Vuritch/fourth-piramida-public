CREATE TABLE "product_exception_rule_revisions" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "product_id" UUID NOT NULL,
  "rules" JSONB NOT NULL,
  "actor_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_exception_rule_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_exception_rule_revisions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "product_exception_rule_revisions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "product_exception_rule_revisions_product_id_created_at_idx" ON "product_exception_rule_revisions"("product_id", "created_at");
CREATE FUNCTION "protect_product_exception_rule_revisions"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Product exception rule revisions are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "product_exception_rule_revisions_immutable_guard" BEFORE UPDATE OR DELETE ON "product_exception_rule_revisions"
  FOR EACH ROW EXECUTE FUNCTION "protect_product_exception_rule_revisions"();
