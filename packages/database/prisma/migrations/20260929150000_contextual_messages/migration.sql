CREATE TYPE "business_message_visibility" AS ENUM ('SHARED', 'INTERNAL');

CREATE TABLE "business_messages" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "booking_id" UUID,
  "statement_id" UUID,
  "visibility" "business_message_visibility" NOT NULL,
  "body" VARCHAR(5000) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "business_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "business_messages_one_target_check" CHECK (num_nonnulls("booking_id", "statement_id") = 1),
  CONSTRAINT "business_messages_body_check" CHECK (length(trim("body")) BETWEEN 1 AND 5000),
  CONSTRAINT "business_messages_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "business_messages_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "partner_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "business_messages_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "business_messages_booking_id_created_at_idx" ON "business_messages"("booking_id", "created_at");
CREATE INDEX "business_messages_statement_id_created_at_idx" ON "business_messages"("statement_id", "created_at");

CREATE FUNCTION "protect_business_messages"() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Business messages are immutable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "business_messages_immutable_guard" BEFORE UPDATE OR DELETE ON "business_messages"
  FOR EACH ROW EXECUTE FUNCTION "protect_business_messages"();
