import test from "node:test";
import assert from "node:assert/strict";
import { round, toUsd, convert, cents, signedCents, money } from "./wallet-core.js";

test("wallet-math: symmetric rounding and financial conversion invariants", async (t) => {
  await t.test("FP-MATH-01: round() handles positive, negative and halfway cases symmetrically", () => {
    // Exact division
    assert.equal(round(200n, 100n), 2n);
    assert.equal(round(-200n, 100n), -2n);
    assert.equal(round(0n, 100n), 0n);

    // Rounding above halfway
    assert.equal(round(151n, 100n), 2n);
    assert.equal(round(-151n, 100n), -2n);

    // Halfway cases (round away from zero)
    assert.equal(round(150n, 100n), 2n);
    assert.equal(round(-150n, 100n), -2n);
    assert.equal(round(50n, 100n), 1n);
    assert.equal(round(-50n, 100n), -1n);

    // Rounding below halfway
    assert.equal(round(149n, 100n), 1n);
    assert.equal(round(-149n, 100n), -1n);
    assert.equal(round(49n, 100n), 0n);
    assert.equal(round(-49n, 100n), 0n);

    // Non-positive denominator check
    assert.throws(() => round(100n, 0n), /Denominator must be positive/);
    assert.throws(() => round(100n, -50n), /Denominator must be positive/);
  });

  await t.test("convert() and toUsd() preserve symmetry across FX rates", () => {
    // 1 USD = 0.92 EUR (unitsPerUsd = 0.92000000)
    // 10000 cents EUR to USD:
    const usd = toUsd(10000n, "0.92000000");
    assert.equal(usd, 10870n); // 10000 * 100000000 / 92000000 = 10869.565 -> 10870

    // Reverse conversion:
    const eur = convert(usd, "1.00000000", "0.92000000");
    assert.equal(eur, 10000n); // 10870 * 92000000 / 100000000 = 10000.4 -> 10000

    // Negative symmetry
    assert.equal(toUsd(-10000n, "0.92000000"), -10870n);
  });

  await t.test("cents() and money() format and parse signed amounts safely", () => {
    assert.equal(cents("100.50"), 10050n);
    assert.equal(signedCents("-100.50"), -10050n);
    assert.equal(signedCents("100.50"), 10050n);
    assert.equal(money(10050n), "100.50");
    assert.equal(money(-10050n), "-100.50");
    assert.equal(money(0n), "0.00");
  });
});
