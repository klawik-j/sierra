import assert from "node:assert/strict";
import { afterEach, describe, mock, test } from "node:test";
import type { ActivityDto, AssetDto } from "@sierra/shared";
import { activityText } from "../src/features/notifications/activity";
import { assetDeadlines } from "../src/features/assets/badges";
import { en as enDict } from "../src/core/i18n/en";
import { pl as plDict } from "../src/core/i18n/pl";
import type { TFn } from "../src/core/i18n";
import { localeOf } from "./helpers";

afterEach(() => mock.timers.reset());

/** Freezes "now" at noon on Tuesday 15 June 2027, in whatever time zone the tests run in. */
const freezeMidJune = () => mock.timers.enable({ apis: ["Date"], now: new Date(2027, 5, 15, 12) });

function asset(deadlines: Partial<Pick<AssetDto["details"], "inspectionDue" | "insuranceDue" | "serviceDue">>): AssetDto {
  return {
    id: "a1",
    kind: "machine",
    parentId: null,
    name: "Ursus",
    type: "tractor",
    status: "operational",
    notes: null,
    details: { make: null, model: null, year: null, plate: null, vin: null, inspectionDue: null, insuranceDue: null, serviceDue: null, address: null, areaM2: null, usableAreaHa: null, ...deadlines },
    coverFileId: null,
    hours: null,
    km: null,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
  };
}

describe("assetDeadlines", () => {
  test("an asset without deadlines has none to show", () => {
    freezeMidJune();
    assert.deepEqual(assetDeadlines(asset({})), []);
  });

  test("shows deadlines due within 30 days, with how urgent they are", () => {
    freezeMidJune();
    assert.deepEqual(assetDeadlines(asset({ inspectionDue: "2027-07-15", insuranceDue: "2027-06-20", serviceDue: "2027-06-15" })), [
      { kind: "service", day: "2027-06-15", state: "today", days: 0 },
      { kind: "insurance", day: "2027-06-20", state: "soon", days: 5 },
      { kind: "inspection", day: "2027-07-15", state: "later", days: 30 },
    ]);
  });

  test("leaves out deadlines more than 30 days away", () => {
    freezeMidJune();
    assert.deepEqual(assetDeadlines(asset({ inspectionDue: "2027-07-16", insuranceDue: "2028-06-15" })), []);
  });

  test("always shows overdue deadlines, the longest overdue first", () => {
    freezeMidJune();
    assert.deepEqual(assetDeadlines(asset({ inspectionDue: "2027-06-14", insuranceDue: "2026-06-15", serviceDue: "2027-06-16" })), [
      { kind: "insurance", day: "2026-06-15", state: "overdue", days: -365 },
      { kind: "inspection", day: "2027-06-14", state: "overdue", days: -1 },
      { kind: "service", day: "2027-06-16", state: "soon", days: 1 },
    ]);
  });

  test("a deadline counts as soon up to 14 days ahead", () => {
    freezeMidJune();
    assert.deepEqual(assetDeadlines(asset({ inspectionDue: "2027-06-29", insuranceDue: "2027-06-30" })), [
      { kind: "inspection", day: "2027-06-29", state: "soon", days: 14 },
      { kind: "insurance", day: "2027-06-30", state: "later", days: 15 },
    ]);
  });

  test("the look-ahead can be changed", () => {
    freezeMidJune();
    const machine = asset({ inspectionDue: "2027-06-22", insuranceDue: "2027-06-23", serviceDue: "2027-06-10" });
    assert.deepEqual(
      assetDeadlines(machine, 7).map((d) => d.kind),
      ["service", "inspection"],
    );
    assert.deepEqual(
      assetDeadlines(machine, 0).map((d) => d.kind),
      ["service"],
    );
    assert.deepEqual(
      assetDeadlines(asset({ inspectionDue: "2028-06-15" }), 366).map((d) => d.days),
      [366],
    );
  });

  test("deadlines on the same day keep the order inspection, insurance, service", () => {
    freezeMidJune();
    assert.deepEqual(
      assetDeadlines(asset({ serviceDue: "2027-06-20", insuranceDue: "2027-06-20", inspectionDue: "2027-06-20" })).map((d) => d.kind),
      ["inspection", "insurance", "service"],
    );
  });
});

describe("activityText", () => {
  /** Marks translated text so it differs from its key, as real dictionaries do: `‹activity.due to=…›`. */
  const t: TFn = (key, vars) =>
    `‹${key}${Object.entries(vars ?? {})
      .map(([k, v]) => ` ${k}=${v}`)
      .join("")}›`;
  const names: Record<string, string> = { u1: "Olga", u2: "Adam" };
  const memberName = (id: string) => names[id] ?? "—";
  const day = (d: string) => `day(${d})`;
  const minutes = (m: number) => `${m}min`;
  const activity = (entityType: ActivityDto["entityType"], action: string, data: Record<string, unknown> = {}): ActivityDto => ({ id: "x1", entityType, entityId: "e1", entityLabel: "ALP-1 Fix the gate", actorId: "u1", action, data, createdAt: "2027-06-15T10:00:00.000Z" });
  const text = (entityType: ActivityDto["entityType"], action: string, data?: Record<string, unknown>) => activityText(t, activity(entityType, action, data), memberName, day, minutes);

  const cases: [rule: string, entityType: ActivityDto["entityType"], action: string, data: Record<string, unknown>, expected: string][] = [
    ["a new asset", "asset", "created", {}, "‹activity.assetCreated›"],
    ["an asset's condition change, with the condition's label", "asset", "status", { from: "operational", to: "attention" }, "‹activity.assetStatus to=‹assetStatus.attention››"],
    ["an asset edit", "asset", "edited", {}, "‹activity.assetEdited›"],
    ["any other asset action as an edit", "asset", "renamed", {}, "‹activity.assetEdited›"],
    ["a new ticket", "ticket", "created", {}, "‹activity.created›"],
    ["a ticket made from a note", "ticket", "created", { fromNote: true }, "‹activity.createdFromNote›"],
    ["a status change, with both status labels", "ticket", "status", { from: "todo", to: "done" }, "‹activity.status from=‹status.todo› to=‹status.done››"],
    ["newly assigned people by name", "ticket", "assigned", { added: ["u1", "u2"], removed: [] }, "‹activity.assignedAdded names=Olga, Adam›"],
    ["unassigned people by name", "ticket", "assigned", { added: [], removed: ["u2"] }, "‹activity.assignedRemoved names=Adam›"],
    ["people assigned and unassigned at once, joined", "ticket", "assigned", { added: ["u1"], removed: ["u2"] }, "‹activity.assignedAdded names=Olga›‹activity.join›‹activity.assignedRemoved names=Adam›"],
    ["an assignee who has left the farm with the name the caller gives", "ticket", "assigned", { added: ["gone"] }, "‹activity.assignedAdded names=—›"],
    ["a priority change, with the priority's label", "ticket", "priority", { from: "normal", to: "urgent" }, "‹activity.priority to=‹priority.urgent››"],
    ["a new due date, formatted by the caller", "ticket", "due", { from: null, to: "2027-06-20" }, "‹activity.due to=day(2027-06-20)›"],
    ["a removed due date", "ticket", "due", { from: "2027-06-20", to: null }, "‹activity.dueCleared›"],
    ["an edit", "ticket", "edited", {}, "‹activity.edited›"],
    ["a comment", "ticket", "commented", {}, "‹activity.commented›"],
    ["a before photo", "ticket", "photo", { tag: "before" }, "‹activity.photoBefore›"],
    ["an after photo", "ticket", "photo", { tag: "after" }, "‹activity.photoAfter›"],
    ["any other photo", "ticket", "photo", { tag: "other" }, "‹activity.photo›"],
    ["a photo without a tag", "ticket", "photo", {}, "‹activity.photo›"],
    ["a file", "ticket", "file", { tag: "document" }, "‹activity.file›"],
    ["logged time, formatted by the caller", "ticket", "time", { minutes: 90 }, "‹activity.time time=90min›"],
    ["logged time without minutes as zero", "ticket", "time", {}, "‹activity.time time=0min›"],
    ["a deleted ticket", "ticket", "deleted", {}, "‹activity.deleted›"],
    ["an action it does not know by its raw name", "ticket", "archived", {}, "archived"],
  ];
  for (const [rule, entityType, action, data, expected] of cases) {
    test(`describes ${rule}`, () => {
      assert.equal(text(entityType, action, data), expected);
    });
  }

  test("with the real dictionaries it reads as a sentence in each language", () => {
    const fill = (template: string, vars: Record<string, string>) => Object.entries(vars).reduce((out, [k, v]) => out.replace(`{${k}}`, v), template);
    for (const [locale, dict] of [
      ["pl", plDict],
      ["en", enDict],
    ] as const) {
      const real = localeOf(locale).t;
      const say = (action: string, data: Record<string, unknown>) => activityText(real, activity("ticket", action, data), memberName, day, minutes);
      assert.equal(say("status", { from: "todo", to: "done" }), fill(dict["activity.status"], { from: dict["status.todo"], to: dict["status.done"] }));
      assert.equal(say("priority", { to: "urgent" }), fill(dict["activity.priority"], { to: dict["priority.urgent"] }));
      assert.equal(say("assigned", { added: ["u1"], removed: ["u2"] }), fill(dict["activity.assignedAdded"], { names: "Olga" }) + dict["activity.join"] + fill(dict["activity.assignedRemoved"], { names: "Adam" }));
      assert.equal(say("time", { minutes: 90 }), fill(dict["activity.time"], { time: "90min" }));
    }
  });

  test("with the real dictionaries a status it does not know is shown as it is", () => {
    const real = localeOf("en").t;
    assert.equal(activityText(real, activity("ticket", "status", { from: "todo", to: "archived" }), memberName, day, minutes), "changed the status: To do → archived");
  });
});
