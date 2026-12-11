-- Trigger functions must resolve tenant-isolated test schemas as well as public.
-- Store the migration schema's search path on each function.
ALTER FUNCTION "notify_booking_lifecycle"() SET search_path FROM CURRENT;
ALTER FUNCTION "notify_pickup_assignment"() SET search_path FROM CURRENT;
ALTER FUNCTION "notify_statement_event"() SET search_path FROM CURRENT;
