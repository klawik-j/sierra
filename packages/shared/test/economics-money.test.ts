import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { allocate, grossOf, moneyInput, mulDiv, netOf, parseMoney, sameUnitKind, scaled, share, unitKind, unitSize, vatPercent } from "../src/index";

describe("parseMoney", () => {
  const cases: [string, number | null][] = [
    ["1234,56", 123456],
    ["1 234,56", 123456],
    ["1\u00a0234.5", 123450],
    ["12", 1200],
    ["12,", 1200],
    ["0,07", 7],
    ["12 zł", 1200],
    ["-3,10", -310],
    ["-0", 0],
    ["", null],
    ["1,234", null],
    ["abc", null],
    ["1.2.3", null],
  ];
  for (const [text, expected] of cases) test(`${JSON.stringify(text)} -> ${expected}`, () => assert.equal(parseMoney(text), expected));

  test("moneyInput writes grosze back as a plain decimal", () => {
    assert.equal(moneyInput(123456), "1234.56");
    assert.equal(moneyInput(7), "0.07");
    assert.equal(moneyInput(-310), "-3.10");
    assert.equal(parseMoney(moneyInput(99999)), 99999);
  });
});

describe("exact arithmetic", () => {
  test("mulDiv rounds half away from zero", () => {
    assert.equal(mulDiv(5n, 1n, 2n), 3n);
    assert.equal(mulDiv(-5n, 1n, 2n), -3n);
    assert.equal(mulDiv(4n, 1n, 3n), 1n);
    assert.equal(mulDiv(5n, -1n, 3n), -2n);
    assert.throws(() => mulDiv(1n, 1n, 0n));
  });

  test("a price times a quantity has no floating-point residue", () => {
    // 0.1 + 0.2 style inputs: 500 ml of a product bought at 61,73 zł per 1 l.
    assert.equal(share(6173, scaled(500), scaled(1, 1000)), 3087);
    assert.equal(share(100, scaled(0.1 + 0.2), scaled(0.3)), 100);
    // Large but realistic: 1000 t of grain at 1 000 000 zł.
    assert.equal(share(100_000_000, scaled(1000, 1_000_000), scaled(1000, 1_000_000)), 100_000_000);
  });

  test("allocate splits to the grosz and the parts add up to the whole", () => {
    assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(allocate(1000, [6.18, 4.25, 0]), [593, 407, 0]);
    assert.deepEqual(allocate(-100, [1, 1, 1]), [-34, -33, -33]);
    assert.deepEqual(allocate(0, [2, 3]), [0, 0]);
    assert.equal(allocate(100, [0, 0]), null);
    assert.equal(allocate(100, []), null);
    const parts = allocate(123457, [1.3333, 2.6667, 5.12345, 0.001])!;
    assert.equal(
      parts.reduce((a, b) => a + b, 0),
      123457,
    );
  });
});

describe("VAT", () => {
  test("rates are read from their codes", () => {
    assert.equal(vatPercent("23"), 23);
    assert.equal(vatPercent("8"), 8);
    assert.equal(vatPercent("7rr"), 7);
    assert.equal(vatPercent("zw"), 0);
    assert.equal(vatPercent("np I"), 0);
    assert.equal(vatPercent(null), 0);
  });

  test("gross and net follow from each other, rounded to the grosz", () => {
    assert.equal(grossOf(10000, "23"), 12300);
    assert.equal(grossOf(333, "8"), 360);
    assert.equal(grossOf(10000, "zw"), 10000);
    assert.equal(netOf(12300, "23"), 10000);
    assert.equal(netOf(10700, "7rr"), 10000);
  });
});

describe("units", () => {
  test("kinds and sizes", () => {
    assert.equal(unitKind("kg"), "mass");
    assert.equal(unitKind("t"), "mass");
    assert.equal(unitKind("dt"), "mass");
    assert.equal(unitKind("ml"), "volume");
    assert.equal(unitKind("su"), "seed");
    assert.equal(unitKind("pcs"), "pieces");
    assert.equal(unitKind("box"), "box");
    assert.equal(unitSize("t"), 1_000_000);
    assert.equal(unitSize("l"), 1000);
    assert.equal(unitSize("box"), 1);
    assert.ok(sameUnitKind("t", "kg"));
    assert.ok(!sameUnitKind("l", "kg"));
  });
});
