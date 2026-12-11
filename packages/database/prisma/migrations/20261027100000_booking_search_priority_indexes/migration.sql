CREATE INDEX bookings_official_prefix_idx ON bookings (lower(official_reference) text_pattern_ops);
CREATE INDEX bookings_partner_prefix_idx ON bookings (lower(partner_reference) text_pattern_ops);
CREATE INDEX bookings_compact_reference_prefix_idx ON bookings (replace(lower(official_reference),'-','') text_pattern_ops);
CREATE INDEX bookings_uuid_prefix_idx ON bookings ((id::text) text_pattern_ops);
