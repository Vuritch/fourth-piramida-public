ALTER TABLE booking_lifecycle_events
  ADD COLUMN affected_sections text[] NOT NULL DEFAULT ARRAY[]::text[];
