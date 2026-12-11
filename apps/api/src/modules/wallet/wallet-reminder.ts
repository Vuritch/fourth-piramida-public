import { balance, event, fail, json, money, notify, reason, uuid, walletTransaction } from "./wallet-core.js";

export async function queueWalletDebtReminder(partnerId: string, actorId: string, requestId: string, note: string) {
  uuid(requestId);
  const reviewNote = reason(note);
  return walletTransaction(partnerId, async tx => {
    const old = await tx.walletEvent.findFirst({ where: { partnerCompanyId: partnerId, action: "DEBT_REMINDER_QUEUED", details: { path: ["requestId"], equals: requestId } } });
    if (old) {
      if (old.reason !== reviewNote) fail("REQUEST_REUSED", "This reminder request belongs to different details.");
      return old.details;
    }
    const cash = await balance(tx, partnerId);
    if (cash.total >= 0n) fail("NO_OUTSTANDING_BALANCE", "This Wallet no longer has an outstanding negative balance. Refresh the collections desk.");
    const delivery = await notify(tx, partnerId, partnerId, "Outstanding Wallet balance reminder", `Your Wallet has an outstanding balance of ${money(-cash.total)} USD. Please review your Wallet activity and contact administration to arrange settlement.`);
    if (delivery.notificationsCreated + delivery.emailsQueued === 0) fail("NO_REMINDER_RECIPIENTS", "No eligible recipients have Wallet notifications or configured email enabled. Review the Partner's contacts and notification settings.");
    const result = { requestId, amountUsd: money(-cash.total), ...delivery };
    await event(tx, partnerId, "PARTNER_WALLET", partnerId, "DEBT_REMINDER_QUEUED", actorId, reviewNote, result);
    return json(result);
  });
}
