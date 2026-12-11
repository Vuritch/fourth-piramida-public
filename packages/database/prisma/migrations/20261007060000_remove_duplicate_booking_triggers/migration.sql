-- Drop duplicate booking triggers that conflict with application-level notifyBookingEvent
DROP TRIGGER IF EXISTS "booking_lifecycle_notification" ON "booking_lifecycle_events";
DROP FUNCTION IF EXISTS "notify_booking_lifecycle"();

DROP TRIGGER IF EXISTS "pickup_assignment_notification" ON "booking_pickup_assignment_events";
DROP FUNCTION IF EXISTS "notify_pickup_assignment"();

-- Remove redundant duplicate notifications created by DB triggers
DELETE FROM "notifications"
WHERE "source_entity_type" IN ('BOOKING_LIFECYCLE_EVENT', 'PICKUP_ASSIGNMENT_EVENT');
