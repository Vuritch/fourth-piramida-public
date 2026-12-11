-- NULL preserves the automatic all-eligible selection of existing bookings.
-- Existing prices and immutable commercial/cancellation history are untouched.
ALTER TABLE bookings ADD COLUMN selected_option_passenger_quantities jsonb;
ALTER TABLE bookings ADD CONSTRAINT bookings_passenger_option_quantities_object_check
  CHECK (selected_option_passenger_quantities IS NULL OR jsonb_typeof(selected_option_passenger_quantities) = 'object');
