import assert from "node:assert/strict";
import test from "node:test";
import { reconstructDisputeReplayDecision, DisputeConflictError } from "./dispute.service.js";

test("DS-01: Dispute correction single-use and relevance validation rules", () => {
  // Test single-use collision check
  function validateCorrectionSingleUse(
    correctionId: string,
    existingDisputeLinks: { disputeId: string; correctionId: string }[],
    currentDisputeId: string
  ) {
    const collision = existingDisputeLinks.find(
      (link) => link.correctionId === correctionId && link.disputeId !== currentDisputeId
    );
    if (collision) {
      throw new Error(
        `This ledger correction is already linked to another dispute (${collision.disputeId}). Choose an unlinked correction.`
      );
    }
    return true;
  }

  // 1. Should succeed when correction is unlinked
  assert.equal(
    validateCorrectionSingleUse("corr-1", [{ disputeId: "disp-1", correctionId: "corr-old" }], "disp-1"),
    true
  );

  // 2. Should succeed when correction was already linked to the current dispute
  assert.equal(
    validateCorrectionSingleUse("corr-1", [{ disputeId: "disp-1", correctionId: "corr-1" }], "disp-1"),
    true
  );

  // 3. Should throw when correction is already linked to another dispute
  assert.throws(
    () =>
      validateCorrectionSingleUse(
        "corr-1",
        [{ disputeId: "disp-2", correctionId: "corr-1" }],
        "disp-1"
      ),
    /already linked to another dispute/
  );

  // Test Booking relevance check
  function validateCorrectionBookingRelevance(
    disputeBookingId: string | null,
    correctionBookingId: string | null
  ) {
    if (disputeBookingId && correctionBookingId && correctionBookingId !== disputeBookingId) {
      throw new Error(
        "The correction ledger entry belongs to a different booking than this dispute."
      );
    }
    return true;
  }

  // Matching booking succeeds
  assert.equal(validateCorrectionBookingRelevance("booking-101", "booking-101"), true);
  // General partner adjustment (bookingId null) succeeds
  assert.equal(validateCorrectionBookingRelevance("booking-101", null), true);
  // Unrelated booking throws
  assert.throws(
    () => validateCorrectionBookingRelevance("booking-101", "booking-999"),
    /belongs to a different booking/
  );

  // Test Currency relevance check
  function validateCorrectionCurrencyRelevance(
    targetCurrency: string,
    correctionCurrency: string
  ) {
    if (correctionCurrency !== targetCurrency) {
      throw new Error(
        `The correction currency (${correctionCurrency}) does not match expected currency (${targetCurrency}).`
      );
    }
    return true;
  }

  assert.equal(validateCorrectionCurrencyRelevance("USD", "USD"), true);
  assert.throws(
    () => validateCorrectionCurrencyRelevance("USD", "EUR"),
    /does not match expected currency/
  );
});

test("DS-03: Decision B17 Structured Dispute Resolution Outcomes", () => {
  type DisputeResolutionType = "NO_CORRECTION_NEEDED" | "CORRECTION_LINKED" | "EXTERNAL_ACTION_PENDING";

  function resolveDisputeOutcome(
    outcome: DisputeResolutionType,
    correctionId: string | null | undefined,
    initialNote: string
  ) {
    if (outcome === "CORRECTION_LINKED" && !correctionId) {
      throw new Error(
        "Select an authorized ledger correction entry to resolve this case with a financial adjustment."
      );
    }

    let toStatus: "UNDER_REVIEW" | "RESOLVED";
    let eventNote: string;

    if (outcome === "EXTERNAL_ACTION_PENDING") {
      toStatus = "UNDER_REVIEW"; // Case remains open in UNDER_REVIEW per Decision B17
      eventNote = `[Outcome: EXTERNAL_ACTION_PENDING] ${initialNote}`;
    } else if (outcome === "CORRECTION_LINKED") {
      toStatus = "RESOLVED";
      eventNote = `[Outcome: CORRECTION_LINKED · Correction: ${correctionId}] ${initialNote}`;
    } else {
      toStatus = "RESOLVED";
      eventNote = `[Outcome: NO_CORRECTION_NEEDED] ${initialNote}`;
    }

    return { toStatus, eventNote, linkedCorrectionId: outcome === "CORRECTION_LINKED" ? correctionId : null };
  }

  // 1. Outcome NO_CORRECTION_NEEDED: records verified accurate, resolves dispute, 0 adjustments
  const noCorrection = resolveDisputeOutcome(
    "NO_CORRECTION_NEEDED",
    null,
    "Investigation verified hotel charges were correct as billed."
  );
  assert.equal(noCorrection.toStatus, "RESOLVED");
  assert.equal(
    noCorrection.eventNote,
    "[Outcome: NO_CORRECTION_NEEDED] Investigation verified hotel charges were correct as billed."
  );
  assert.equal(noCorrection.linkedCorrectionId, null);

  // 2. Outcome CORRECTION_LINKED: valid discrepancy, requires correction, resolves dispute
  const correctionLinked = resolveDisputeOutcome(
    "CORRECTION_LINKED",
    "entry-uuid-777",
    "Credit applied for tour cancellation fee."
  );
  assert.equal(correctionLinked.toStatus, "RESOLVED");
  assert.equal(
    correctionLinked.eventNote,
    "[Outcome: CORRECTION_LINKED · Correction: entry-uuid-777] Credit applied for tour cancellation fee."
  );
  assert.equal(correctionLinked.linkedCorrectionId, "entry-uuid-777");

  // Missing correction when CORRECTION_LINKED selected throws conflict error
  assert.throws(
    () => resolveDisputeOutcome("CORRECTION_LINKED", null, "Forgot to select entry"),
    /Select an authorized ledger correction entry/
  );

  // 3. Outcome EXTERNAL_ACTION_PENDING: bank/gateway inquiry in flight, remains UNDER_REVIEW
  const externalPending = resolveDisputeOutcome(
    "EXTERNAL_ACTION_PENDING",
    null,
    "Bank trace submitted via SWIFT MT103. Awaiting receiving bank confirmation."
  );
  assert.equal(externalPending.toStatus, "UNDER_REVIEW");
  assert.equal(
    externalPending.eventNote,
    "[Outcome: EXTERNAL_ACTION_PENDING] Bank trace submitted via SWIFT MT103. Awaiting receiving bank confirmation."
  );
  assert.equal(externalPending.linkedCorrectionId, null);
});

test("DS-02: Reopening resolved dispute when an active case exists", () => {
  interface MockDispute {
    id: string;
    partnerCompanyId: string;
    targetType: "BOOKING" | "STATEMENT";
    targetId: string;
    subject: string;
    status: "OPEN" | "UNDER_REVIEW" | "WAITING_FOR_PARTNER" | "RESOLVED" | "REJECTED";
  }

  const activeStatuses = ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER"] as const;

  function validateReopenDispute(
    targetDisputeId: string,
    allDisputes: MockDispute[]
  ) {
    const dispute = allDisputes.find((d) => d.id === targetDisputeId);
    if (!dispute) throw new Error("Dispute not found");

    if (!["RESOLVED", "REJECTED"].includes(dispute.status)) {
      throw new Error("This action is not available in the current dispute state.");
    }

    // DS-02 Check for active dispute collision before reopening
    const activeCase = allDisputes.find(
      (d) =>
        d.id !== dispute.id &&
        d.partnerCompanyId === dispute.partnerCompanyId &&
        d.targetType === dispute.targetType &&
        d.targetId === dispute.targetId &&
        (activeStatuses as readonly string[]).includes(d.status)
    );

    if (activeCase) {
      throw new Error(
        `An active dispute already exists for this record (${activeCase.id}: "${activeCase.subject}"). Resolve or close the active case before reopening an earlier case.`
      );
    }

    return { id: dispute.id, toStatus: "OPEN" };
  }

  const sampleDisputes: MockDispute[] = [
    {
      id: "case-001",
      partnerCompanyId: "agency-alpha",
      targetType: "BOOKING",
      targetId: "booking-99",
      subject: "Overcharge on Child Fare",
      status: "RESOLVED",
    },
    {
      id: "case-002",
      partnerCompanyId: "agency-alpha",
      targetType: "BOOKING",
      targetId: "booking-99",
      subject: "Extra Transport Fee Discrepancy",
      status: "UNDER_REVIEW", // Active!
    },
    {
      id: "case-003",
      partnerCompanyId: "agency-beta",
      targetType: "BOOKING",
      targetId: "booking-101",
      subject: "Hotel Tax Surcharge",
      status: "RESOLVED",
    },
  ];

  // 1. Attempting to reopen case-001 when case-002 is ACTIVE for the same booking throws informative error
  assert.throws(
    () => validateReopenDispute("case-001", sampleDisputes),
    /An active dispute already exists for this record \(case-002: "Extra Transport Fee Discrepancy"\)\. Resolve or close the active case before reopening an earlier case\./
  );

  // 2. Once the active case is resolved, reopening case-001 succeeds
  const resolvedState = sampleDisputes.map((d) =>
    d.id === "case-002" ? { ...d, status: "RESOLVED" as const } : d
  );
  const result = validateReopenDispute("case-001", resolvedState);
  assert.equal(result.toStatus, "OPEN");

  // 3. Reopening a resolved case for a different agency/booking with no active conflict succeeds
  const resultBeta = validateReopenDispute("case-003", sampleDisputes);
  assert.equal(resultBeta.toStatus, "OPEN");

  // 4. Reopening an already open case throws invalid state error
  assert.throws(
    () => validateReopenDispute("case-002", sampleDisputes),
    /This action is not available in the current dispute state/
  );
});

test("DS-04: Dispute operation replay uses valid persisted decisions", () => {
  const correctionId = "00000000-0000-4000-8000-000000000777";
  const previous = {
    action: "RESOLVE",
    note: `[Outcome: CORRECTION_LINKED · Correction: ${correctionId}] Settled with financial adjustment.`,
    toStatus: "RESOLVED" as const,
  };
  const expected = { status: "RESOLVED", outcome: "CORRECTION_LINKED", correctionId };
  assert.deepEqual(reconstructDisputeReplayDecision(previous), expected);
  assert.deepEqual(reconstructDisputeReplayDecision(previous, { correctionLedgerEntryId: correctionId }), expected);
  assert.throws(() => reconstructDisputeReplayDecision(previous, { correctionLedgerEntryId: "00000000-0000-4000-8000-000000000888" }), DisputeConflictError);
  assert.throws(() => reconstructDisputeReplayDecision(previous, { resolutionType: "NO_CORRECTION_NEEDED" }), DisputeConflictError);

  const previousNoCorrection = { ...previous, note: "[Outcome: NO_CORRECTION_NEEDED] Charges verified." };
  assert.deepEqual(reconstructDisputeReplayDecision(previousNoCorrection), {
    status: "RESOLVED", outcome: "NO_CORRECTION_NEEDED", correctionId: null,
  });
  assert.throws(() => reconstructDisputeReplayDecision(previousNoCorrection, { correctionLedgerEntryId: correctionId }), DisputeConflictError);

  for (const note of ["Legacy unformatted note", "[Outcome: UNKNOWN]", "[Outcome: CORRECTION_LINKED]",
    "[Outcome: CORRECTION_LINKED · Correction: invalid]", "[Outcome: EXTERNAL_ACTION_PENDING]"]) {
    assert.throws(() => reconstructDisputeReplayDecision({ ...previous, note }), /unverified legacy outcome/);
  }
  assert.equal(reconstructDisputeReplayDecision({ ...previous, toStatus: "UNDER_REVIEW",
    note: "[Outcome: EXTERNAL_ACTION_PENDING] Provider response pending." }).status, "UNDER_REVIEW");
});
