import { database, databaseSchemaSql } from "../../database.js";
import { requireWallet } from "./wallet-core.js";

/** An inspection only: never repairs or rewrites financial history. */
export async function inspectWalletIntegrity() {
  await requireWallet(); const s = databaseSchemaSql;
  return database.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const findings = await tx.$queryRawUnsafe<{ kind: string; id: string }[]>(`
      SELECT 'UNBALANCED_OPERATION' kind,o.id::text id FROM ${s}.financial_operations o WHERE
        (SELECT count(*) FROM ${s}.financial_postings p WHERE p.operation_id=o.id)<2 OR EXISTS(
          SELECT currency_code FROM ${s}.financial_postings p WHERE p.operation_id=o.id GROUP BY currency_code HAVING sum(signed_amount)<>0)
      UNION ALL SELECT 'WALLET_OVER_RESERVED',w.partner_company_id::text FROM ${s}.partner_wallets w WHERE
        EXISTS(SELECT 1 FROM ${s}.wallet_reservations r WHERE r.partner_company_id=w.partner_company_id AND r.status='ACTIVE') AND
        (SELECT coalesce(sum(p.signed_amount),0) FROM ${s}.financial_postings p JOIN ${s}.financial_operations o ON o.id=p.operation_id WHERE o.partner_company_id=w.partner_company_id AND p.account='WALLET') + coalesce((SELECT sum(m.amount_usd) FROM ${s}.monthly_finance_settlements m WHERE m.partner_company_id=w.partner_company_id AND m.created_at >= (SELECT min(r.created_at) FROM ${s}.wallet_reservations r WHERE r.partner_company_id=w.partner_company_id AND r.status='ACTIVE')),0) <
        (SELECT coalesce(sum(r.amount),0) FROM ${s}.wallet_reservations r WHERE r.partner_company_id=w.partner_company_id AND r.status='ACTIVE')
      UNION ALL SELECT 'FUNDING_PROJECTION_MISMATCH',f.booking_id::text FROM ${s}.booking_wallet_funding f WHERE f.captured_usd-f.refunded_usd-f.applied_usd<>(
        SELECT coalesce(sum(p.signed_amount),0) FROM ${s}.financial_postings p WHERE p.booking_id=f.booking_id AND p.account='BOOKING_FUNDING')
      UNION ALL SELECT 'FINANCE_SOURCE_OVER_ALLOCATED',a.source_ledger_entry_id::text FROM ${s}.finance_allocations a JOIN ${s}.ledger_entries l ON l.id=a.source_ledger_entry_id WHERE a.state IN ('RESERVED','CONSUMED') GROUP BY a.source_ledger_entry_id,l.signed_amount HAVING sum(a.amount)>-l.signed_amount
      UNION ALL SELECT 'UNCLAIMED_TOP_UP_PROOF',t.id::text FROM ${s}.wallet_top_up_requests t JOIN ${s}.finance_receipts r ON r.id=t.receipt_id WHERE r.claimed_at IS NULL OR r.partner_company_id<>t.partner_company_id
      UNION ALL SELECT 'PAID_WITHOUT_BANK_PROOF',p.id::text FROM ${s}.wallet_payout_requests p LEFT JOIN ${s}.wallet_payment_attempts a ON a.payout_request_id=p.id LEFT JOIN ${s}.finance_receipts r ON r.id=a.receipt_id WHERE p.status='PAID' AND (a.status IS DISTINCT FROM 'PAID' OR r.claimed_at IS NULL OR r.partner_company_id<>p.partner_company_id)
      UNION ALL SELECT 'ORPHAN_BOOKING_RESERVATION',r.id::text FROM ${s}.wallet_reservations r LEFT JOIN ${s}.bookings b ON b.id=r.source_id LEFT JOIN ${s}.booking_wallet_funding f ON f.booking_id=b.id WHERE r.status='ACTIVE' AND r.source_type='BOOKING' AND (b.id IS NULL OR b.partner_company_id<>r.partner_company_id OR f.source IS DISTINCT FROM 'WALLET' OR b.approval_status::text NOT IN ('SUBMITTED','RESUBMITTED','UNDER_REVIEW'))
      UNION ALL SELECT 'ORPHAN_AMENDMENT_RESERVATION',r.id::text FROM ${s}.wallet_reservations r LEFT JOIN ${s}.booking_amendments a ON a.id=r.source_id LEFT JOIN ${s}.bookings b ON b.id=a.booking_id WHERE r.status='ACTIVE' AND r.source_type='AMENDMENT' AND (a.id IS NULL OR a.status::text<>'PENDING' OR b.partner_company_id<>r.partner_company_id)
      UNION ALL SELECT 'ORPHAN_PAYOUT_RESERVATION',r.id::text FROM ${s}.wallet_reservations r LEFT JOIN ${s}.wallet_payout_requests p ON p.id=r.source_id WHERE r.status='ACTIVE' AND r.source_type='PAYOUT' AND (p.id IS NULL OR p.partner_company_id<>r.partner_company_id OR p.funding_source<>'WALLET' OR p.status IN ('PAID','REJECTED','CANCELLED','FAILED'))
      UNION ALL SELECT 'TOP_UP_OPERATION_MISMATCH',t.id::text FROM ${s}.wallet_top_up_requests t LEFT JOIN ${s}.financial_operations o ON o.id=t.decision_operation_id WHERE t.status='APPROVED' AND (o.id IS NULL OR o.partner_company_id<>t.partner_company_id OR o.action<>'TOP_UP_APPROVED' OR (o.source_id<>t.id AND NOT EXISTS(SELECT 1 FROM ${s}.wallet_events e WHERE e.partner_company_id=t.partner_company_id AND e.source_id=t.id AND e.action='TOP_UP_OPERATION_LINK_CORRECTED' AND e.details->>'operationId'=o.id::text AND e.details->>'originalSourceId'=o.source_id::text AND e.details->>'correctedSourceId'=t.id::text AND e.details->>'creditedUsd'=t.credited_usd::text)) OR t.credited_usd<>(SELECT coalesce(sum(signed_amount),0) FROM ${s}.financial_postings WHERE operation_id=o.id AND account='WALLET' AND currency_code='USD'))
      UNION ALL SELECT 'PAYOUT_OPERATION_MISMATCH',p.id::text FROM ${s}.wallet_payout_requests p JOIN ${s}.wallet_payment_attempts a ON a.payout_request_id=p.id LEFT JOIN ${s}.financial_operations o ON o.id=a.operation_id WHERE p.status='PAID' AND (o.id IS NULL OR o.partner_company_id<>p.partner_company_id OR o.action<>'PAYOUT_PAID' OR o.source_id<>p.id)
      UNION ALL SELECT 'BOOKING_SETTLEMENT_MISMATCH',f.booking_id::text FROM ${s}.booking_wallet_funding f WHERE f.applied_settlement_amount<>(SELECT -coalesce(sum(l.signed_amount),0) FROM ${s}.ledger_entries l WHERE l.booking_id=f.booking_id AND l.source_entity_type='BOOKING_WALLET_FUNDING' AND l.type::text IN ('WALLET_SETTLEMENT','WALLET_SETTLEMENT_CORRECTION'))
      UNION ALL SELECT 'MONTHLY_SETTLEMENT_MISMATCH',m.id::text FROM ${s}.monthly_finance_settlements m WHERE
        m.remaining_overdue_usd<>m.initial_overdue_usd-coalesce((SELECT sum(r.amount_usd) FROM ${s}.monthly_finance_repayments r WHERE r.settlement_id=m.id),0)
        OR m.amount<>coalesce((SELECT sum(x.amount) FROM ${s}.monthly_finance_sources x WHERE x.settlement_id=m.id),0)
        OR -m.amount_usd<>coalesce((SELECT sum(p.signed_amount) FROM ${s}.financial_postings p WHERE p.operation_id=m.operation_id AND p.account='WALLET'),0)
      LIMIT 201`);
    return { checkedAt: new Date().toISOString(), readOnly: true, clean: findings.length === 0, truncated: findings.length > 200, findings: findings.slice(0, 200) };
  }, { isolationLevel: "RepeatableRead", timeout: 20000 });
}
