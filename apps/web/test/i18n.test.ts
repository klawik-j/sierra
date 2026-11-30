import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { label, useLocale, useT, type TFn, type TKey } from "../src/core/i18n";
import { localeOf, renderHook, type BrowserEnv } from "./helpers";

const unknownKey = "nope.missing" as TKey;
/** The real `t` of each language, rendered when called so a broken provider fails the test that uses it. */
const pl: TFn = (key, vars) => localeOf("pl").t(key, vars);
const en: TFn = (key, vars) => localeOf("en").t(key, vars);

describe("initial locale", () => {
  const cases: [rule: string, env: BrowserEnv, locale: string][] = [
    ["a stored Polish choice wins over an English browser", { stored: "pl", language: "en-GB" }, "pl"],
    ["a stored English choice wins over a Polish browser", { stored: "en", language: "pl-PL" }, "en"],
    ["an English browser gets English when nothing is stored", { stored: null, language: "en" }, "en"],
    ["a regional English browser gets English", { stored: null, language: "en-US" }, "en"],
    ["the browser language is matched whatever its letter case", { stored: null, language: "EN-gb" }, "en"],
    ["a Polish browser gets Polish", { stored: null, language: "pl-PL" }, "pl"],
    ["any other browser language gets Polish", { stored: null, language: "de-DE" }, "pl"],
    ["a stored value that is not a supported language is ignored", { stored: "de", language: "en-GB" }, "en"],
    ["an empty stored value is ignored", { stored: "", language: "pl" }, "pl"],
  ];
  for (const [rule, env, locale] of cases) {
    test(rule, () => {
      assert.equal(renderHook(useLocale, env).locale, locale);
    });
  }

  test("the chosen locale decides the dictionary", () => {
    assert.equal(renderHook(useT, { stored: "pl" })("common.add"), "Dodaj");
    assert.equal(renderHook(useT, { stored: "en" })("common.add"), "Add");
  });

  test("without a provider the locale is Polish and keys are shown as they are", () => {
    let seen: { locale: string; text: string } | undefined;
    const Probe = () => {
      const { locale, t } = useLocale();
      seen = { locale, text: t("common.add") };
      return null;
    };
    renderToString(createElement(Probe));
    assert.deepEqual(seen, { locale: "pl", text: "common.add" });
  });
});

describe("t", () => {

  test("returns the text of a key in the current language", () => {
    assert.equal(pl("status.done"), "Zrobione");
    assert.equal(en("status.done"), "Done");
  });

  test("returns an unknown key as it is", () => {
    assert.equal(pl(unknownKey), "nope.missing");
    assert.equal(en(unknownKey), "nope.missing");
  });

  test("fills in placeholders with text and numbers", () => {
    assert.equal(en("invite.textBy", { who: "Olga", org: "Alpha Farm" }), "Olga invites you to join Alpha Farm.");
    assert.equal(en("absence.inYear", { year: 2027, n: 3 }), "in 2027: 3");
    assert.equal(pl("activity.status", { from: "A", to: "B" }), "· status: A → B");
  });

  test("leaves a placeholder in place when its variable is not given", () => {
    assert.equal(en("invite.textBy", { who: "Olga" }), "Olga invites you to join {org}.");
    assert.equal(en("invite.textBy"), "{who} invites you to join {org}.");
  });

  test("ignores variables the text does not use", () => {
    assert.equal(en("status.done", { n: 5, who: "Olga" }), "Done");
  });

  const polish: [n: number, text: string][] = [
    [1, "1 zadanie"],
    [2, "2 zadania"],
    [3, "3 zadania"],
    [4, "4 zadania"],
    [5, "5 zadań"],
    [12, "12 zadań"],
    [14, "14 zadań"],
    [21, "21 zadań"],
    [22, "22 zadania"],
    [25, "25 zadań"],
    [100, "100 zadań"],
    [102, "102 zadania"],
    [112, "112 zadań"],
    [0, "0 zadań"],
  ];
  for (const [n, text] of polish) {
    test(`Polish plural for ${n} is "${text}"`, () => {
      assert.equal(pl("tickets.count", { n }), text);
    });
  }

  const english: [n: number, text: string][] = [
    [1, "1 ticket"],
    [0, "0 tickets"],
    [2, "2 tickets"],
    [5, "5 tickets"],
    [12, "12 tickets"],
    [21, "21 tickets"],
    [22, "22 tickets"],
    [25, "25 tickets"],
  ];
  for (const [n, text] of english) {
    test(`English plural for ${n} is "${text}"`, () => {
      assert.equal(en("tickets.count", { n }), text);
    });
  }

  test("picks the plural form before filling in other placeholders", () => {
    assert.equal(pl("absence.saveDays", { n: 1 }), "Zapisz (1 dzień)");
    assert.equal(pl("absence.saveDays", { n: 3 }), "Zapisz (3 dni)");
    assert.equal(en("absence.saveDays", { n: 1 }), "Save (1 day)");
    assert.equal(en("absence.saveDays", { n: 3 }), "Save (3 days)");
  });
});

describe("label", () => {
  test("translates a known enum value", () => {
    assert.equal(label(pl, "status", "todo"), "Do zrobienia");
    assert.equal(label(en, "status", "todo"), "To do");
    assert.equal(label(pl, "assetType", "tractor"), "Ciągnik");
    assert.equal(label(en, "assetType", "tractor"), "Tractor");
  });

  test("shows an unknown value as it is", () => {
    assert.equal(label(pl, "status", "archived"), "archived");
    assert.equal(label(en, "assetType", "Hovercraft"), "Hovercraft");
    assert.equal(label(en, "nonsense", "todo"), "todo");
    assert.equal(label(en, "status", ""), "");
  });
});
