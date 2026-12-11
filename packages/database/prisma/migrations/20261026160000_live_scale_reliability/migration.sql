CREATE TABLE prepared_document_downloads (
  token_hash char(64) PRIMARY KEY,
  actor_id text NOT NULL,
  scope text,
  kind varchar(20) NOT NULL,
  document_id text NOT NULL,
  bytes bytea NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 33554432),
  filename text NOT NULL,
  locale varchar(20) NOT NULL,
  expires_at timestamptz(3) NOT NULL
);
CREATE INDEX prepared_document_downloads_expires_idx ON prepared_document_downloads (expires_at);

CREATE TABLE runtime_leases (
  id uuid PRIMARY KEY,
  namespace varchar(80) NOT NULL,
  owner_key varchar(200) NOT NULL,
  expires_at timestamptz(3) NOT NULL
);
CREATE INDEX runtime_leases_owner_idx ON runtime_leases (namespace, owner_key, expires_at);
CREATE INDEX runtime_leases_expires_idx ON runtime_leases (expires_at);

CREATE TABLE booking_document_upload_intents (
  storage_key varchar(80) PRIMARY KEY,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  expires_at timestamptz(3) NOT NULL,
  cleanup_claimed_at timestamptz(3),
  cleanup_attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX booking_document_upload_intents_expires_idx ON booking_document_upload_intents (expires_at);

CREATE INDEX bookings_reference_exact_idx ON bookings (lower(btrim(official_reference))) WHERE official_reference IS NOT NULL;
CREATE INDEX bookings_partner_reference_exact_idx ON bookings (lower(btrim(partner_reference))) WHERE partner_reference IS NOT NULL;
CREATE INDEX notifications_unread_message_source_idx ON notifications (source_entity_id, recipient_user_id)
  WHERE category = 'MESSAGE' AND source_entity_type = 'BUSINESS_MESSAGE' AND read_at IS NULL AND archived_at IS NULL;
