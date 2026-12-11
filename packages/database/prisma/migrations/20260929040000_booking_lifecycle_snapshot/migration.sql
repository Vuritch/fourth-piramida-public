CREATE SEQUENCE booking_reference_seq AS bigint START WITH 1 INCREMENT BY 1;

ALTER TABLE bookings
  ADD COLUMN requested_capacity_units integer,
  ADD COLUMN selected_option_choice_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  ADD COLUMN promotion_code varchar(50),
  ADD COLUMN submitted_at timestamptz(3),
  ADD COLUMN confirmed_at timestamptz(3);

ALTER TABLE bookings ADD CONSTRAINT bookings_requested_capacity_units_valid
  CHECK (requested_capacity_units IS NULL OR requested_capacity_units BETWEEN 1 AND 10000);

CREATE TABLE booking_lifecycle_events (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  from_status booking_approval_status NOT NULL,
  to_status booking_approval_status NOT NULL,
  actor_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  reason varchar(1000),
  duplicate_acknowledged boolean NOT NULL DEFAULT false,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX booking_lifecycle_events_booking_id_created_at_idx ON booking_lifecycle_events(booking_id, created_at);

CREATE TABLE promotion_redemptions (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE RESTRICT,
  promotion_id uuid NOT NULL REFERENCES promotions(id) ON DELETE RESTRICT,
  partner_company_id uuid NOT NULL REFERENCES partner_companies(id) ON DELETE RESTRICT,
  discount_usd_amount decimal(14,2) NOT NULL CHECK (discount_usd_amount >= 0),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX promotion_redemptions_promotion_id_partner_company_id_idx
  ON promotion_redemptions(promotion_id, partner_company_id);

CREATE TABLE booking_commercial_snapshots (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE RESTRICT,
  base_usd_amount decimal(14,2) NOT NULL,
  addon_usd_amount decimal(14,2) NOT NULL,
  discount_usd_amount decimal(14,2) NOT NULL,
  final_usd_amount decimal(14,2) NOT NULL,
  settlement_currency_code char(3) NOT NULL,
  settlement_amount decimal(14,2) NOT NULL,
  fx_rate_version_id uuid REFERENCES commercial_fx_rates(id) ON DELETE RESTRICT,
  units_per_usd decimal(18,8) NOT NULL,
  details jsonb NOT NULL,
  confirmed_by_user_id uuid NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  confirmed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT booking_snapshot_nonnegative CHECK (
    base_usd_amount >= 0 AND addon_usd_amount >= 0 AND discount_usd_amount >= 0
    AND final_usd_amount >= 0 AND settlement_amount >= 0 AND units_per_usd > 0)
);
CREATE INDEX booking_commercial_snapshots_settlement_currency_code_confirmed_at_idx
  ON booking_commercial_snapshots(settlement_currency_code, confirmed_at);

CREATE FUNCTION reject_booking_financial_snapshot_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Booking commercial snapshots are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER booking_financial_snapshot_no_update_delete
  BEFORE UPDATE OR DELETE ON booking_commercial_snapshots
  FOR EACH ROW EXECUTE FUNCTION reject_booking_financial_snapshot_mutation();
CREATE TRIGGER booking_financial_snapshot_no_truncate
  BEFORE TRUNCATE ON booking_commercial_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION reject_booking_financial_snapshot_mutation();

CREATE FUNCTION reject_booking_lifecycle_event_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Booking lifecycle events are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER booking_lifecycle_event_no_update_delete
  BEFORE UPDATE OR DELETE ON booking_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION reject_booking_lifecycle_event_mutation();
CREATE TRIGGER booking_lifecycle_event_no_truncate
  BEFORE TRUNCATE ON booking_lifecycle_events
  FOR EACH STATEMENT EXECUTE FUNCTION reject_booking_lifecycle_event_mutation();
