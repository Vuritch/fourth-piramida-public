CREATE TABLE "booking_documents" (
  "id" UUID NOT NULL DEFAULT uuidv7(),
  "booking_id" UUID NOT NULL,
  "requirement_id" UUID NOT NULL,
  "passenger_ordinal" INTEGER,
  "original_file_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(80) NOT NULL,
  "byte_size" INTEGER NOT NULL,
  "storage_key" VARCHAR(100) NOT NULL,
  "uploaded_by_user_id" UUID NOT NULL,
  "deleted_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMPTZ(3),
  CONSTRAINT "booking_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "booking_documents_storage_key_key" UNIQUE ("storage_key"),
  CONSTRAINT "booking_documents_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 20971520),
  CONSTRAINT "booking_documents_passenger_ordinal_check" CHECK ("passenger_ordinal" IS NULL OR "passenger_ordinal" >= 0),
  CONSTRAINT "booking_documents_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_documents_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "product_document_requirements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_documents_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "booking_documents_deleted_by_user_id_fkey" FOREIGN KEY ("deleted_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "booking_documents_booking_id_deleted_at_requirement_id_idx"
  ON "booking_documents"("booking_id", "deleted_at", "requirement_id");
