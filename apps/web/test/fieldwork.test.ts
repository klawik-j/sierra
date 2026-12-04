import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CropDto, ProductDto } from "@sierra/shared";
import { cropName, inputNumber, parseNumber, productOrder, seasonChoices } from "../src/features/fieldwork/labels";
import { suggestedPick } from "../src/features/fieldwork/CropPick";
import { derived, lineBody, newLine, productChoices } from "../src/features/fieldwork/TreatmentProducts";
import { pl } from "../src/core/i18n/pl";
import type { TFn } from "../src/core/i18n";

const t = ((key: string) => (pl as Record<string, string>)[key] ?? key) as TFn;

describe("numbers typed on a phone", () => {
  test("a comma or a dot, spaces ignored; anything else is not a number", () => {
    assert.equal(parseNumber("4,25"), 4.25);
    assert.equal(parseNumber(" 1 250.5 "), 1250.5);
    assert.equal(parseNumber(""), null);
    assert.equal(parseNumber("abc"), null);
  });

  test("numbers go back into inputs without grouping, in the user's language", () => {
    assert.equal(inputNumber(1250.5, "pl"), "1250,5");
    assert.equal(inputNumber(0.30864, "en"), "0.3086");
    assert.equal(inputNumber(null, "pl"), "");
  });
});

describe("product lines", () => {
  test("the amount not typed is worked out from the area", () => {
    assert.equal(derived(newLine("p", { dose: "0,5" }), 4), 2);
    assert.equal(derived(newLine("p", { quantity: "300", from: "quantity" }), 4), 75);
    assert.equal(derived(newLine("p", { dose: "0,5" }), null), null, "no area, no total");
    assert.equal(derived(newLine("p", { dose: "" }), 4), null);
  });

  test("a recorded line is sent back exactly as recorded until the user changes it", () => {
    const stored = newLine("p", { dose: "90,9091", quantity: "500", from: "stored", stored: { dose: 90.909091, quantity: 500 } });
    assert.equal(derived(stored, 5.5), null);
    assert.deepEqual(lineBody(stored), { productId: "p", dose: 90.909091, quantity: 500 });
    assert.deepEqual(lineBody({ ...stored, from: "dose" }), { productId: "p", dose: 90.9091 });
    assert.deepEqual(lineBody({ ...stored, from: "quantity", quantity: "480" }), { productId: "p", quantity: 480 });
  });
});

describe("the product picker", () => {
  const product = (name: string, kind: ProductDto["kind"], unit: ProductDto["unit"], archived = false): ProductDto => ({ id: name, name, kind, unit, registrationNo: null, activeSubstance: null, notes: null, archived, useCount: 0, createdAt: "2026-01-01T00:00:00.000Z", register: null, registerSuggestion: null });
  const list = [product("Atpolan 80 EC", "other", "ml"), product("Komplet 560 SC", "plant_protection", "l"), product("Mocznik 46%", "fertilizer", "kg"), product("RGT Kilimanjaro", "seed", "su"), product("Saletra 34%", "fertilizer", "kg"), product("Stary oprysk", "plant_protection", "l", true)];

  test("products are grouped by kind, the kind this work usually takes first, each with its unit", () => {
    assert.deepEqual(
      productChoices(list, "fertilizing", t).map((c) => [c.group, c.label]),
      [
        ["Nawóz", "Mocznik 46% (kg)"],
        ["Nawóz", "Saletra 34% (kg)"],
        ["Środek ochrony roślin", "Komplet 560 SC (l)"],
        ["Materiał siewny", "RGT Kilimanjaro (j.s.)"],
        ["Inny", "Atpolan 80 EC (ml)"],
      ],
    );
    assert.deepEqual(productChoices(list, "spraying", t).map((c) => c.id).slice(0, 2), ["Komplet 560 SC", "Mocznik 46%"]);
    assert.equal(productChoices(list, "sowing", t)[0]!.id, "RGT Kilimanjaro");
  });

  test("an archived product is not offered, and an empty list offers nothing", () => {
    assert.equal(productChoices(list, "spraying", t).some((c) => c.id === "Stary oprysk"), false);
    assert.deepEqual(productChoices([], "spraying", t), []);
  });
});

describe("labels", () => {
  test("a crop from the list by its name, the farm's own crop by the name it was given", () => {
    assert.equal(cropName(t, { crop: "winter_wheat", name: null }), "Pszenica ozima");
    assert.equal(cropName(t, { crop: "winter_wheat", name: "na paszę" }), "Pszenica ozima (na paszę)");
    assert.equal(cropName(t, { crop: "other", name: "Facelia" }), "Facelia");
  });

  test("a spraying offers plant protection first, a sowing seed", () => {
    assert.equal(productOrder("spraying")[0], "plant_protection");
    assert.equal(productOrder("sowing")[0], "seed");
    assert.equal(productOrder("fertilizing")[0], "fertilizer");
  });

  test("season choices run from next year back, and keep a season already in use", () => {
    const choices = seasonChoices([1999]);
    assert.ok(choices[0]! > choices[1]!);
    assert.equal(choices.at(-1), 1999);
    assert.equal(choices.length, 7);
  });
});

describe("the crop a record is attached to", () => {
  const crop = (id: string, season: number, code: CropDto["crop"]) => ({ id, season, crop: code, role: "main" }) as CropDto;
  test("a crop when one fits, else no crop in the season the work most likely belongs to", () => {
    assert.deepEqual(suggestedPick([crop("rape", 2027, "winter_rapeseed")], "2026-09-10", "spraying"), { cropId: "rape", season: 2027 });
    assert.deepEqual(suggestedPick([], "2026-09-10", "sowing"), { cropId: null, season: 2027 });
    assert.deepEqual(suggestedPick([], "2026-09-10", "harvest"), { cropId: null, season: 2026 });
  });
});
