import type { database } from "../../database.js";

/** Freeze public content at confirmation; no live catalog text is used to rewrite an issued voucher. */
export async function freezeVoucherContent(tx: Pick<typeof database, "product" | "platformLanguage">, productId: string, choiceIds: readonly string[],
  lines: readonly { choiceId?: string; chargeUnit?: string; pricingUnit?: string; quantity: number }[] = []) {
  const source = await tx.platformLanguage.findFirst({ where: { isSource: true }, select: { code: true } });
  const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: {
    name: true, serviceLocation: true, translations: { select: { locale: true, name: true, pickupInformation: true } },
    optionGroups: { select: { label: true, choices: { where: { id: { in: [...choiceIds] } }, select: { id: true, label: true } } } },
  } });
  return { title: product.name, location: product.serviceLocation, sourceLocale: source?.code ?? null,
    translations: product.translations, extras: product.optionGroups.flatMap((group) => group.choices.map((choice) => `${group.label}: ${choice.label}`)),
    extraServices: product.optionGroups.flatMap(group => group.choices.filter(choice => lines.some(line => line.choiceId === choice.id)).map(choice => ({
      id: choice.id, displayLabel: `${group.label}: ${choice.label}`, lines: lines.filter(line => line.choiceId === choice.id),
    }))) };
}
