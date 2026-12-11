import type { useT } from "@/components/localization-provider";
import { displayDate } from "@/lib/date-display";

type Translate = ReturnType<typeof useT>;

/** Database notifications retain their audit text; render known event patterns in the active language. */
export function localizedNotificationTitle(value: string, t: Translate): string {
  switch (value) {
    case "Wallet collection corrected": return t("Wallet collection corrected");
    case "Pickup arranged by admin": return t("Pickup arranged by admin");
    case "Pickup updated by admin": return t("Pickup updated by admin");
    case "Hotel pickup assignment updated": return t("Pickup assignment updated");
    case "Hotel and room updated by admin": return t("Hotel and room updated by admin");
    case "Hotel updated by admin": return t("Hotel updated by admin");
    case "Room updated by admin": return t("Room updated by admin");
    case "Booking submitted": return t("Booking submitted");
    case "Booking resubmitted": return t("Booking resubmitted");
    case "New booking submitted for approval": return t("New booking submitted for approval");
    case "Booking resubmitted with updates": return t("Booking resubmitted with updates");
    case "Booking changes requested": return t("Booking changes requested");
    case "Booking rejected": return t("Booking rejected");
    case "Booking confirmed": return t("Booking confirmed");
    case "Pickup assignment updated": return t("Pickup assignment updated");
    case "Statement issue":
    case "New statement issued":
    case "New monthly statement ready":
      return t("New monthly statement ready");
    case "Statement accept":
    case "Statement accepted & signed":
    case "Statement accepted by partner":
      return t("Statement accepted by partner");
    case "Statement dispute":
    case "Statement dispute submitted":
      return t("Statement dispute submitted");
    case "Statement resolve":
    case "Statement dispute resolved":
      return t("Statement dispute resolved");
    case "Statement dispute rejected": return t("Statement dispute rejected");
    case "Dispute information requested": return t("Dispute information requested");
    case "Partner evidence requested":
    case "More information needed for dispute":
      return t("More information needed for dispute");
    case "Partner response received":
    case "Partner replied to dispute":
      return t("Partner replied to dispute");
    case "Commercial Credit Deposited to Wallet":
    case "Tour Earnings Deposited to Wallet":
    case "Wallet balance credited":
    case "Money added to wallet":
      return t("Money added to wallet");
    case "Wallet balance deduction":
    case "Wallet balance deduction confirmed":
    case "Money deducted from wallet":
      return t("Money deducted from wallet");
    case "Tour Earnings: Debt Settled and Funds Deposited to Wallet":
    case "Tour earnings: debt reduced & money added to wallet":
      return t("Tour earnings: debt reduced & money added to wallet");
    case "Tour Earnings Applied to Outstanding Debt":
    case "Tour earnings applied to balance":
      return t("Tour earnings applied to balance");
    case "New wallet deposit submitted":
    case "New deposit proof submitted":
      return t("New deposit proof submitted");
    case "Wallet deposit approved & credited":
    case "Deposit approved & added to wallet":
      return t("Deposit approved & added to wallet");
    case "Top-up request withdrawn by partner":
    case "Deposit request cancelled":
      return t("Deposit request cancelled");
    case "Wallet deposit proof rejected":
    case "Deposit proof rejected":
      return t("Deposit proof rejected");
    case "New bank withdrawal request":
    case "New withdrawal request":
      return t("New withdrawal request");
    case "Bank withdrawal payout completed":
    case "Withdrawal paid to your bank":
      return t("Withdrawal paid to your bank");
    case "Withdrawal terms revised by administration":
    case "Withdrawal terms updated":
      return t("Withdrawal terms updated");
    case "Wallet spending access restricted":
    case "Wallet spending paused":
      return t("Wallet spending paused");
    case "Wallet spending access restored":
    case "Wallet spending restored":
      return t("Wallet spending restored");
    case "Bank destination verified":
    case "Bank account approved":
      return t("Bank account approved");
    case "Bank destination revoked":
    case "Bank account removed":
      return t("Bank account removed");
    case "Booking document updated":
    case "New document uploaded":
      return t("New document uploaded");
    case "Booking document reviewed":
    case "Document approved":
      return t("Document approved");
    case "Document rejected":
      return t("Document rejected");
    case "Partner payment recorded": return t("Partner payment recorded");
    case "Partner payout recorded": return t("Partner payout recorded");
    case "Partner payment due soon": return t("Partner payment due soon");
    case "Partner payment due today": return t("Partner payment due today");
    case "Partner payment overdue": return t("Partner payment overdue");
    case "Partner payment overdue 7 days": return t("Partner payment overdue 7 days");
    case "Partner payment overdue 14 days": return t("Partner payment overdue 14 days");
    case "Booking exception requested": return t("Booking exception requested");
    case "Booking exception decided": return t("Booking exception decided");
    case "Cancellation request awaiting admin approval":
    case "Cancellation request submitted":
      return t("Cancellation request submitted");
    case "Cancellation decision recorded": return t("Cancellation decision recorded");
    case "Cancellation request withdrawn": return t("Cancellation request withdrawn");
    case "Cancellation request rejected": return t("Cancellation request rejected");
    case "Booking cancellation applied automatically":
    case "Booking cancelled automatically":
      return t("Booking cancelled automatically");
    case "Cancelled booking finance needs review": return t("Cancelled booking finance needs review");
    case "Booking amendment withdrawn":
    case "Booking change request cancelled":
      return t("Booking change request cancelled");
    case "Booking amendment updated": return t("Booking amendment updated");
    case "Booking change awaiting approval":
    case "Change requested on confirmed booking":
      return t("Change requested on confirmed booking");
    case "Booking change rejected": return t("Booking change rejected");
    case "Booking details updated": return t("Booking details updated");
    case "Booking details updated by admin": return t("Booking details updated by admin");
    case "Booking service timing verified by admin": return t("Booking service timing verified by admin");
    case "Tour Time Slot cancelled by Platform Admin":
    case "Tour departure cancelled by admin":
      return t("Tour departure cancelled by admin");
    case "Booking withdrawn due to tour time slot cancellation": return t("Booking withdrawn due to tour time slot cancellation");
    case "Tour Time Slot moved by Platform Admin":
    case "Tour departure time changed":
      return t("Tour departure time changed");
    case "Tour Time Slot started with pending requirements": return t("Tour Time Slot started with pending requirements");
    case "Tour completed with missing details": return t("Tour completed with missing details");
    case "Tour completed: requirements need review": return t("Tour completed: requirements need review");
    case "Hotel suggestion submitted": return t("Hotel suggestion submitted");
    case "Hotel suggestion resolved": return t("Hotel suggestion resolved");
    case "New shared message": return t("New shared message");
    case "Financial review required": return t("Financial review required");
    case "Booking not ready: missing requirements": return t("Booking not ready: missing requirements");
    case "Booking details pending: missing requirements": return t("Booking details pending: missing requirements");
    case "Booking requirements completed": return t("Booking requirements completed");
    case "Booking requirement waived by admin": return t("Booking requirement waived by admin");
    case "Company profile updated": return t("Company profile updated");
    case "Partner status updated": return t("Partner status updated");
    case "Welcome to Fourth Piramida! Your B2B partner account is active.": return t("Welcome to Fourth Piramida! Your B2B partner account is active.");
    case "Action required": return t("Action required");
    default: return t(value);
  }
}

export function localizedNotificationBody(value: string, t: Translate): string {
  const collectionCorrection = value.match(/^Booking (.+): wallet earnings adjusted by (-?[0-9.]+) USD\.$/);
  if (collectionCorrection) return t("Booking {reference}: wallet earnings adjusted by {amount} USD.", { reference: collectionCorrection[1]!, amount: collectionCorrection[2]! });
  const stripped = value.replace(/:\s*$/, "");
  if (value.startsWith("Your existing commercial credit of") || value.startsWith("Commercial credit of")) {
    const raw = value.replace(/^.*credit of\s+/, "").replace(/\s+has been deposited.*$/, "").replace(/\s*\(\$[^)]+\)/, "");
    return t("{amount} from your account balance was added to your wallet.", { amount: raw.trim() });
  }
  const deduct = value.match(/^Your wallet balance was adjusted by -?([0-9.,]+)\s*([A-Z]{3})? by Platform Admin \(Ref: ([^)]+)\)\. Reason: (.*)$/);
  if (deduct) {
    return t("${amount} {currency} was deducted from your wallet by Admin. Reason: {reason} (Ref: {ref})", {
      amount: deduct[1]!,
      currency: deduct[2] ?? "USD",
      ref: deduct[3]!,
      reason: deduct[4]!,
    });
  }
  if (value === "A Partner statement has a new review action.") {
    return t("Your monthly statement is ready for review.");
  }
  const arrangement = value.match(/^([^\n]+): Admin (arranged|updated) pickup\.\nPickup: (\d{4}-\d{2}-\d{2}) · ([0-2]\d:[0-5]\d)\nGuest instructions: ("(?:[^"\\]|\\.)*")$/);
  if (arrangement) {
    try {
      const instructions = JSON.parse(arrangement[5]!) as string;
      return [arrangement[2] === "arranged" ? t("{reference}: Admin arranged pickup.", { reference: arrangement[1]! }) : t("{reference}: Admin updated pickup.", { reference: arrangement[1]! }),
        t("Pickup: {date} · {time}", { date: displayDate(arrangement[3]!), time: arrangement[4]! }),
        t("Guest instructions: {instructions}", { instructions: instructions === "No guest instructions" ? t("No guest instructions") : instructions })].join("\n");
    } catch { return value; }
  }
  const pickup = value.match(/^([^\n]+): Admin updated pickup details\.\n(.+)$/s);
  if (pickup) {
    try {
      const changes = pickup[2]!.split("\n").map((line) => {
        // JSON-quoted values preserve arbitrary hotel names without trusting their content as a template.
        const match = line.match(/^(Hotel|Room): ("(?:[^"\\]|\\.)*") → ("(?:[^"\\]|\\.)*")$/);
        if (!match) throw new Error("Invalid pickup change notice");
        const display = (raw: string) => {
          const text = JSON.parse(raw) as string;
          return text === "Not provided" ? t("Not provided") : text;
        };
        const values = { before: display(match[2]!), after: display(match[3]!) };
        return match[1] === "Hotel" ? t("Hotel: {before} → {after}", values) : t("Room: {before} → {after}", values);
      });
      return [t("{reference}: Admin updated pickup details.", { reference: pickup[1]! }), ...changes].join("\n");
    } catch { return value; }
  }
  if (value === "A Partner statement has a new review action.") {
    return t("A Partner statement has a new review action.");
  }
  if (value === "A business record has a new shared message.") {
    return t("A business record has a new shared message.");
  }
  const reference = (suffix: string) => {
    const raw = value.slice(0, -suffix.length);
    return raw === "A booking" ? t("A booking") : raw;
  };
  if (value.endsWith(" requires your attention.")) {
    return t("{reference} requires your attention.", { reference: reference(" requires your attention.") });
  }
  if (value.endsWith(" has updated pickup details.")) {
    return t("{reference} has updated pickup details.", { reference: reference(" has updated pickup details.") });
  }
  if (value.endsWith(" has a new suggestion update.")) {
    return t("{name} has a new suggestion update.", { name: reference(" has a new suggestion update.") });
  }
  if (value.endsWith(" has a financial discrepancy to review.")) {
    return t("{reference} has a financial discrepancy to review.",
      { reference: reference(" has a financial discrepancy to review.") });
  }
  const exception = value.match(/^(.*) has a (.+) update\.$/);
  if (exception) {
    return t("{reference} has a {kind} update.",
      { reference: exception[1] === "A booking" ? t("A booking") : exception[1] ?? "", kind: t(exception[2] ?? "") });
  }
  const transfer = value.match(/^([0-9.,-]+) ([A-Z]{3}) was recorded on your company account\.$/);
  if (transfer) {
    return t("{amount} {currency} was recorded on your company account.",
      { amount: transfer[1] ?? "", currency: transfer[2] ?? "" });
  }
  const currentWarning = value.match(/^(.*): Missing (.*)\. (Complete the listed booking details before the Tour Time Slot\.|Upload the missing required documents and complete the listed details before the Tour Time Slot\.)( Missing required documents will cause automatic cancellation when the Tour Time Slot starts, according to this booking's policy\.)?$/);
  if (currentWarning) {
    const values = { reference: currentWarning[1] ?? "", missingSummary: currentWarning[2] ?? "" };
    if (currentWarning[4]) return t("{reference}: Missing {missingSummary}. Upload the missing required documents and complete the listed details before the Tour Time Slot. Missing required documents will cause automatic cancellation when the Tour Time Slot starts, according to this booking's policy.", values);
    if (currentWarning[3]?.startsWith("Upload")) return t("{reference}: Missing {missingSummary}. Upload the missing required documents and complete the listed details before the Tour Time Slot.", values);
    return t("{reference}: Missing {missingSummary}. Complete the listed booking details before the Tour Time Slot.", values);
  }
  const documentWarning = value.match(/^(.*): Missing (.*)\. Upload required documents before departure to avoid automatic cancellation and policy fees\.$/);
  if (documentWarning) return t("{reference}: Missing {missingSummary}. Upload required documents before the tour time slot to avoid automatic cancellation and policy fees.", {
    reference: documentWarning[1] ?? "", missingSummary: documentWarning[2] ?? "",
  });
  const missingMatch = value.match(/^(.*): Missing (.*) within 24 hours of departure\. Please update before departure to avoid cancellation\.$/);
  if (missingMatch) {
    return t("{reference}: Missing {missingSummary} within 24 hours of tour time slot. Please update before the tour time slot to avoid cancellation.", {
      reference: missingMatch[1] ?? "",
      missingSummary: missingMatch[2] ?? "",
    });
  }
  const completeMatch = value.match(/^(.*): All pre-departure requirements and documents are now complete\.$/);
  if (completeMatch) {
    return t("{reference}: All pre-tour requirements and documents are now complete.", {
      reference: completeMatch[1] ?? "",
    });
  }
  const profileMatch = value.match(/^Platform operations updated your company profile details \((.*)\)\.$/);
  if (profileMatch) {
    return t("Platform operations updated your company profile details ({fields}).", { fields: profileMatch[1] ?? "" });
  }
  if (value === "Platform operations updated your company profile details.") {
    return t("Platform operations updated your company profile details.");
  }
  const statusMatch = value.match(/^Your company status was changed from (.*) to (.*)\.(?: Reason: (.*))?$/);
  if (statusMatch) {
    return statusMatch[3]
      ? t("Your company status was changed from {fromStatus} to {toStatus}. Reason: {reason}", { fromStatus: statusMatch[1] ?? "", toStatus: statusMatch[2] ?? "", reason: statusMatch[3] })
      : t("Your company status was changed from {fromStatus} to {toStatus}.", { fromStatus: statusMatch[1] ?? "", toStatus: statusMatch[2] ?? "" });
  }
  const confirmMatch = value.match(/^Booking (.*) has been confirmed by Admin and is ready for tour service\.$/);
  if (confirmMatch) {
    return t("Booking {reference} has been confirmed by Admin and is ready for tour service.", {
      reference: confirmMatch[1] ?? "",
    });
  }
  const rejectMatch = value.match(/^Booking (.*) was rejected\. Reason: (.*)$/);
  if (rejectMatch) {
    return t("Booking {reference} was rejected. Reason: {reason}", {
      reference: rejectMatch[1] ?? "",
      reason: rejectMatch[2] ?? "",
    });
  }
  const changeSectionMatch = value.match(/^Admin requested changes for (.*) \((.*)\): (.*)$/);
  if (changeSectionMatch) {
    return t("Admin requested changes for {reference} ({sections}): {reason}", {
      reference: changeSectionMatch[1] ?? "",
      sections: changeSectionMatch[2] ?? "",
      reason: changeSectionMatch[3] ?? "",
    });
  }
  const changeSimpleMatch = value.match(/^Admin requested changes for (.*): (.*)$/);
  if (changeSimpleMatch) {
    return t("Admin requested changes for {reference}: {reason}", {
      reference: changeSimpleMatch[1] ?? "",
      reason: changeSimpleMatch[2] ?? "",
    });
  }
  const withdrawNoteMatch = value.match(/^Booking (.*) was withdrawn: (.*)$/);
  if (withdrawNoteMatch) {
    return t("Booking {reference} was withdrawn: {note}", {
      reference: withdrawNoteMatch[1] ?? "",
      note: withdrawNoteMatch[2] ?? "",
    });
  }
  const withdrawSimpleMatch = value.match(/^Booking (.*) was withdrawn\.$/);
  if (withdrawSimpleMatch) {
    return t("Booking {reference} was withdrawn.", {
      reference: withdrawSimpleMatch[1] ?? "",
    });
  }
  const submitResubmitMatch = value.match(/^Booking (.*) was resubmitted with updates for approval\.$/);
  if (submitResubmitMatch) {
    return t("Booking {reference} was resubmitted with updates for approval.", {
      reference: submitResubmitMatch[1] ?? "",
    });
  }
  const submitNewMatch = value.match(/^New booking (.*) was submitted for approval\.$/);
  if (submitNewMatch) {
    return t("New booking {reference} was submitted for approval.", {
      reference: submitNewMatch[1] ?? "",
    });
  }
  const amendWithdrawMatch = value.match(/^Partner withdrew requested changes for (.*)\. Confirmed booking remains unchanged\.$/);
  if (amendWithdrawMatch) {
    return t("Partner withdrew requested changes for {reference}. Confirmed booking remains unchanged.", {
      reference: amendWithdrawMatch[1] ?? "",
    });
  }
  const amendRejectMatch = value.match(/^Requested changes for (.*) were rejected\. Reason: (.*)$/);
  if (amendRejectMatch) {
    return t("Requested changes for {reference} were rejected. Reason: {reason}", {
      reference: amendRejectMatch[1] ?? "",
      reason: amendRejectMatch[2] ?? "",
    });
  }
  const cancelReqMatch = value.match(/^Partner requested cancellation for (.*)\. Review refund and policy fees\.$/);
  if (cancelReqMatch) {
    return t("Partner requested cancellation for {reference}. Review refund and policy fees.", {
      reference: cancelReqMatch[1] ?? "",
    });
  }
  const cancelWithdrawMatch = value.match(/^Cancellation request for (.*) was withdrawn\.$/);
  if (cancelWithdrawMatch) {
    return t("Cancellation request for {reference} was withdrawn.", {
      reference: cancelWithdrawMatch[1] ?? "",
    });
  }
  const cancelRejectMatch = value.match(/^Cancellation request for (.*) was rejected by Admin\. Reason: (.*)$/);
  if (cancelRejectMatch) {
    return t("Cancellation request for {reference} was rejected by Admin. Reason: {reason}", {
      reference: cancelRejectMatch[1] ?? "",
      reason: cancelRejectMatch[2] ?? "",
    });
  }
  const cancelDecidedMatch = value.match(/^Cancellation decision recorded for (.*): (.*)$/);
  if (cancelDecidedMatch) {
    return t("Cancellation decision recorded for {reference}: {decision}", {
      reference: cancelDecidedMatch[1] ?? "",
      decision: cancelDecidedMatch[2] ?? "",
    });
  }
  const reminderDueMatch = value.match(/^([0-9.,-]+) ([A-Z]{3}) is due on (.*)\. Please review and settle your account statement\.$/);
  if (reminderDueMatch) {
    return t("{amount} {currency} is due on {dueDate}. Please review and settle your account statement.", {
      amount: reminderDueMatch[1] ?? "",
      currency: reminderDueMatch[2] ?? "",
      dueDate: reminderDueMatch[3] ?? "",
    });
  }
  const newStatementMatch = value.match(/^A new Partner account statement \(([A-Z]{3})\) is ready for review\.$/);
  if (newStatementMatch) {
    return t("A new Partner account statement ({currency}) is ready for review.", {
      currency: newStatementMatch[1] ?? "",
    });
  }
  const acceptStatementMatch = value.match(/^Partner signed and accepted statement \(([A-Z]{3})\)\.$/);
  if (acceptStatementMatch) {
    return t("Partner signed and accepted statement ({currency}).", {
      currency: acceptStatementMatch[1] ?? "",
    });
  }
  const disputeStatementMatch = value.match(/^Partner submitted a dispute for statement \(([A-Z]{3})\): (.*)$/);
  if (disputeStatementMatch) {
    return t("Partner submitted a dispute for statement ({currency}): {note}", {
      currency: disputeStatementMatch[1] ?? "",
      note: disputeStatementMatch[2] ?? "",
    });
  }
  const resolveStatementMatch = value.match(/^Admin resolved statement dispute \(([A-Z]{3})\): (.*)$/);
  if (resolveStatementMatch) {
    return t("Admin resolved statement dispute ({currency}): {note}", {
      currency: resolveStatementMatch[1] ?? "",
      note: resolveStatementMatch[2] ?? "",
    });
  }
  return t(value);
}
