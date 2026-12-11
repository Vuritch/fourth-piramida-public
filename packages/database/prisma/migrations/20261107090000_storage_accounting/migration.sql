CREATE TABLE stored_uploads (
  namespace varchar(40) NOT NULL,
  storage_key varchar(100) NOT NULL,
  partner_company_id uuid,
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  state varchar(12) NOT NULL DEFAULT 'RESERVED' CHECK (state IN ('RESERVED', 'STORED')),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checked_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (namespace, storage_key)
);
CREATE INDEX stored_uploads_partner_company_id_created_at_idx ON stored_uploads(partner_company_id, created_at);
CREATE INDEX stored_uploads_state_created_at_idx ON stored_uploads(state, created_at);
CREATE INDEX stored_uploads_checked_at_idx ON stored_uploads(checked_at);
ALTER TABLE product_image_uploads ADD COLUMN checksum char(64), ADD COLUMN last_referenced_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX product_image_uploads_checksum_key ON product_image_uploads(checksum);
