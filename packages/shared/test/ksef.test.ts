import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  changedAmounts,
  changedCost,
  costCategoryOf,
  grosze,
  invoiceUnit,
  isNip,
  ksefApproveInput,
  ksefConnectInput,
  KsefParseError,
  lineKey,
  packFor,
  packInText,
  parseFa,
  planCorrection,
  productInLine,
  purchaseQuantity,
  suggestLine,
  tokenExpiry,
  tokenNip,
  tokenReference,
  type KsefMapping,
} from "../src/index";

const fixtures = path.resolve(import.meta.dirname, "../../../apps/api/test/ksef-fixtures");
const fill = (file: string, values: Record<string, string>) => readFileSync(path.join(fixtures, file), "utf8").replace(/\{\{([A-Z_]+)\}\}/g, (_m, k: string) => values[k] ?? "");
const values = { BUYER_NIP: "6278583439", SELLER_NIP: "5735287530", NUMBER: "FV/1", DATE: "2026-12-04", DATETIME: "2026-12-04T10:00:00Z", CORRECTED_KSEF: "5735287530-20261204-80C189000000-6B", CORRECTED_NUMBER: "FV/1", CORRECTED_DATE: "2026-12-04" };

describe("reading FA(3) invoices", () => {
  test("a VAT invoice: parties, number, dates, totals and lines in grosze", () => {
    const fa = parseFa(fill("fa3-vat-agro.xml", values));
    assert.equal(fa.form, "FA (3)");
    assert.equal(fa.kind, "VAT");
    assert.equal(fa.number, "FV/1");
    assert.equal(fa.issueDate, "2026-12-04");
    assert.equal(fa.currency, "PLN");
    assert.deepEqual(fa.seller, { nip: "5735287530", name: "Agro-Hurt Testowy Sp. z o.o." });
    assert.equal(fa.buyer.nip, "6278583439");
    assert.deepEqual([fa.netTotal, fa.vatTotal, fa.grossTotal], [707100, 81918, 789018]);
    assert.deepEqual(
      fa.lines.map((l) => [l.position, l.description, l.unit, l.quantity, l.unitPrice, l.netAmount, l.grossAmount, l.vatRate, l.before]),
      [
        [1, "Saletra amonowa 34% luz", "t", 2.5, 1850, 462500, 499500, "8", false],
        [2, "Roundup 360 Plus 5L", "szt.", 4, 189, 75600, 81648, "8", false],
        [3, "Olej napędowy", "l", 300, 5.2, 156000, 191880, "23", false],
        [4, "Kawa ziarnista 1kg", "szt.", 2, 65, 13000, 15990, "23", false],
      ],
    );
    assert.deepEqual(fa.corrects, []);
  });

  test("a correction: what it corrects, why, and the rows before and after", () => {
    const fa = parseFa(fill("fa3-kor-agro.xml", values));
    assert.equal(fa.kind, "KOR");
    assert.deepEqual(fa.corrects, [{ ksefNumber: values.CORRECTED_KSEF, number: "FV/1", issueDate: "2026-12-04" }]);
    assert.match(fa.correctionReason!, /Zwrot/);
    assert.equal(fa.grossTotal, -20412);
    assert.deepEqual(
      fa.lines.map((l) => [l.quantity, l.netAmount, l.before]),
      [
        [4, 75600, true],
        [3, 56700, false],
      ],
    );
  });

  test("lines priced gross, with the VAT written, or only a unit price; a delivery day; another kind", () => {
    const xml = `<Faktura><Fa><KodWaluty>EUR</KodWaluty><P_1>2026-05-02</P_1><P_2>X</P_2><P_6>2026-05-01</P_6><RodzajFaktury>ZAL</RodzajFaktury>
      <FaWiersz><P_7>Brutto</P_7><P_11A>123.00</P_11A><P_12>23</P_12></FaWiersz>
      <FaWiersz><P_7>Z VAT</P_7><P_11>100.00</P_11><P_11Vat>22.99</P_11Vat><P_12>23</P_12></FaWiersz>
      <FaWiersz><P_7>Brutto z VAT</P_7><P_11A>108.00</P_11A><P_11Vat>8.01</P_11Vat><P_12>8</P_12></FaWiersz>
      <FaWiersz><P_7>Cena</P_7><P_8B>3</P_8B><P_9A>0.333333</P_9A><P_12>zw</P_12></FaWiersz>
      <FaWiersz><P_7>Nic</P_7></FaWiersz></Fa></Faktura>`;
    const fa = parseFa(xml);
    assert.equal(fa.kind, "ZAL");
    assert.equal(fa.currency, "EUR");
    assert.equal(fa.deliveryDate, "2026-05-01");
    assert.equal(fa.form, "FA");
    assert.deepEqual(
      fa.lines.map((l) => [l.position, l.netAmount, l.grossAmount]),
      [
        [1, 10000, 12300],
        [2, 10000, 12299],
        [3, 9999, 10800],
        [4, 100, 100],
        [5, 0, 0],
      ],
    );
    assert.equal(parseFa(xml.replace("ZAL", "XYZ")).kind, "other");
    assert.equal(parseFa(xml.replace("<P_6>2026-05-01</P_6>", "<P_6>2026-05-02</P_6>")).deliveryDate, null, "the same day as issue is no delivery day");
  });

  test("what is not an FA invoice is refused", () => {
    assert.throws(() => parseFa("not xml <"), KsefParseError);
    assert.throws(() => parseFa("<FakturaRR/>"), /FakturaRR/);
    assert.throws(() => parseFa("<Faktura><Fa><P_2>1</P_2></Fa></Faktura>"), /no number or day/);
  });

  test("amounts are read exactly", () => {
    assert.equal(grosze("1234.5"), 123450);
    assert.equal(grosze("-0.01"), -1);
    assert.equal(grosze("-0"), 0);
    assert.equal(grosze("12.345"), null);
    assert.equal(grosze(null), null);
  });
});

describe("units and pack sizes", () => {
  test("units as sellers write them", () => {
    assert.deepEqual(invoiceUnit("T"), { unit: "t", factor: 1 });
    assert.deepEqual(invoiceUnit("Kg."), { unit: "kg", factor: 1 });
    assert.deepEqual(invoiceUnit("litr"), { unit: "l", factor: 1 });
    assert.deepEqual(invoiceUnit("m³"), { unit: "l", factor: 1000 });
    assert.deepEqual(invoiceUnit("dt"), { unit: "kg", factor: 100 });
    assert.deepEqual(invoiceUnit("j.s."), { unit: "su", factor: 1 });
    assert.equal(invoiceUnit("szt."), null);
    assert.equal(invoiceUnit(null), null);
  });

  test("a pack size in the line's text, the last one winning", () => {
    assert.deepEqual(packInText("Roundup 360 Plus 5L"), { size: 5, unit: "l" });
    assert.deepEqual(packInText("Mospilan 20 SP 0,5 kg"), { size: 0.5, unit: "kg" });
    assert.deepEqual(packInText("Kanister 1x20L"), { size: 20, unit: "l" });
    assert.deepEqual(packInText("Big bag 0,5 t"), { size: 0.5, unit: "t" });
    assert.equal(packInText("Saletra amonowa 34% luz"), null);
    assert.equal(packInText(undefined), null);
  });

  test("a line's quantity in a product's unit: as it is when it converts, else packs times their size", () => {
    assert.deepEqual(purchaseQuantity({ quantity: 2.5, unit: "t" }, "kg", null), { quantity: 2.5, unit: "t" });
    assert.deepEqual(purchaseQuantity({ quantity: 3, unit: "m3" }, "l", null), { quantity: 3000, unit: "l" });
    assert.deepEqual(purchaseQuantity({ quantity: 4, unit: "szt." }, "l", { size: 5, unit: "l" }), { quantity: 20, unit: "l" });
    assert.deepEqual(purchaseQuantity({ quantity: 3, unit: "szt." }, "l", { size: 0.1, unit: "l" }), { quantity: 0.3, unit: "l" });
    assert.equal(purchaseQuantity({ quantity: 4, unit: "szt." }, "l", null), null);
    assert.equal(purchaseQuantity({ quantity: 4, unit: "szt." }, "l", { size: 5, unit: "kg" }), null);
    assert.equal(purchaseQuantity({ quantity: null, unit: "l" }, "l", null), null);
    assert.equal(purchaseQuantity({ quantity: -1, unit: "l" }, "l", null), null);
  });
});

describe("matching lines", () => {
  const products = [
    { id: "p1", name: "Roundup", unit: "l" as const },
    { id: "p2", name: "Roundup 360 Plus", unit: "l" as const },
    { id: "p3", name: "Saletra amonowa 34%", unit: "kg" as const },
  ];
  const mapping = (over: Partial<KsefMapping>): KsefMapping => ({ sellerNip: "1", lineKey: "roundup 360 plus 5l", action: "product", productId: "p1", packSize: 20, packUnit: "l", costCategory: null, updatedAt: "2026-01-01T00:00:00Z", ...over });

  test("line keys ignore case, accents and punctuation", () => {
    assert.equal(lineKey("  Olej NAPĘDOWY, (ON)  "), "olej napedowy on");
  });

  test("a farm product whose whole name is in the line, the longest winning", () => {
    assert.equal(productInLine("ROUNDUP 360 PLUS 5L", products)?.id, "p2");
    assert.equal(productInLine("Roundupek", products), null);
    assert.equal(productInLine("Saletra amonowa 34% luz", products)?.id, "p3");
  });

  test("cost categories from the line's words", () => {
    assert.equal(costCategoryOf("Olej napędowy ON"), "fuel");
    assert.equal(costCategoryOf("Naprawa siewnika"), "repairs");
    assert.equal(costCategoryOf("Usługa suszenia: suszenie kukurydzy"), "drying");
    assert.equal(costCategoryOf("Transport nawozu"), "services");
    assert.equal(costCategoryOf("Dzierżawa gruntu 2026"), "rent");
    assert.equal(costCategoryOf("Polisa OC"), "insurance");
    assert.equal(costCategoryOf("Podatek rolny"), "tax");
    assert.equal(costCategoryOf("Kawa"), null);
  });

  test("the seller's remembered decision first, then another seller's, then a product name, the register, keywords", () => {
    const line = { description: "Roundup 360 Plus 5L", unit: "szt." };
    const own = mapping({});
    const other = mapping({ sellerNip: "2", productId: "p2", packSize: null, packUnit: null, updatedAt: "2026-06-01T00:00:00Z" });
    assert.deepEqual(suggestLine(line, "1", [other, own], products), { source: "remembered", action: "product", productId: "p1", packSize: 20, packUnit: "l", costCategory: null, registerId: null });
    assert.deepEqual(suggestLine(line, "3", [own, other], products), { source: "remembered_text", action: "product", productId: "p2", packSize: 5, packUnit: "l", costCategory: null, registerId: null }, "the newest other seller's, pack from the text");
    assert.equal(suggestLine(line, "1", [own], products.slice(1))?.source, "product_name", "a remembered product that is gone is not suggested");
    assert.deepEqual(suggestLine({ description: "Olej", unit: "l" }, "1", [mapping({ lineKey: "olej", action: "cost", productId: null, costCategory: "fuel" })], products), { source: "remembered", action: "cost", productId: null, packSize: null, packUnit: null, costCategory: "fuel", registerId: null });
    assert.deepEqual(suggestLine({ description: "Topsin M 500 SC 1L", unit: "szt." }, null, [], products, { id: "r1" })?.registerId, "r1");
    assert.equal(suggestLine({ description: "Olej napędowy", unit: "l" }, null, [], products)?.costCategory, "fuel");
    assert.equal(suggestLine({ description: "Kawa", unit: "szt." }, null, [], products), null);
    assert.equal(suggestLine({ description: "", unit: null }, null, [own], products), null);
  });

  test("pack sizes: none when the unit converts, the remembered one, else the text's", () => {
    assert.deepEqual(packFor({ description: "Saletra 25 kg", unit: "t" }, "kg"), { packSize: null, packUnit: null });
    assert.deepEqual(packFor({ description: "Saletra 25 kg", unit: "worek" }, "kg", { packSize: 50, packUnit: "kg" }), { packSize: 50, packUnit: "kg" });
    assert.deepEqual(packFor({ description: "Saletra 25 kg", unit: "worek" }, "kg", { packSize: 5, packUnit: "l" }), { packSize: 25, packUnit: "kg" });
    assert.deepEqual(packFor({ description: "Saletra", unit: "worek" }, "kg"), { packSize: null, packUnit: null });
  });
});

describe("corrections", () => {
  const original = [
    { id: "o1", position: 1, description: "Roundup 360 Plus 5L", quantity: 4, netAmount: 75600, grossAmount: 81648 },
    { id: "o2", position: 2, description: "Olej napędowy", quantity: 300, netAmount: 156000, grossAmount: 191880 },
  ];
  const row = (over: Partial<(typeof original)[number] & { before: boolean }>) => ({ id: "r", position: 1, description: "", quantity: null as number | null, netAmount: 0, grossAmount: 0, before: false, ...over });

  test("before and after rows: the change is after minus before", () => {
    const plan = planCorrection(original, [row({ id: "b", description: "Roundup 360 Plus 5L", quantity: 4, netAmount: 75600, grossAmount: 81648, before: true }), row({ id: "a", description: "roundup 360 plus 5l", quantity: 3, netAmount: 56700, grossAmount: 61236 })]);
    assert.deepEqual([...plan.changes], [["o1", { quantity: -1, netAmount: -18900, grossAmount: -20412 }]]);
    assert.deepEqual(plan.unmatched, []);
  });

  test("difference rows, rows without text matched by number, unchanged rows and new items", () => {
    const plan = planCorrection(original, [
      row({ id: "d", position: 2, quantity: -10, netAmount: -5200, grossAmount: -6396 }),
      row({ id: "same-b", description: "Roundup 360 Plus 5L", quantity: 4, before: true }),
      row({ id: "same-a", description: "Roundup 360 Plus 5L", quantity: 4 }),
      row({ id: "n-b", description: "Nowy", before: true }),
      row({ id: "n", description: "Nowy", quantity: 1, netAmount: 100, grossAmount: 108 }),
    ]);
    assert.deepEqual([...plan.changes], [["o2", { quantity: -10, netAmount: -5200, grossAmount: -6396 }]]);
    assert.deepEqual(plan.unmatched, [{ rowId: "n", description: "Nowy", quantity: 1, netAmount: 100, grossAmount: 108 }]);
  });

  test("a purchase line scales with its pack size; nothing left removes it; below zero is refused", () => {
    assert.deepEqual(changedAmounts({ quantity: 20, netAmount: 75600, grossAmount: 81648 }, 4, { quantity: -1, netAmount: -18900, grossAmount: -20412 }), { quantity: 15, netAmount: 56700, grossAmount: 61236 });
    assert.deepEqual(changedAmounts({ quantity: 10, netAmount: 100, grossAmount: 100 }, null, { quantity: 0, netAmount: -50, grossAmount: -50 }), { quantity: 10, netAmount: 50, grossAmount: 50 });
    assert.equal(changedAmounts({ quantity: 20, netAmount: 100, grossAmount: 108 }, 4, { quantity: -4, netAmount: -100, grossAmount: -108 }), null);
    assert.throws(() => changedAmounts({ quantity: 20, netAmount: 100, grossAmount: 108 }, 4, { quantity: -5, netAmount: 0, grossAmount: 0 }), RangeError);
    assert.throws(() => changedAmounts({ quantity: 20, netAmount: 100, grossAmount: 108 }, 4, { quantity: -4, netAmount: 0, grossAmount: 0 }), RangeError, "nothing left but money");
    assert.deepEqual(changedCost({ netAmount: 100, grossAmount: 123 }, { quantity: 0, netAmount: -50, grossAmount: -61 }), { netAmount: 50, grossAmount: 62 });
    assert.equal(changedCost({ netAmount: 100, grossAmount: 123 }, { quantity: 0, netAmount: -100, grossAmount: -123 }), null);
    assert.throws(() => changedCost({ netAmount: 100, grossAmount: 123 }, { quantity: 0, netAmount: -101, grossAmount: 0 }), RangeError);
  });
});

describe("connecting and approving input", () => {
  test("NIPs have a checksum and may be written with dashes or PL", () => {
    assert.equal(isNip("6278583439"), true);
    assert.equal(isNip("6278583438"), false);
    assert.equal(isNip("627858343"), false);
    assert.equal(ksefConnectInput.parse({ nip: "PL 627-858-34-39", token: "20261204-EC-1|nip-6278583439|exp-20270103|abc", from: "2026-12-01" }).nip, "6278583439");
    assert.equal(ksefConnectInput.parse({ nip: "6278583439", token: "20261204-EC-1|nip-6278583439|abcdef", from: "2026-12-01" }).environment, "prod", "an older token with three parts");
    assert.equal(ksefConnectInput.safeParse({ nip: "6278583439", token: "20261204-EC-1-nip-6278583439", from: "2026-12-01" }).success, false);
  });

  test("a token says its NIP, expiry and reference number", () => {
    const token = "20261204-EC-3B7A4DB000-ECA2B74F3B-92|nip-6278583439|exp-20270103|b88a";
    assert.equal(tokenNip(token), "6278583439");
    assert.equal(tokenExpiry(token), "2027-01-03");
    assert.equal(tokenReference(token), "20261204-EC-3B7A4DB000-ECA2B74F3B-92");
    assert.equal(tokenNip("x|internalId-1|y"), null);
    assert.equal(tokenExpiry("x|nip-6278583439|y"), null);
  });

  test("decisions: a product with an optional pack, a cost category, or ignore", () => {
    const parsed = ksefApproveInput.parse({ lines: [{ lineId: "1", action: "product", productId: "p" }, { lineId: "2", action: "cost", category: "fuel" }, { lineId: "3", action: "ignore" }] });
    assert.deepEqual(parsed.lines[0], { lineId: "1", action: "product", productId: "p", packSize: null, packUnit: null });
    assert.equal(parsed.remember, true);
    assert.equal(parsed.contactId, null);
    assert.equal(ksefApproveInput.safeParse({ lines: [{ lineId: "1", action: "cost", category: "beer" }] }).success, false);
    assert.equal(ksefApproveInput.safeParse({ lines: [{ lineId: "1", action: "product", productId: "p", packSize: 0 }] }).success, false);
  });
});
