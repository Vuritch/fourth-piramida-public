import assert from "node:assert/strict";
import test from "node:test";
import { exceptionRuleInputProblem, productExceptionRulesInput } from "./product-exception-rule-input.js";
import { validateExceptionRules } from "./product-exception-rule.service.js";

const rules = [
  { kind: "CANCELLATION" as const, minimumHoursBeforeService: 24, chargeKind: "NONE" as const, chargeValue: "0" },
  { kind: "CANCELLATION" as const, minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE" as const, chargeValue: "50" },
];
test("the displayed free-24-hour and 50-percent fallback policy remains valid", () => {
  assert.equal(productExceptionRulesInput.safeParse({ rules }).success, true);
  assert.doesNotThrow(() => validateExceptionRules(rules));
});
test("read-only metadata remains rejected with actionable cancellation-rule feedback", () => {
  const result = productExceptionRulesInput.safeParse({ rules: rules.map(rule => ({ ...rule, id: "saved-id", productId: "tour-id", createdAt: "2026-10-27" })) });
  assert.equal(result.success, false);
  if (result.success) return;
  const problem = exceptionRuleInputProblem(result.error);
  assert.match(problem.message, /Cancellation rule 1: Reload the tour/);
  assert.equal(problem.issues[0]?.path, "rules.0");
});
test("malformed amounts and hours identify the affected cancellation rule", () => {
  for (const change of [{ chargeValue: "letters" }, { minimumHoursBeforeService: -1 }, { minimumHoursBeforeService: 1.5 }]) {
    const result = productExceptionRulesInput.safeParse({ rules: [rules[0], { ...rules[1], ...change }] });
    assert.equal(result.success, false);
    if (!result.success) assert.match(exceptionRuleInputProblem(result.error).message, /^Cancellation rule 2:/);
  }
});
test("duplicate windows, invalid percentages and zero fixed charges have specific explanations", () => {
  assert.throws(() => validateExceptionRules([rules[0]!, rules[0]!, rules[1]!]), /rule 2: A cancellation window for 24 hours already exists/);
  assert.throws(() => validateExceptionRules([{ ...rules[1]!, chargeValue: "100.01" }]), /percentage greater than 0 and no more than 100/);
  assert.throws(() => validateExceptionRules([{ ...rules[1]!, chargeValue: "0" }]), /percentage greater than 0/);
  assert.throws(() => validateExceptionRules([{ ...rules[1]!, chargeKind: "FIXED_USD", chargeValue: "0" }]), /fixed USD amount greater than 0/);
});
