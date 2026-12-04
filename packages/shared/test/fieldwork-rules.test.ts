import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Actor } from "../src/core/permissions";
import { canCompleteTreatment, canEditFieldRecord, canPlanTreatment, lineAmounts, spreadLine, suggestCrop, workSeason, type CropChoice } from "../src/features/fieldwork/rules";

const actor = (role: Actor["role"]): Actor => ({ userId: "me", role, settings: { employeesSeeAllTickets: true, employeesCreateTickets: true } });

describe("who may change a treatment or a yield", () => {
  test("managers any, employees their own", () => {
    for (const role of ["owner", "admin"] as const) {
      assert.equal(canEditFieldRecord(actor(role), "someone"), true);
      assert.equal(canEditFieldRecord(actor(role), null), true);
    }
    assert.equal(canEditFieldRecord(actor("employee"), "me"), true);
    assert.equal(canEditFieldRecord(actor("employee"), "someone"), false);
    assert.equal(canEditFieldRecord(actor("employee"), null), false);
  });
});

describe("who may plan a treatment and who may mark it done", () => {
  test("managers plan; anyone who records work marks a plan done", () => {
    for (const role of ["owner", "admin"] as const) {
      assert.equal(canPlanTreatment(actor(role)), true);
      assert.equal(canCompleteTreatment(actor(role)), true);
    }
    assert.equal(canPlanTreatment(actor("employee")), false);
    assert.equal(canCompleteTreatment(actor("employee")), true);
  });
});

describe("seasons", () => {
  test("a season is the harvest year: from August work is for next year's crop, a harvest is this year's", () => {
    assert.equal(workSeason("2026-04-10", "spraying"), 2026);
    assert.equal(workSeason("2026-07-31", "tillage"), 2026);
    assert.equal(workSeason("2026-08-01", "tillage"), 2027);
    assert.equal(workSeason("2026-09-15", "sowing"), 2027);
    assert.equal(workSeason("2026-10-20", "harvest"), 2026);
    assert.equal(workSeason("2026-12-01"), 2027);
  });
});

describe("which crop a treatment is for", () => {
  const crop = (id: string, season: number, code: CropChoice["crop"], role: CropChoice["role"] = "main"): CropChoice => ({ id, season, crop: code, role });
  const beet = crop("beet", 2026, "sugar_beet");
  const wheat26 = crop("wheat26", 2026, "winter_wheat");
  const mustard = crop("mustard", 2026, "catch_crop", "catch");
  const rape = crop("rape", 2027, "winter_rapeseed");
  const pick = (crops: CropChoice[], date: string, kind: Parameters<typeof suggestCrop>[2]) => suggestCrop(crops, date, kind)?.id ?? null;

  test("until July it is this year's crop, the main one first", () => {
    assert.equal(pick([mustard, wheat26, rape], "2026-05-02", "spraying"), "wheat26");
    assert.equal(pick([rape], "2026-05-02", "spraying"), null);
  });

  test("autumn sowing and spraying of a winter crop go to next season", () => {
    assert.equal(pick([wheat26, rape], "2026-08-25", "sowing"), "rape");
    assert.equal(pick([wheat26, rape], "2026-09-30", "spraying"), "rape");
    assert.equal(pick([wheat26, rape], "2026-10-05", "fertilizing"), "rape");
  });

  test("a harvest in autumn is this year's", () => {
    assert.equal(pick([beet, rape], "2026-10-20", "harvest"), "beet");
    assert.equal(pick([rape], "2026-10-20", "harvest"), "rape");
  });

  test("a late crop still standing in autumn takes the spraying, not next year's crop", () => {
    assert.equal(pick([beet, rape], "2026-08-20", "spraying"), "beet");
    assert.equal(pick([wheat26, mustard], "2026-09-01", "other"), "mustard");
  });

  test("autumn tillage without next year's crop falls back to a catch crop, else none", () => {
    assert.equal(pick([wheat26, mustard], "2026-08-10", "tillage"), "mustard");
    assert.equal(pick([wheat26], "2026-08-10", "tillage"), null);
  });
});

describe("product amounts", () => {
  test("the dose per hectare and the total are worked out from each other by the area", () => {
    assert.deepEqual(lineAmounts(2.5, null, 4), { dose: 2.5, quantity: 10 });
    assert.deepEqual(lineAmounts(null, 10, 4), { dose: 2.5, quantity: 10 });
    assert.deepEqual(lineAmounts(0.025, null, 12.3456), { dose: 0.025, quantity: 0.30864 });
    assert.deepEqual(lineAmounts(2, 9, 4), { dose: 2, quantity: 9 }, "a measured total is kept as given");
    assert.throws(() => lineAmounts(null, null, 4));
  });
});

describe("one product line over several fields", () => {
  test("a dose applies to every field, each total from its own area", () => {
    assert.deepEqual(spreadLine(1.5, null, [10, 2.5, 0.3333]), [
      { dose: 1.5, quantity: 15 },
      { dose: 1.5, quantity: 3.75 },
      { dose: 1.5, quantity: 0.49995 },
    ]);
  });

  test("a total without a dose is spread by area and gives the dose", () => {
    assert.deepEqual(spreadLine(null, 30, [10, 5]), [
      { dose: 2, quantity: 20 },
      { dose: 2, quantity: 10 },
    ]);
    assert.deepEqual(spreadLine(null, 10, [1, 2]), [
      { dose: 3.333333, quantity: 3.333333 },
      { dose: 3.333333, quantity: 6.666667 },
    ]);
  });

  test("a measured total with a dose keeps the dose and spreads the total", () => {
    assert.deepEqual(spreadLine(2, 33, [10, 5]), [
      { dose: 2, quantity: 22 },
      { dose: 2, quantity: 11 },
    ]);
  });

  test("one field is the same as lineAmounts", () => {
    for (const [dose, quantity] of [
      [2.5, null],
      [null, 10],
      [2, 9],
    ] as const)
      assert.deepEqual(spreadLine(dose, quantity, [4]), [lineAmounts(dose, quantity, 4)]);
    assert.throws(() => spreadLine(null, null, [4]));
  });
});
