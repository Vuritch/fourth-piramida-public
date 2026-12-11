-- Record why historical reservation snapshots differ from the current unlimited
-- normal policy. Never alter booked snapshots or invent dated capacity limits.
INSERT INTO "administrative_audit_events" ("category", "entity_type", "entity_id", "action", "detail")
SELECT 'CATALOG', 'PRODUCT', p."product_id", 'LEGACY_CAPACITY_SNAPSHOTS_REVIEWED',
  json_build_object('currentNormalCapacityMode', p."capacity_mode", 'activeLegacySnapshotCount', COUNT(*),
    'reviewReason', 'Current normal tour capacity is unlimited under the approved booking requirements. Existing held/confirmed reservation modes remain historical snapshots. Dated capacity overrides count actual booking guests. No reservation, booking or dated limit was rewritten.')::text
FROM "product_availability_policies" p JOIN "capacity_reservations" r ON r."product_id"=p."product_id"
WHERE p."capacity_mode"='UNLIMITED' AND r."capacity_mode"<>'UNLIMITED' AND r."status" IN ('HELD','CONFIRMED')
GROUP BY p."product_id", p."capacity_mode";
