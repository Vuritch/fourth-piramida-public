ALTER TABLE booking_customer_collections
  ADD COLUMN recording_source varchar(24) NOT NULL DEFAULT 'MANUAL',
  ADD CONSTRAINT booking_collection_recording_source_check
    CHECK (recording_source IN ('MANUAL', 'AUTO_COMPLETION', 'CORRECTION'));
CREATE UNIQUE INDEX booking_collection_one_automatic_completion
  ON booking_customer_collections(booking_id) WHERE recording_source = 'AUTO_COMPLETION';

-- System collection methods have no human creator. Manual methods retain their audit actor.
ALTER TABLE payment_methods ALTER COLUMN created_by_user_id DROP NOT NULL;
