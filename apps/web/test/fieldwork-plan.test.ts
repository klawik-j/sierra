import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CropDto, TreatmentDto } from "@sierra/shared";
import { cropGroups, entryTotals, groupEntries, nextYear, planTicket, sameDoses, splitLine, suggestedCrops, toggleAll } from "../src/features/fieldwork/plan";
import { cropColor, cropColors, noCropColor } from "../src/features/fieldwork/labels";
import { pl } from "../src/core/i18n/pl";
import type { TFn } from "../src/core/i18n";

/** Polish texts with variables and plural forms, as the app fills them. */
const t = ((key: string, vars: Record<string, string | number> = {}) => {
  let text = (pl as Record<string, string>)[key] ?? key;
  if (typeof vars.n === "number" && text.includes("|")) {
    const forms = text.split("|");
    const rule = new Intl.PluralRules("pl").select(vars.n);
    text = forms[rule === "one" ? 0 : rule === "few" ? 1 : forms.length - 1]!;
  }
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}) as TFn;
const fmt = { day: (d: string) => d, ha: (n: number) => `${n} ha`, number: (n: number) => String(n) };

const line = (productId: string, dose: number, quantity: number) => ({ productId, productName: productId.toUpperCase(), productKind: "plant_protection" as const, unit: "l" as const, dose, quantity });
const treatment = (id: string, over: Partial<TreatmentDto> = {}): TreatmentDto => ({
  id,
  fieldId: `f-${id}`,
  fieldName: `Pole ${id}`,
  cropId: null,
  season: 2027,
  kind: "spraying",
  status: "done",
  groupId: null,
  date: "2027-04-20",
  startTime: null,
  areaHa: 1,
  ticketId: null,
  machineIds: [],
  performedBy: null,
  reason: null,
  bbch: null,
  waterLPerHa: null,
  notes: null,
  products: [],
  createdBy: null,
  createdAt: "2027-04-20T08:00:00Z",
  updatedAt: "2027-04-20T08:00:00Z",
  ...over,
});
const crop = (id: string, fieldId: string, over: Partial<CropDto> = {}): CropDto => ({ id, fieldId, fieldName: fieldId, season: 2027, crop: "winter_wheat", eppoCode: "TRZAW", name: null, variety: null, role: "main", areaHa: null, notes: null, plannedYield: null, plannedUnit: "t", recordCount: 0, createdAt: "", ...over });

describe("a treatment log with treatments on several fields", () => {
  test("records of one group make one entry where the first of them stands; the rest keep their order", () => {
    const list = [treatment("a", { groupId: "g" }), treatment("b"), treatment("c", { groupId: "g" }), treatment("d", { groupId: "h" })];
    assert.deepEqual(
      groupEntries(list).map((e) => [e.key, e.items.map((x) => x.id)]),
      [
        ["g", ["a", "c"]],
        ["b", ["b"]],
        ["h", ["d"]],
      ],
    );
  });

  test("an entry adds up the area and each product, with the dose when every field got the same", () => {
    const items = [treatment("a", { areaHa: 10.25, products: [line("x", 1, 10.25), line("y", 0.2, 2.05)] }), treatment("b", { areaHa: 2.5, products: [line("x", 1, 2.5)] }), treatment("c", { fieldId: "f-b", areaHa: 1, products: [line("x", 2, 2)] })];
    const totals = entryTotals(items);
    assert.equal(totals.areaHa, 13.75);
    assert.equal(totals.fields, 2, "fields are counted once");
    assert.deepEqual(totals.products, [
      { productId: "x", productName: "X", unit: "l", quantity: 14.75, dose: null },
      { productId: "y", productName: "Y", unit: "l", quantity: 2.05, dose: null },
    ]);
    assert.deepEqual(entryTotals(items.slice(0, 1)).products[0]!.dose, 1);
    assert.equal(sameDoses(items), false);
    assert.equal(sameDoses([items[1]!, treatment("z", { products: [line("x", 1, 7)] })]), true);
  });
});

describe("picking fields", () => {
  const crops = [crop("w1", "f1"), crop("w2", "f2"), crop("r", "f3", { crop: "winter_rapeseed" }), crop("old", "f4", { season: 2026 }), crop("o1", "f5", { crop: "other", name: "Facelia" })];
  const suggested = suggestedCrops(["f1", "f2", "f3", "f4", "f5", "f6"], crops, "2027-04-20", "spraying");

  test("each field is matched with the crop the work is for, as the form suggests it", () => {
    assert.equal(suggested.get("f1")?.id, "w1");
    assert.equal(suggested.get("f4"), null, "last season's crop is not this spraying's");
    assert.equal(suggested.get("f6"), null);
  });

  test("fields are grouped by crop for one-tap selection, the biggest first and fields without a crop last", () => {
    assert.deepEqual(
      cropGroups(["f1", "f2", "f3", "f4", "f5", "f6"], suggested).map((g) => [g.key, g.fieldIds]),
      [
        ["winter_wheat", ["f1", "f2"]],
        ["winter_rapeseed", ["f3"]],
        ["other:Facelia", ["f5"]],
        ["none", ["f4", "f6"]],
      ],
    );
  });

  test("a tap on a crop picks all its fields, a second tap drops them", () => {
    assert.deepEqual(toggleAll(["f3"], ["f1", "f2"]), ["f3", "f1", "f2"]);
    assert.deepEqual(toggleAll(["f1", "f3"], ["f1", "f2"]), ["f1", "f3", "f2"], "some picked: the rest are added");
    assert.deepEqual(toggleAll(["f1", "f3", "f2"], ["f1", "f2"]), ["f3"]);
  });

  test("every crop has its own colour on the map; a field without a crop is grey", () => {
    assert.equal(new Set(Object.values(cropColors)).size, Object.keys(cropColors).length);
    assert.equal(cropColor(crop("x", "f", { crop: "winter_rapeseed" })), cropColors.winter_rapeseed);
    assert.equal(cropColor(null), noCropColor);
  });
});

describe("amounts on each field before saving", () => {
  test("a dose gives each field its total from its own area; a field without an area has none yet", () => {
    assert.deepEqual(splitLine(1.5, null, [10, 2.5, null]), [15, 3.75, null]);
  });

  test("a total is spread by area once every field has one", () => {
    assert.deepEqual(splitLine(null, 30, [10, 5]), [20, 10]);
    assert.deepEqual(splitLine(null, 30, [10, null]), [null, null]);
    assert.deepEqual(splitLine(null, null, [10]), [null]);
    assert.deepEqual(splitLine(0, null, [10]), [null]);
  });
});

describe("copying a treatment to next season", () => {
  test("the same day a year later; 29 February becomes 28 February", () => {
    assert.equal(nextYear("2027-04-20"), "2028-04-20");
    assert.equal(nextYear("2028-02-29"), "2029-02-28");
    assert.equal(nextYear("2027-02-28"), "2028-02-28");
  });
});

describe("a plan handed out as a ticket", () => {
  test("the title names the fields, the description says what to load, the checklist has a line per field", () => {
    const items = [
      treatment("a", { fieldName: "Za lasem", areaHa: 10, date: "2027-05-12", reason: "Mączniak", waterLPerHa: 200, products: [line("tebu", 1, 10)], cropId: "w" }),
      treatment("b", { fieldName: "Przy drodze", areaHa: 2.5, date: "2027-05-12", products: [line("tebu", 1, 2.5)] }),
    ];
    const ticket = planTicket(t, fmt, items, (x) => (x.cropId ? "Pszenica ozima" : null));
    assert.equal(ticket.title, "Oprysk: Za lasem, Przy drodze");
    assert.equal(ticket.description, ["Termin: 2027-05-12", "Powierzchnia: 12.5 ha (2 pola)", "", "Środki (dawka na ha, razem):", "• TEBU: 1 l/ha, razem 12.5 l", "", "Ciecz: 200 l/ha, razem 2500 l", "Przyczyna: Mączniak"].join("\n"));
    assert.deepEqual(ticket.checklist, ["Za lasem – 10 ha (Pszenica ozima): TEBU 10 l", "Przy drodze – 2.5 ha: TEBU 2.5 l"]);
  });

  test("many fields are counted in the title instead of named", () => {
    const items = ["a", "b", "c", "d", "e"].map((id) => treatment(id, { kind: "fertilizing", areaHa: 2 }));
    assert.equal(planTicket(t, fmt, items, () => null).title, "Nawożenie – 5 pól, 10 ha");
  });
});
