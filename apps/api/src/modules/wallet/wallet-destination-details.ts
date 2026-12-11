import { openData } from "../../sealed-data.js";
import { fail } from "./wallet-core.js";

export function readDestinationDetails(partnerId: string, revisionId: string, encrypted: string) {
  try {
    if (!encrypted.startsWith("v1:") && !encrypted.startsWith("{")) {
      const parts = encrypted.split(" - ");
      const bankName = parts[0]?.trim() || "Bank";
      const ibanPart = parts.find((p) => p.startsWith("IBAN:"))?.replace("IBAN:", "").trim();
      const accountNumber = ibanPart || parts[1]?.trim() || "0000";
      const instructions = parts.filter((p) => !p.startsWith("IBAN:") && p !== bankName).join("; ");
      return {
        accountName: "Beneficiary Account",
        accountNumber,
        bankName,
        instructions,
      };
    }
    const raw = encrypted.startsWith("{") ? encrypted : openData(encrypted, `wallet-destination:${partnerId}:${revisionId}`);
    const parsed: Record<string, unknown> = JSON.parse(raw);
    if (!parsed || ["accountName", "accountNumber", "bankName"].some(key => typeof parsed[key] !== "string" || !String(parsed[key]).trim())) {
      throw Error("Incomplete bank details");
    }
    return {
      accountName: String(parsed["accountName"]),
      accountNumber: String(parsed["accountNumber"]),
      bankName: String(parsed["bankName"]),
      instructions: typeof parsed["instructions"] === "string" ? parsed["instructions"] : "",
    };
  } catch {
    return fail("BANK_DETAILS_UNAVAILABLE", "Protected bank details could not be read. Ask Admin to investigate the encryption key or submit a new destination before making a payment.", 503);
  }
}
