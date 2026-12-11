import { cairoDate,shiftMonth } from "@fourth-piramida/access";
import { monthlyOverdue } from "./monthly-finance.service.js";
import { database } from "../../database.js";
import { PartnerPaymentTermsService } from "./partner-payment-terms.service.js";

const DAY = 86400000;
type Stage = "DUE_SOON_3" | "DUE_TODAY" | "OVERDUE_3" | "OVERDUE_7" | "OVERDUE_14";

function utcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
function minor(value: string): bigint {
  if (!/^\d{1,24}\.\d{2}$/.test(value)) throw new RangeError("Payment reminder balances must be nonnegative amounts with exactly two decimals.");
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
function money(value: bigint): string {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

export function reminderStage(dueDate: Date, now: Date): Stage | null {
  const daysUntilDue = Math.round((utcDay(dueDate) - utcDay(now)) / DAY);
  if (daysUntilDue >= 1 && daysUntilDue <= 3) return "DUE_SOON_3";
  if (daysUntilDue === 0) return "DUE_TODAY";
  if (daysUntilDue <= -14) return "OVERDUE_14";
  if (daysUntilDue <= -7) return "OVERDUE_7";
  if (daysUntilDue <= -3) return "OVERDUE_3";
  return null;
}

const titles: Record<Stage, string> = {
  DUE_SOON_3: "Partner payment due soon", DUE_TODAY: "Partner payment due today",
  OVERDUE_3: "Partner payment overdue", OVERDUE_7: "Partner payment overdue 7 days",
  OVERDUE_14: "Partner payment overdue 14 days",
};

export class PaymentReminderService {
  private readonly terms = new PartnerPaymentTermsService();

  async run(now = new Date(), onlyPartnerCompanyId?: string) {
    let reminderCount = 0;
    let notificationCount = 0;
    const processPartner = async (partner: { id: string }) => {
      const cutover=await database.monthlyFinanceCutover.findUnique({where:{partnerCompanyId:partner.id}});
      const dues = cutover ? [] : await this.terms.dues(partner.id, now);
      const grouped = new Map<string, { currencyCode: string; dueDate: string; stage: Stage; amount: bigint }>();
      for (const currency of dues) for (const item of currency.items) {
        if (!item.dueDate) continue;
        const stage = reminderStage(new Date(`${item.dueDate}T00:00:00.000Z`), now);
        if (!stage) continue;
        const key = `${currency.currencyCode}:${item.dueDate}:${stage}`;
        const group = grouped.get(key) ?? { currencyCode: currency.currencyCode,
          dueDate: item.dueDate, stage, amount: 0n };
        group.amount += minor(item.remainingAmount);
        grouped.set(key, group);
      }
      if(cutover)for(const row of await monthlyOverdue(database,partner.id)){
        const dueDate=shiftMonth(row.billingMonth,1)+"-01", stage=reminderStage(new Date(dueDate+"T00:00:00Z"),new Date(cairoDate(now)+"T00:00:00Z"));
        if(!stage)continue;const key=`USD:${dueDate}:${stage}`,group=grouped.get(key)??{currencyCode:"USD",dueDate,stage,amount:0n};group.amount+=minor(row.remainingUsd);grouped.set(key,group);
      }
      if (grouped.size === 0) return;
      const recipients = await database.user.findMany({ where: { role: "PARTNER_ADMIN",
        partnerCompanyId: partner.id, notificationPreferences: {
          none: { category: "FINANCE", enabled: false } } }, select: { id: true } });
      for (const group of grouped.values()) {
        const identity = { partnerCompanyId_currencyCode_dueDate_stage: {
          partnerCompanyId: partner.id, currencyCode: group.currencyCode,
          dueDate: new Date(`${group.dueDate}T00:00:00.000Z`), stage: group.stage } };
        let reminder = await database.paymentReminder.findUnique({ where: identity });
        if (!reminder) {
          try {
            reminder = await database.paymentReminder.create({ data: {
              partnerCompanyId: partner.id, currencyCode: group.currencyCode,
              dueDate: new Date(`${group.dueDate}T00:00:00.000Z`), stage: group.stage,
              amount: money(group.amount) } });
            reminderCount++;
          } catch (error) {
            if ((error as { code?: string }).code !== "P2002") throw error;
            reminder = await database.paymentReminder.findUniqueOrThrow({ where: identity });
          }
        }
        if (recipients.length) {
          const isMonthlyBilling = Boolean(cutover);
          const body = isMonthlyBilling
            ? `Monthly billing overdue balance: ${reminder.amount.toFixed(2)} ${group.currencyCode} is due for your tour operations. Please wire funds or top up your wallet to settle your account.`
            : `${reminder.amount.toFixed(2)} ${group.currencyCode} is due on ${group.dueDate} for confirmed booking dues. Please submit payment to keep your account active.`;
          const deepLink = isMonthlyBilling ? "/partner/wallet" : "/partner/finance";

          const result = await database.notification.createMany({ data: recipients.map((recipient) => ({
            recipientUserId: recipient.id, category: "FINANCE", priority: "HIGH",
            title: titles[group.stage],
            body,
            deepLink,
            sourceEntityType: "PAYMENT_REMINDER",
            sourceEntityId: reminder.id,
          })), skipDuplicates: true });
          notificationCount += result.count;
        }
      }
    }
    let cursor: string | null = null;
    let partnersProcessed = 0;
    while (true) {
      const partners: { id: string }[] = await database.partnerCompany.findMany({ where: {
        status: "ACTIVE", ledgerEntries: { some: {} },
        ...(onlyPartnerCompanyId ? { id: onlyPartnerCompanyId } : {}),
      }, select: { id: true }, orderBy: { id: "asc" }, take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      if (!partners.length) break;
      for (let offset = 0; offset < partners.length; offset += 2) {
        await Promise.all(partners.slice(offset, offset + 2).map(processPartner));
      }
      partnersProcessed += partners.length;
      cursor = partners.at(-1)!.id;
      if (partners.length < 100) break;
    }
    return { partnersProcessed, remindersCreated: reminderCount, notificationsCreated: notificationCount };
  }
}
