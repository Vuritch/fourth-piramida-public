import * as z from "zod";

const amount = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
export const productExceptionRulesInput = z.object({ rules: z.array(z.object({
  kind: z.literal("CANCELLATION"),
  minimumHoursBeforeService: z.number().int().min(0).max(87600),
  chargeKind: z.enum(["NONE", "PERCENTAGE", "FIXED_USD", "FULL"]),
  chargeValue: amount,
  adultFeeUsd: amount.nullable().optional(), childFeeUsd: amount.nullable().optional(), infantFeeUsd: amount.nullable().optional(),
}).strict()).max(30) }).strict();

export function exceptionRuleInputProblem(error: z.ZodError) {
  const issue = error.issues[0];
  const index = typeof issue?.path[1] === "number" ? issue.path[1] : null;
  const field = issue?.path.at(-1);
  let detail = "Check the cancellation rules and try again.";
  if (issue?.code === "unrecognized_keys") detail = "Reload the tour before saving its cancellation rules again.";
  else if (index === null && field === "rules") detail = "Configure at most 30 cancellation rules.";
  else if (field === "minimumHoursBeforeService") detail = "Enter a whole number of hours from 0 to 87,600.";
  else if (field === "chargeKind" || field === "kind") detail = "Choose a supported cancellation charge type.";
  else if (["chargeValue", "adultFeeUsd", "childFeeUsd", "infantFeeUsd"].includes(String(field)))
    detail = "Enter a nonnegative amount with at most 10 digits before the decimal point and 2 decimal places.";
  const message = index === null ? detail : `Cancellation rule ${index + 1}: ${detail}`;
  return { message, issues: [{ path: issue?.path.join(".") ?? "rules", message }] };
}
