import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { absenceKinds, ksefConnectionStates, ksefInvoiceKinds, ksefInvoiceStatuses, ksefLineActions, ksefSuggestionSources, assetStatuses, assetTypes, contactCategories, costBases, cropCodes, cropRoles, fileTags, gmlErrors, gmlWarnings, lpisActions, lpisChangeKinds, lpisStatuses, meterKinds, notificationTypes, priorities, productKinds, productUnits, recordGaps, reportCostKeys, revenueKinds, roles, stockEntryKinds, stockWarnings, ticketStatuses, treatmentKinds, treatmentStatuses, vatRates, yieldOutputs, yieldUnits } from "@sierra/shared";
import { en } from "../src/core/i18n/en";
import { pl } from "../src/core/i18n/pl";

const dictionaries: Record<string, Record<string, string>> = { pl, en };
const keys = Object.keys(pl);
const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();
const isPlural = (text: string) => text.includes("|");

/** Keys from `wanted` that a dictionary does not have. */
const missing = (dict: Record<string, string>, wanted: string[]) => wanted.filter((key) => !(key in dict));

describe("dictionaries", () => {
  test("Polish and English have the same keys", () => {
    assert.deepEqual(missing(en, keys), [], "missing in English");
    assert.deepEqual(missing(pl, Object.keys(en)), [], "missing in Polish");
  });

  test("every key uses the same placeholders in both languages", () => {
    const different = keys.filter((key) => placeholders(pl[key as keyof typeof pl]).join() !== placeholders(en[key as keyof typeof pl] ?? "").join());
    assert.deepEqual(different, []);
  });

  test("a text is plural in both languages or in neither", () => {
    const different = keys.filter((key) => isPlural(pl[key as keyof typeof pl]) !== isPlural(en[key as keyof typeof pl] ?? ""));
    assert.deepEqual(different, []);
  });

  test("Polish plurals have exactly three forms: one|few|many", () => {
    const wrong = Object.entries(pl).filter(([, text]) => isPlural(text) && text.split("|").length !== 3);
    assert.deepEqual(wrong, []);
  });

  test("English plurals have exactly two forms: one|other", () => {
    const wrong = Object.entries(en).filter(([, text]) => isPlural(text) && text.split("|").length !== 2);
    assert.deepEqual(wrong, []);
  });

  test("no plural form is empty and every plural counts with {n}", () => {
    for (const dict of [pl, en]) {
      const wrong = Object.entries(dict).filter(([, text]) => isPlural(text) && (!text.includes("{n}") || text.split("|").some((form) => !form.trim())));
      assert.deepEqual(wrong, []);
    }
  });

  test("no text is empty, except the Polish activity.join which is a single space", () => {
    assert.equal(pl["activity.join"], " ");
    for (const [name, dict] of Object.entries(dictionaries)) {
      const empty = Object.entries(dict)
        .filter(([key, text]) => !text.trim() && !(name === "pl" && key === "activity.join"))
        .map(([key]) => key);
      assert.deepEqual(empty, [], name);
    }
  });
});

describe("enum labels", () => {
  const groups: [what: string, wanted: string[]][] = [
    ["ticket status", ticketStatuses.map((v) => `status.${v}`)],
    ["priority", priorities.map((v) => `priority.${v}`)],
    ["asset status", assetStatuses.map((v) => `assetStatus.${v}`)],
    ["machine type", assetTypes.machine.map((v) => `assetType.${v}`)],
    ["building type", assetTypes.building.map((v) => `assetType.${v}`)],
    ["contact category", contactCategories.map((v) => `contactCat.${v}`)],
    ["role", roles.map((v) => `role.${v}`)],
    ["role hint", roles.map((v) => `team.roleHint.${v}`)],
    ["absence kind", absenceKinds.map((v) => `absence.${v}`)],
    ["absence kind calendar code", absenceKinds.map((v) => `absence.code.${v}`)],
    ["absence kind saved message", absenceKinds.map((v) => `absence.saved.${v}`)],
    ["meter kind", meterKinds.map((v) => `assets.meter.${v}`)],
    ["notification type (except absence)", notificationTypes.filter((v) => v !== "absence").map((v) => `notif.${v}`)],
    ["absence notification, per audience and kind", ["own", "forYou", "other"].flatMap((audience) => absenceKinds.map((kind) => `notif.absence.${audience}.${kind}`))],
    ["crop", cropCodes.map((v) => `crop.${v}`)],
    ["crop role", cropRoles.map((v) => `cropRole.${v}`)],
    ["treatment kind", treatmentKinds.map((v) => `treatmentKind.${v}`)],
    ["record gap, in the record's files", recordGaps.map((v) => `rec.gap.${v}`)],
    ["record gap, on screen", recordGaps.map((v) => `recUi.gap.${v}`)],
    ["treatment status", treatmentStatuses.map((v) => `treatmentStatus.${v}`)],
    ["yield unit", yieldUnits.map((v) => `yieldUnit.${v}`)],
    ["yield output", yieldOutputs.map((v) => `yieldOutput.${v}`)],
    ["product kind", productKinds.map((v) => `productKind.${v}`)],
    ["product unit", productUnits.map((v) => `unit.${v}`)],
    ["product unit name", productUnits.map((v) => `unitName.${v}`)],
    ["report cost group", reportCostKeys.map((v) => `costKey.${v}`)],
    ["revenue kind", revenueKinds.map((v) => `revenueKind.${v}`)],
    ["revenue kind hint", revenueKinds.map((v) => `revenueKind.${v}.hint`)],
    ["VAT rate", vatRates.map((v) => `vat.${v}`)],
    ["cost basis", costBases.flatMap((v) => [`economics.basis.${v}`, `economics.basisOption.${v}`, `economics.basisOption.${v}.hint`])],
    ["harvest pool unit", ["t", "pcs"].map((v) => `yieldUnit.${v}`)],
    ["stock entry kind", stockEntryKinds.flatMap((v) => [`stockEntryKind.${v}`, `stock.entry.kindHint.${v}`, `stock.move.${v}`])],
    ["stock warning, as a label, a badge and a sentence", stockWarnings.flatMap((v) => [`stockWarning.${v}`, `stock.badge.${v}`, `stock.warn.${v}`])],
    ["stock value basis", costBases.map((v) => `stock.valueHint.${v}`)],
    ["ARiMR file error", gmlErrors.map((v) => `err.${v}`)],
    ["ARiMR file warning", gmlWarnings.map((v) => `lpis.warning.${v}`)],
    ["ARiMR import action, and its map legend", lpisActions.flatMap((v) => [`lpis.action.${v}`, `lpis.legend.${v}`])],
    ["ARiMR parcel status", lpisStatuses.map((v) => `lpis.status.${v}`)],
    ["ARiMR parcel change", lpisChangeKinds.map((v) => `lpis.change.${v}`)],
    ["KSeF invoice status, and its filter", ksefInvoiceStatuses.flatMap((v) => [`ksef.status.${v}`, `ksef.filter.${v}`])],
    ["KSeF invoice kind", ksefInvoiceKinds.map((v) => `ksef.kind.${v}`)],
    ["KSeF line action, and how a correction applies to it", ksefLineActions.flatMap((v) => [`ksef.action.${v}`, `ksef.applies.${v}`])],
    ["KSeF suggestion source", ksefSuggestionSources.map((v) => `ksef.suggestion.${v}`)],
    ["KSeF connection state", [...ksefConnectionStates, "off", "syncing", "expiring"].map((v) => `ksef.state.${v}`)],
    ["photo tag (except document)", fileTags.filter((v) => v !== "document").map((v) => `photos.tag.${v}`)],
  ];

  for (const [what, wanted] of groups) {
    test(`every ${what} has a label in both languages`, () => {
      assert.ok(wanted.length > 0);
      assert.deepEqual(missing(pl, wanted), [], "missing in Polish");
      assert.deepEqual(missing(en, wanted), [], "missing in English");
    });
  }
});

describe("error messages", () => {
  /** Every error code the API can send, collected from its source so a new code cannot ship without a message. */
  function apiErrorCodes() {
    const apiSrc = fileURLToPath(new URL("../../api/src", import.meta.url));
    const pattern = /(?:HttpError\(\d+, "([a-z_]+)"|badRequest\("([a-z_]+)"|error: "([a-z_]+)")/g;
    const codes = new Set<string>();
    for (const entry of readdirSync(apiSrc, { recursive: true, encoding: "utf8" })) {
      if (!entry.endsWith(".ts")) continue;
      for (const match of readFileSync(`${apiSrc}/${entry}`, "utf8").matchAll(pattern)) codes.add((match[1] ?? match[2] ?? match[3])!);
    }
    return codes;
  }
  const clientCodes = ["offline", "server_error", "bad_request"];

  test("the API source is found and its error codes are extracted", () => {
    const codes = apiErrorCodes();
    for (const code of ["validation", "not_found", "forbidden", "unauthorized", "invalid_credentials", "worktime_locked", "rate_limited"]) assert.ok(codes.has(code), `expected the API to send "${code}"`);
    assert.ok(codes.size >= 10, `only ${codes.size} codes found`);
  });

  test("every error code the API or the client can produce has a message in both languages", () => {
    const wanted = [...apiErrorCodes(), ...clientCodes].sort().map((code) => `err.${code}`);
    assert.deepEqual(missing(pl, wanted), [], "missing in Polish");
    assert.deepEqual(missing(en, wanted), [], "missing in English");
  });
});
