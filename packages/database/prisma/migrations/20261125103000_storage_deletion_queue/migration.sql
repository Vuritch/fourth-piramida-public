ALTER TABLE stored_uploads
  DROP CONSTRAINT stored_uploads_state_check,
  ADD CONSTRAINT stored_uploads_state_check CHECK (state IN ('RESERVED', 'STORED', 'PENDING_RM'));

CREATE INDEX booking_documents_removed_cleanup_idx ON booking_documents (deleted_at)
  WHERE deleted_at IS NOT NULL AND purged_at IS NULL;
