import { database } from "../database.js";
import { PartnerStatementService } from "../modules/finance/partner-statement.service.js";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";

/** Sample statements use the same snapshots and transitions as the application. */
export async function seedLedgerStatement(input: Readonly<{ partnerCompanyId: string; currencyCode: string;
  start: string; end: string; actorId: string; status: "PREPARED" | "AWAITING_PARTNER_REVIEW" | "CLOSED" | "DISPUTED" }>) {
  assertSampleSeedAllowed();
  const now = new Date(); const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const periodStart = new Date(`${input.start}T00:00:00Z`);
  const requestedEnd = new Date(`${input.end}T00:00:00Z`).getTime() + 86400000;
  const periodEnd = new Date(Math.min(requestedEnd, today));
  const service = new PartnerStatementService();
  let statement = await service.prepare({ ...input, periodStart, periodEnd });
  if (input.status === "PREPARED") return statement;
  statement = await service.transition(statement.id, null, "ISSUE", input.actorId, null);
  if (input.status === "AWAITING_PARTNER_REVIEW") return statement;
  const partnerUser = await database.user.findFirst({ where: { partnerCompanyId: input.partnerCompanyId, role: "PARTNER_ADMIN" }, select: { id: true } });
  if (!partnerUser) throw new Error("The sample statement needs its own Partner fixture account.");
  return service.transition(statement.id, input.partnerCompanyId, input.status === "CLOSED" ? "ACCEPT" : "DISPUTE", partnerUser.id,
    input.status === "DISPUTED" ? "Fictional sample statement dispute for local development." : null);
}
