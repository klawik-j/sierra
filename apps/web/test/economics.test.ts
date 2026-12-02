import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { economicsReport, type CostDto } from "@sierra/shared";
import { amountState, amountText, amountValues, inputMoney, typed, withVat } from "../src/features/economics/amounts";
import { reportCsv } from "../src/features/economics/exportCsv";
import { cropLabel, fieldLabel, seasonCrops, targetLabel } from "../src/features/economics/labels";
import { targetBody, targetOf } from "../src/features/economics/FormParts";
import { pl } from "../src/core/i18n/pl";
import type { TFn } from "../src/core/i18n";

const t = ((key: string, vars?: Record<string, string | number>) => {
  let text = (pl as Record<string, string>)[key] ?? key;
  for (const [k, v] of Object.entries(vars ?? {})) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}) as TFn;

describe("amounts on forms", () => {
  test("typed net, gross follows from the VAT rate; typed gross, net follows", () => {
    const s = typed(amountState(null, "8"), "1 000,00");
    assert.deepEqual(amountValues(s, "net"), { netAmount: 100000, grossAmount: 108000, vatRate: "8" });
    assert.deepEqual(amountValues(s, "gross"), { netAmount: 92593, grossAmount: 100000, vatRate: "8" });
    assert.equal(amountValues(typed(s, "abc"), "net"), null);
    assert.equal(amountValues(typed(s, "-5"), "net"), null);
    assert.deepEqual(amountValues(typed(amountState(null), "12"), "net"), { netAmount: 1200, grossAmount: 1200, vatRate: null });
  });

  test("a stored amount nobody touches goes back exactly as it was", () => {
    const stored = amountState({ netAmount: 92593, grossAmount: 100001, vatRate: "8" });
    assert.equal(amountText(stored, "gross", "pl"), "1000,01");
    assert.equal(amountText(stored, "net", "en"), "925.93");
    assert.deepEqual(amountValues(stored, "net"), { netAmount: 92593, grossAmount: 100001, vatRate: "8" });
  });

  test("a new VAT rate keeps the amount shown and recomputes the other", () => {
    const stored = amountState({ netAmount: 10000, grossAmount: 10800, vatRate: "8" });
    const changed = withVat(stored, "23", "net", "pl");
    assert.equal(changed.text, "100,00");
    assert.deepEqual(amountValues(changed, "net"), { netAmount: 10000, grossAmount: 12300, vatRate: "23" });
  });

  test("grosze as typed in each language", () => {
    assert.equal(inputMoney(123456, "pl"), "1234,56");
    assert.equal(inputMoney(5, "en"), "0.05");
  });
});

describe("targets", () => {
  test("a cost on a field, on a crop across fields, or on the whole farm round-trips through the picker", () => {
    for (const e of [
      { fieldId: "f1", cropId: "c1", crop: null, cropName: null },
      { fieldId: null, cropId: null, crop: "other" as const, cropName: "Facelia" },
      { fieldId: null, cropId: null, crop: null, cropName: null },
    ])
      assert.deepEqual(targetBody(targetOf(e)), e);
    assert.deepEqual(targetBody({ mode: "field", fieldId: "", cropId: null, crop: null, cropName: null }), { fieldId: null, cropId: null, crop: null, cropName: null });
  });

  test("labels", () => {
    const crops = [
      { id: "c1", fieldId: "f1", crop: "winter_wheat", name: null, role: "main", season: 2027 },
      { id: "c2", fieldId: "f2", crop: "winter_wheat", name: "na paszę", role: "main", season: 2027 },
      { id: "c3", fieldId: "f2", crop: "other", name: "Facelia", role: "catch", season: 2027 },
    ] as never[];
    assert.deepEqual(
      seasonCrops(t, crops).map((c) => c.label),
      ["Facelia", "Pszenica ozima"],
    );
    assert.equal(cropLabel(t, "other", "Gorczyca"), "Gorczyca");
    const entry = { fieldId: "f1", fieldName: "Pole za lasem", cropId: "c1", crop: null, cropName: null } as Pick<CostDto, "fieldId" | "fieldName" | "cropId" | "crop" | "cropName">;
    assert.equal(targetLabel(t, entry, crops), "Pole za lasem · Pszenica ozima");
    assert.equal(targetLabel(t, { ...entry, fieldId: null, cropId: null, crop: "winter_rapeseed" }, crops), "Wszystkie pola: Rzepak ozimy");
    assert.equal(targetLabel(t, { ...entry, fieldId: null, cropId: null }, crops), "Całe gospodarstwo");
  });
});

describe("the CSV export", () => {
  const report = economicsReport({
    season: 2027,
    costBasis: "net",
    fields: [{ id: "f1", name: 'Pole "za lasem"', areaHa: 4 }],
    crops: [{ id: "c1", fieldId: "f1", crop: "winter_wheat", name: null, role: "main", areaHa: null }],
    treatments: [],
    yields: [],
    costs: [
      { id: "k1", category: "rent", fieldId: "f1", cropId: "c1", crop: null, cropName: null, netAmount: 123456, grossAmount: 123456 },
      { id: "k2", category: "tax", fieldId: null, cropId: null, crop: null, cropName: null, netAmount: 10000, grossAmount: 10000 },
    ],
    revenues: [],
  });

  test("Polish: semicolons, decimal commas, quoted names, a total row", () => {
    const lines = reportCsv(report, "fields", t, "pl").replace("\ufeff", "").trim().split("\r\n");
    assert.equal(lines.length, 3);
    assert.ok(lines[0]!.startsWith('"Pole";"Powierzchnia (ha)";'));
    assert.ok(lines[0]!.includes('"Dzierżawa";"Podatki i opłaty"'));
    assert.ok(lines[1]!.startsWith('"Pole ""za lasem""";4;0;'));
    assert.ok(lines[1]!.includes(";1234,56;100;"), lines[1]);
    assert.ok(lines[1]!.endsWith(";-1334,56;-333,64;0"), lines[1]);
    assert.ok(lines[2]!.startsWith('"Razem";4;'));
  });

  test("a deleted field keeps its area and figures, and its name says it is deleted", () => {
    const deleted = economicsReport({ season: 2027, costBasis: "net", treatments: [], yields: [], revenues: [], fields: [{ id: "f1", name: "Sprzedane", areaHa: 4, deleted: true }], crops: [{ id: "c1", fieldId: "f1", crop: "winter_wheat", name: null, role: "main", areaHa: null }], costs: [{ id: "k1", category: "rent", fieldId: "f1", cropId: "c1", crop: null, cropName: null, netAmount: 123456, grossAmount: 123456 }] });
    const lines = reportCsv(deleted, "fields", t, "pl").replace("\ufeff", "").trim().split("\r\n");
    assert.ok(lines[1]!.startsWith('"Sprzedane (usunięte)";4;'), lines[1]);
    assert.ok(lines[1]!.endsWith(";-1234,56;-308,64;0"), lines[1]);
    assert.equal(fieldLabel(t, "Pole", false), "Pole");
  });

  test("English and per crop: commas and dots", () => {
    const lines = reportCsv(report, "crops", t, "en").trim().split("\r\n");
    assert.ok(lines[1]!.startsWith('"Pszenica ozima",4,'));
    assert.ok(lines[1]!.includes(",1234.56,100,"));
  });
});
