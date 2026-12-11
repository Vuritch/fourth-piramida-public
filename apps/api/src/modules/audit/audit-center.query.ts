// Immutable sources plus authoritative context; no history writes or repricing.
export const auditCenterQuery = `WITH audit_events AS (
SELECT e.id, e.created_at AS occurred_at, e.actor_id, b.partner_company_id, e.booking_id,
    'BOOKING'::text AS category, 'BOOKING'::text AS entity_type, e.booking_id AS entity_id,
    ('BOOKING_' || e.to_status::text) AS action, e.reason::text AS detail, 'booking_lifecycle_events'::text AS source, jsonb_build_object('approvalStatus',e.from_status) AS before, jsonb_build_object('approvalStatus',e.to_status) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM booking_lifecycle_events e JOIN bookings b ON b.id = e.booking_id
UNION ALL
SELECT e.id, e.created_at, e.actor_id, b.partner_company_id, e.booking_id,
    'BOOKING', 'BOOKING', e.booking_id, 'BOOKING_CORRECTED', e.reason, 'booking_admin_correction_events'::text AS source, e.before AS before, e.after AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM booking_admin_correction_events e JOIN bookings b ON b.id = e.booking_id
 WHERE NOT (e.after ? 'amendmentId') AND NOT EXISTS (SELECT 1 FROM booking_amendments a WHERE a.booking_id=e.booking_id AND a.id::text=e.after->>'appliedAmendmentId' AND a.status='APPLIED' AND a.decided_at IS NOT NULL)
UNION ALL
SELECT e.id, e.created_at, e.actor_id, b.partner_company_id, e.booking_id,
    'PICKUP', 'BOOKING', e.booking_id, 'PICKUP_ASSIGNED', e.reason, 'booking_pickup_assignment_events'::text AS source, e.before AS before, e.after AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM booking_pickup_assignment_events e JOIN bookings b ON b.id = e.booking_id
UNION ALL
SELECT e.id, e.posted_at, e.created_by_user_id, e.partner_company_id, e.booking_id,
    'FINANCE', 'LEDGER_ENTRY', e.id, e.type::text, e.memo, 'ledger_entries'::text AS source, NULL::jsonb AS before, jsonb_build_object('amount',e.signed_amount::text,'currencyCode',e.currency_code) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM ledger_entries e
UNION ALL
SELECT e.id, e.created_at, e.recorded_by_user_id, b.partner_company_id, e.booking_id,
    'FINANCE', 'CUSTOMER_COLLECTION', e.id, ('COLLECTION_' || e.kind::text), e.note, 'booking_customer_collections'::text AS source, NULL::jsonb AS before, jsonb_build_object('amount',e.signed_amount::text,'currencyCode',e.currency_code) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM booking_customer_collections e JOIN bookings b ON b.id = e.booking_id
UNION ALL
SELECT e.collection_id, e.approved_at, e.approved_by_user_id, b.partner_company_id, c.booking_id,
    'FINANCE', 'COLLECTION_CONVERSION', e.collection_id, 'COLLECTION_FX_APPROVED', e.reason, 'booking_customer_collection_conversions'::text AS source, NULL::jsonb AS before, jsonb_build_object('sourceSignedAmount',e.source_signed_amount::text,'sourceCurrencyCode',e.source_currency_code,'settlementSignedAmount',e.settlement_signed_amount::text,'settlementCurrencyCode',e.settlement_currency_code,'unitsPerSource',e.units_per_source::text) AS after, e.approved_at AS recorded_at, NULL::uuid AS request_id
 FROM booking_customer_collection_conversions e
    JOIN booking_customer_collections c ON c.id = e.collection_id
    JOIN bookings b ON b.id = c.booking_id
UNION ALL
SELECT e.id, e.created_at, e.actor_id, s.partner_company_id, NULL::uuid,
    'STATEMENT', 'STATEMENT', e.statement_id, e.action, e.note, 'partner_statement_events'::text AS source, NULL::jsonb AS before, NULL::jsonb AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM partner_statement_events e JOIN partner_statements s ON s.id = e.statement_id
UNION ALL
SELECT e.id, e.created_at, e.actor_id, d.partner_company_id, NULL::uuid,
    'DISPUTE', 'DISPUTE', e.dispute_id, e.action, e.note, 'dispute_events'::text AS source, jsonb_build_object('status',e.from_status) AS before, jsonb_build_object('status',e.to_status) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM dispute_events e JOIN disputes d ON d.id = e.dispute_id
UNION ALL
SELECT e.id, e.requested_at, e.requested_by_id, b.partner_company_id, e.booking_id,
    'BOOKING', 'BOOKING_EXCEPTION', e.id, (e.kind::text || '_REQUESTED'), e.request_note, 'exception_request'::text AS source, NULL::jsonb AS before, jsonb_build_object('status','PENDING','affectedAdultCount',e.affected_adult_count,'affectedChildCount',e.affected_child_count,'affectedInfantCount',e.affected_infant_count) AS after, e.requested_at AS recorded_at, NULL::uuid AS request_id
 FROM booking_exception_cases e JOIN bookings b ON b.id = e.booking_id
UNION ALL
SELECT e.id, e.decided_at, e.decided_by_id, b.partner_company_id, e.booking_id,
    'BOOKING', 'BOOKING_EXCEPTION', e.id, (CASE WHEN e.decision_details->>'withdrawn'='true' THEN e.kind::text||'_REQUEST_WITHDRAWN' ELSE e.kind::text||'_'||e.status::text END), e.decision_reason, 'exception_decision'::text AS source, jsonb_build_object('status','PENDING') AS before, jsonb_build_object('finalAmount',e.final_amount::text,'proposedAmount',e.proposed_amount::text,'currencyCode',e.currency_code,'status',e.status,'affectedAdultCount',e.affected_adult_count,'affectedChildCount',e.affected_child_count,'affectedInfantCount',e.affected_infant_count) AS after, e.decided_at AS recorded_at, NULL::uuid AS request_id
 FROM booking_exception_cases e JOIN bookings b ON b.id = e.booking_id WHERE e.decided_at IS NOT NULL
UNION ALL
SELECT e.id, e.created_at, e.actor_id, NULL::uuid, NULL::uuid,
    'CATALOG', 'PRODUCT', e.product_id, CASE WHEN e.is_stopped THEN 'STOP_SELL' ELSE 'STOP_SELL_RELEASED' END, e.reason, 'product_stop_sell_events'::text AS source, NULL::jsonb AS before, jsonb_build_object('serviceDate',e.service_date,'localTime',e.local_time,'isStopped',e.is_stopped) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM product_stop_sell_events e
UNION ALL
SELECT e.id, e.created_at, e.actor_id, NULL::uuid, NULL::uuid,
    'CATALOG', 'PRODUCT', e.product_id, CASE WHEN e.is_suspended THEN 'AVAILABILITY_SUSPENDED' ELSE 'AVAILABILITY_RESTORED' END, e.reason, 'product_availability_suspension_events'::text AS source, NULL::jsonb AS before, jsonb_build_object('isSuspended',e.is_suspended) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM product_availability_suspension_events e
UNION ALL
SELECT e.id, e.created_at, e.actor_id, NULL::uuid, NULL::uuid,
    'CATALOG', 'PRODUCT', e.product_id, 'PASSENGER_POLICY_CHANGED', e.reason, 'product_passenger_policy_events'::text AS source, e.before AS before, e.after AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM product_passenger_policy_events e
UNION ALL
SELECT e.id, e.created_at, e.actor_id, NULL::uuid, NULL::uuid,
    'CATALOG', 'PRODUCT', e.product_id, 'EXCEPTION_RULES_REVISED', NULL::text, 'product_exception_rule_revisions'::text AS source, (SELECT jsonb_build_object('rules',p.rules) FROM product_exception_rule_revisions p WHERE p.product_id=e.product_id AND (p.created_at,p.id)<(e.created_at,e.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1) AS before, jsonb_build_object('rules',e.rules) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM product_exception_rule_revisions e
UNION ALL
SELECT e.id, e.created_at, e.actor_id, b.partner_company_id, e.booking_id,
    'CAPACITY', 'BOOKING', e.booking_id, ('CAPACITY_' || e.status::text), e.reason, 'capacity_reservation_events'::text AS source, NULL::jsonb AS before, jsonb_build_object('status',e.status) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM capacity_reservation_events e JOIN bookings b ON b.id = e.booking_id
UNION ALL
SELECT e.id, e.created_at, e.created_by_user_id, NULL::uuid, NULL::uuid,
    'PRICING', 'PRODUCT', e.product_id, 'BASE_PRICE_CREATED',
    (e.amount::text || ' ' || e.currency_code::text || ' / ' || e.charge_unit::text), 'product_base_prices'::text AS source, (SELECT jsonb_build_object('amount',p.amount::text,'currencyCode',p.currency_code,'effectiveFrom',p.effective_from) FROM product_base_prices p WHERE p.product_id=e.product_id AND p.charge_unit=e.charge_unit AND (p.created_at,p.id)<(e.created_at,e.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1) AS before, jsonb_build_object('amount',e.amount::text,'currencyCode',e.currency_code,'effectiveFrom',e.effective_from) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM product_base_prices e
UNION ALL
SELECT e.id, e.created_at, e.created_by_user_id, e.partner_company_id, NULL::uuid,
    'PRICING', 'PRODUCT', e.product_id, 'PARTNER_PRICE_CREATED',
    (e.amount::text || ' ' || e.currency_code::text || ' / ' || e.charge_unit::text), 'partner_product_price_overrides'::text AS source, (SELECT jsonb_build_object('amount',p.amount::text,'currencyCode',p.currency_code,'effectiveFrom',p.effective_from) FROM partner_product_price_overrides p WHERE p.product_id=e.product_id AND p.charge_unit=e.charge_unit AND p.partner_company_id=e.partner_company_id AND (p.created_at,p.id)<(e.created_at,e.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1) AS before, jsonb_build_object('amount',e.amount::text,'currencyCode',e.currency_code,'effectiveFrom',e.effective_from) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM partner_product_price_overrides e
UNION ALL
SELECT e.id, e.created_at, e.created_by_user_id, NULL::uuid, NULL::uuid,
    'PRICING', 'PRICE_COMPONENT', e.component_id, 'COMPONENT_PRICE_CREATED',
    (e.amount::text || ' ' || e.currency_code::text), 'product_component_base_prices'::text AS source, (SELECT jsonb_build_object('amount',p.amount::text,'currencyCode',p.currency_code,'effectiveFrom',p.effective_from) FROM product_component_base_prices p WHERE p.component_id=e.component_id AND (p.created_at,p.id)<(e.created_at,e.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1) AS before, jsonb_build_object('amount',e.amount::text,'currencyCode',e.currency_code,'effectiveFrom',e.effective_from) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM product_component_base_prices e
UNION ALL
SELECT e.id, e.created_at, e.created_by_user_id, e.partner_company_id, NULL::uuid,
    'PRICING', 'PRICE_COMPONENT', e.component_id, 'PARTNER_COMPONENT_PRICE_CREATED',
    (e.amount::text || ' ' || e.currency_code::text), 'partner_product_component_price_overrides'::text AS source, (SELECT jsonb_build_object('amount',p.amount::text,'currencyCode',p.currency_code,'effectiveFrom',p.effective_from) FROM partner_product_component_price_overrides p WHERE p.component_id=e.component_id AND p.partner_company_id=e.partner_company_id AND (p.created_at,p.id)<(e.created_at,e.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1) AS before, jsonb_build_object('amount',e.amount::text,'currencyCode',e.currency_code,'effectiveFrom',e.effective_from) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM partner_product_component_price_overrides e
UNION ALL
SELECT e.id, e.created_at, e.created_by_user_id, NULL::uuid, NULL::uuid,
    'PRICING', 'OPTION_CHOICE', e.choice_id, 'OPTION_PRICE_CREATED',
    (e.amount::text || ' ' || e.currency_code::text || ' / ' || e.unit::text), 'product_option_base_prices'::text AS source, (SELECT jsonb_build_object('amount',p.amount::text,'currencyCode',p.currency_code,'effectiveFrom',p.effective_from) FROM product_option_base_prices p WHERE p.choice_id=e.choice_id AND p.unit=e.unit AND (p.created_at,p.id)<(e.created_at,e.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1) AS before, jsonb_build_object('amount',e.amount::text,'currencyCode',e.currency_code,'effectiveFrom',e.effective_from) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM product_option_base_prices e
UNION ALL
SELECT e.id, e.created_at, e.created_by_user_id, e.partner_company_id, NULL::uuid,
    'PRICING', 'OPTION_CHOICE', e.choice_id, 'PARTNER_OPTION_PRICE_CREATED',
    (e.amount::text || ' ' || e.currency_code::text || ' / ' || e.unit::text), 'partner_product_option_price_overrides'::text AS source, (SELECT jsonb_build_object('amount',p.amount::text,'currencyCode',p.currency_code,'effectiveFrom',p.effective_from) FROM partner_product_option_price_overrides p WHERE p.choice_id=e.choice_id AND p.unit=e.unit AND p.partner_company_id=e.partner_company_id AND (p.created_at,p.id)<(e.created_at,e.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1) AS before, jsonb_build_object('amount',e.amount::text,'currencyCode',e.currency_code,'effectiveFrom',e.effective_from) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM partner_product_option_price_overrides e
UNION ALL
SELECT e.booking_id, e.created_at, NULL::uuid, e.partner_company_id, e.booking_id,
    'PRICING', 'PROMOTION', e.promotion_id, 'PROMOTION_REDEEMED',
    (e.discount_usd_amount::text || ' USD discount'), 'promotion_redemptions'::text AS source, NULL::jsonb AS before, jsonb_build_object('discountUsdAmount',e.discount_usd_amount::text) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM promotion_redemptions e
UNION ALL
SELECT e.id, e.created_at, e.created_by_user_id, NULL::uuid, NULL::uuid,
    'SETTINGS', 'COMMERCIAL_FX_RATE', e.id, 'FX_RATE_CREATED', e.reference_source, 'commercial_fx_rates'::text AS source, NULL::jsonb AS before, jsonb_build_object('currencyCode',e.currency_code,'unitsPerUsd',e.units_per_usd::text,'referenceRate',e.reference_rate::text,'referenceSource',e.reference_source,'effectiveFrom',e.effective_from) AS after, e.created_at AS recorded_at, NULL::uuid AS request_id
 FROM commercial_fx_rates e
UNION ALL
SELECT e.id, e.created_at, e.actor_id, e.partner_company_id, NULL::uuid,
    e.category::text, e.entity_type::text, e.entity_id, e.action::text, e.detail::text, 'administrative_audit_events'::text AS source, NULL::jsonb AS before, NULL::jsonb AS after, e.created_at AS recorded_at, e.request_id AS request_id
 FROM administrative_audit_events e

 WHERE NOT (e.entity_type='BOOKING_AMENDMENT' AND
   ((e.action='AMENDMENT_REQUESTED' AND EXISTS (SELECT 1 FROM booking_amendments a WHERE a.id=e.entity_id)) OR
    (e.action='AMENDMENT_INVALIDATED' AND EXISTS (SELECT 1 FROM booking_amendments a WHERE a.id=e.entity_id AND a.decided_at IS NOT NULL AND a.status='INVALIDATED'))))
UNION ALL
SELECT b.id,b.created_at,b.created_by_user_id,b.partner_company_id,b.id,'BOOKING','BOOKING',b.id,'BOOKING_CREATED',NULL::text,'booking_created'::text AS source,NULL::jsonb,NULL::jsonb,b.created_at,NULL::uuid AS request_id FROM bookings b WHERE NOT EXISTS (SELECT 1 FROM administrative_audit_events a WHERE a.entity_type='BOOKING' AND a.entity_id=b.id AND a.action='BOOKING_CREATED')
UNION ALL
SELECT a.id,a.requested_at,a.requested_by_id,b.partner_company_id,a.booking_id,'BOOKING','BOOKING_AMENDMENT',a.id,'AMENDMENT_REQUESTED',a.request_reason,'amendment_request'::text AS source,NULL::jsonb,a.proposed_fields,a.requested_at,NULL::uuid AS request_id FROM booking_amendments a JOIN bookings b ON b.id=a.booking_id
UNION ALL
SELECT a.id,a.decided_at,a.decided_by_id,b.partner_company_id,a.booking_id,'BOOKING','BOOKING_AMENDMENT',a.id,'AMENDMENT_'||a.status,a.decision_reason,'amendment_decision'::text AS source,c.before,COALESCE(c.after,'{}'::jsonb)||jsonb_build_object('status',a.status),a.decided_at,NULL::uuid AS request_id FROM booking_amendments a JOIN bookings b ON b.id=a.booking_id LEFT JOIN LATERAL (SELECT e.before,e.after FROM booking_admin_correction_events e WHERE e.booking_id=a.booking_id AND e.after->>'appliedAmendmentId'=a.id::text AND a.status='APPLIED' ORDER BY e.created_at,e.id LIMIT 1) c ON true WHERE a.decided_at IS NOT NULL
UNION ALL
SELECT e.booking_id,e.confirmed_at,e.confirmed_by_user_id,b.partner_company_id,e.booking_id,'FINANCE','COMMERCIAL_SNAPSHOT',e.booking_id,'COMMERCIAL_ACCEPTED',NULL::text,'commercial_snapshot'::text AS source,NULL::jsonb,jsonb_build_object('settlementAmount',e.settlement_amount::text,'settlementCurrencyCode',e.settlement_currency_code,'baseUsdAmount',e.base_usd_amount::text,'addonUsdAmount',e.addon_usd_amount::text,'discountUsdAmount',e.discount_usd_amount::text,'finalUsdAmount',e.final_usd_amount::text,'commercialTerms',e.details),e.confirmed_at,NULL::uuid AS request_id FROM booking_commercial_snapshots e JOIN bookings b ON b.id=e.booking_id
UNION ALL
SELECT e.id,e.confirmed_at,e.confirmed_by_user_id,b.partner_company_id,e.booking_id,'FINANCE','COMMERCIAL_REVISION',e.id,'COMMERCIAL_REVISED',e.adjustment_reason,'commercial_revision'::text AS source,COALESCE((SELECT jsonb_build_object('settlementAmount',p.settlement_amount::text,'settlementCurrencyCode',p.settlement_currency_code,'baseUsdAmount',p.base_usd_amount::text,'addonUsdAmount',p.addon_usd_amount::text,'discountUsdAmount',p.discount_usd_amount::text,'finalUsdAmount',p.final_usd_amount::text,'commercialTerms',p.details) FROM booking_commercial_revisions p WHERE p.booking_id=e.booking_id AND p.booking_version<e.booking_version ORDER BY p.booking_version DESC LIMIT 1),(SELECT jsonb_build_object('settlementAmount',s.settlement_amount::text,'settlementCurrencyCode',s.settlement_currency_code,'baseUsdAmount',s.base_usd_amount::text,'addonUsdAmount',s.addon_usd_amount::text,'discountUsdAmount',s.discount_usd_amount::text,'finalUsdAmount',s.final_usd_amount::text,'commercialTerms',s.details) FROM booking_commercial_snapshots s WHERE s.booking_id=e.booking_id)),jsonb_build_object('settlementAmount',e.settlement_amount::text,'settlementCurrencyCode',e.settlement_currency_code,'baseUsdAmount',e.base_usd_amount::text,'addonUsdAmount',e.addon_usd_amount::text,'discountUsdAmount',e.discount_usd_amount::text,'finalUsdAmount',e.final_usd_amount::text,'commercialTerms',e.details),e.confirmed_at,NULL::uuid AS request_id FROM booking_commercial_revisions e JOIN bookings b ON b.id=e.booking_id
UNION ALL
SELECT e.id,e.occurred_at,e.recorded_by_user_id,e.partner_company_id,e.booking_id,'FINANCE','PARTNER_TRANSFER',e.id,'TRANSFER_'||e.kind::text,e.note,'partner_transfer'::text AS source,NULL::jsonb,jsonb_build_object('amount',e.amount::text,'currencyCode',e.currency_code,'method',e.method_code,'reference',e.reference),e.created_at,NULL::uuid AS request_id FROM partner_money_transfers e
UNION ALL
SELECT e.id,e.effective_from,e.created_by_user_id,e.partner_company_id,NULL::uuid,'PARTNER','PARTNER_COMPANY',e.partner_company_id,'PAYMENT_TERMS_CHANGED',e.reason,'payment_terms'::text AS source,NULL::jsonb,jsonb_build_object('mode',e.mode,'offsetDays',e.offset_days),e.effective_from,NULL::uuid AS request_id FROM partner_payment_term_versions e
UNION ALL
SELECT e.id,e.created_at,e.actor_id,NULL::uuid,NULL::uuid,'LOCALIZATION','UI_TRANSLATION',e.id,'UI_TRANSLATION_CHANGED',NULL::text,'ui_translation'::text AS source,jsonb_build_object('translation',e.previous_value),jsonb_build_object('translation',e.new_value,'languageCode',e.language_code,'messageKey',e.key),e.created_at,NULL::uuid AS request_id FROM ui_translation_revisions e
UNION ALL
SELECT e.id,e.created_at,e.created_by_user_id,COALESCE(b.partner_company_id,s.partner_company_id,d.partner_company_id),e.booking_id,'MESSAGES','BUSINESS_MESSAGE',e.id,'MESSAGE_SENT',NULL::text,'business_message',NULL::jsonb,jsonb_build_object('body',e.body,'visibility',e.visibility),e.created_at,NULL::uuid
FROM business_messages e LEFT JOIN bookings b ON b.id=e.booking_id LEFT JOIN partner_statements s ON s.id=e.statement_id LEFT JOIN disputes d ON d.id=e.dispute_id
), contextual AS (
 SELECT e.*,COALESCE(e.booking_id,ab.id,d.booking_id,a.booking_id) AS resolved_booking_id,
 COALESCE(e.partner_company_id,ab.partner_company_id,db.partner_company_id,amb.partner_company_id,ep.id) AS resolved_partner_id
 FROM audit_events e
 LEFT JOIN partner_companies ep ON e.entity_type='PARTNER_COMPANY' AND ep.id=e.entity_id
 LEFT JOIN bookings ab ON e.source='administrative_audit_events' AND lower(e.entity_type)='booking' AND ab.id=e.entity_id
 LEFT JOIN booking_documents d ON e.source='administrative_audit_events' AND lower(e.entity_type)='booking_document' AND d.id=e.entity_id
 LEFT JOIN bookings db ON db.id=d.booking_id
 LEFT JOIN booking_amendments a ON e.source='administrative_audit_events' AND e.entity_type='BOOKING_AMENDMENT' AND a.id=e.entity_id
 LEFT JOIN bookings amb ON amb.id=a.booking_id
), enriched AS (
 SELECT e.*,u.name AS actor_name,u.email AS actor_email,u.role AS actor_role,
 COALESCE(pc.display_name,pc.legal_name) AS partner_name,b.official_reference AS booking_reference,
 COALESCE(b.product_id,p.id,c.product_id,g.product_id,ga.product_id) AS product_id,
 COALESCE(bp.name,p.name,cp.name,gp.name,gap.name) AS product_name,
 CASE WHEN action LIKE '%_REQUESTED' THEN 'REQUESTED' WHEN action LIKE '%_REJECTED' OR action='REJECT' THEN 'REJECTED'
 WHEN action LIKE '%_APPLIED' OR action IN ('CANCELLATION_WAIVED','CANCELLATION_OVERRIDDEN','NO_SHOW_WAIVED','NO_SHOW_OVERRIDDEN') THEN 'APPLIED' WHEN action LIKE '%_APPROVED' THEN 'APPROVED' WHEN action='OPERATIONALLY_COMPLETED' THEN 'COMPLETED'
 WHEN action LIKE '%_WITHDRAWN' THEN 'WITHDRAWN' WHEN action LIKE '%_INVALIDATED' OR action='CLOSE' THEN 'CLOSED'
 WHEN action LIKE '%REVIEW_STARTED%' OR action LIKE '%UNDER_REVIEW' THEN 'REVIEWING'
 WHEN actor_id IS NULL THEN 'SYSTEM' ELSE 'RECORDED' END AS outcome
 FROM contextual e
 LEFT JOIN "user" u ON u.id=e.actor_id
 LEFT JOIN partner_companies pc ON pc.id=e.resolved_partner_id
 LEFT JOIN bookings b ON b.id=e.resolved_booking_id LEFT JOIN products bp ON bp.id=b.product_id
 LEFT JOIN products p ON e.entity_type='PRODUCT' AND p.id=e.entity_id
 LEFT JOIN product_price_components c ON e.entity_type='PRICE_COMPONENT' AND c.id=e.entity_id LEFT JOIN products cp ON cp.id=c.product_id
 LEFT JOIN product_option_choices o ON e.entity_type IN ('OPTION_CHOICE','EXTRA_SERVICE') AND o.id=e.entity_id
 LEFT JOIN product_option_groups g ON g.id=o.group_id OR (e.entity_type='OPTION_GROUP' AND g.id=e.entity_id) LEFT JOIN products gp ON gp.id=g.product_id
 LEFT JOIN guide_assignments ga ON e.entity_type='GUIDE_ASSIGNMENT' AND ga.id=e.entity_id LEFT JOIN products gap ON gap.id=ga.product_id
), filtered AS (
 SELECT * FROM enriched e
 WHERE e.occurred_at >= $1::timestamptz AND e.occurred_at < $2::timestamptz
 AND e.occurred_at <= $9::timestamptz AND e.recorded_at <= $9::timestamptz
 AND ($3::text IS NULL OR e.category=$3)
 AND ($4::text IS NULL OR e.actor_name ILIKE '%'||$4||'%' OR e.actor_email ILIKE '%'||$4||'%' OR e.partner_name ILIKE '%'||$4||'%' OR e.booking_reference ILIKE '%'||$4||'%' OR e.product_name ILIKE '%'||$4||'%' OR e.action ILIKE '%'||$4||'%' OR e.entity_id::text ILIKE '%'||$4||'%' OR e.detail ILIKE '%'||$4||'%')
 AND ($5::uuid IS NULL OR e.resolved_partner_id=$5) AND ($6::uuid IS NULL OR e.resolved_booking_id=$6 OR (lower(e.entity_type)='booking' AND e.entity_id=$6))
 AND ($7::text IS NULL OR lower(e.entity_type)=lower($7)) AND ($8::text IS NULL OR e.action ILIKE '%'||$8||'%')
 AND ($10::text IS NULL OR e.outcome=$10) AND ($11::uuid IS NULL OR e.product_id=$11)
)
`;
