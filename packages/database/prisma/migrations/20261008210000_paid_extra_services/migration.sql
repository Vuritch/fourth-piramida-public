BEGIN;
-- Extend existing option choices; legacy choices keep their existing semantics.
ALTER TABLE product_option_choices
  ADD COLUMN description varchar(1000),
  ADD COLUMN extra_pricing_unit varchar(20),
  ADD COLUMN partner_selectable boolean NOT NULL DEFAULT true,
  ADD COLUMN eligible_adults boolean NOT NULL DEFAULT true,
  ADD COLUMN eligible_children boolean NOT NULL DEFAULT true,
  ADD COLUMN eligible_infants boolean NOT NULL DEFAULT false,
  ADD COLUMN min_quantity integer NOT NULL DEFAULT 1,
  ADD COLUMN max_quantity integer NOT NULL DEFAULT 10000,
  ADD COLUMN extra_config_version integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT product_option_choices_extra_unit_check CHECK
    (extra_pricing_unit IS NULL OR extra_pricing_unit IN ('PER_BOOKING','PER_PASSENGER','PER_UNIT')),
  ADD CONSTRAINT product_option_choices_extra_quantity_check CHECK
    (min_quantity BETWEEN 1 AND 10000 AND max_quantity BETWEEN min_quantity AND 10000),
  ADD CONSTRAINT product_option_choices_extra_eligibility_check CHECK
    (extra_pricing_unit IS DISTINCT FROM 'PER_PASSENGER' OR eligible_adults OR eligible_children OR eligible_infants),
  ADD CONSTRAINT product_option_choices_extra_paid_check CHECK (extra_pricing_unit IS NULL OR NOT is_included);
ALTER TABLE bookings
  ADD COLUMN selected_option_quantities jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN consumed_option_choice_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN submitted_quote_token varchar(64),
  ADD CONSTRAINT bookings_option_quantities_object_check CHECK (jsonb_typeof(selected_option_quantities)='object'),
  ADD CONSTRAINT bookings_submitted_quote_token_check CHECK
    (submitted_quote_token IS NULL OR submitted_quote_token ~ '^[a-f0-9]{64}$');
-- Existing snapshots, commercial revisions, collections, ledger and proposals are untouched.
COMMIT;
