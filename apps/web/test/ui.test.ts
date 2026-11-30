import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { appendText, buttonClass, cx, iconButtonClass } from "../src/components/ui";

const classes = (value: string) => value.split(" ");

describe("cx", () => {
  test("joins class names and drops falsy values", () => {
    assert.equal(cx("a", false, null, undefined, "", ["b", { c: true, d: false }]), "a b c");
    assert.equal(cx(), "");
  });

  test("when two classes set the same property, the later one wins", () => {
    assert.equal(cx("px-4", "px-3"), "px-3");
    assert.equal(cx("px-3 py-1", "p-2"), "p-2");
    assert.equal(cx("bg-surface", "bg-primary"), "bg-primary");
    assert.equal(cx("text-fg", "text-muted"), "text-muted");
  });

  test("classes for different properties or states are all kept", () => {
    assert.equal(cx("p-2", "px-3"), "p-2 px-3");
    assert.equal(cx("text-sm", "text-muted"), "text-sm text-muted");
    assert.equal(cx("bg-surface", "hover:bg-primary"), "bg-surface hover:bg-primary");
  });

  const themeTokens: [first: string, second: string][] = [
    ["size-tap", "size-9"],
    ["size-9", "size-tap"],
    ["min-h-tap", "min-h-12"],
    ["h-nav", "h-10"],
    ["w-sidebar", "w-full"],
    ["pb-nav", "pb-4"],
    ["rounded-tag", "rounded-control"],
    ["rounded-card", "rounded-sheet"],
    ["rounded-control", "rounded-full"],
    ["shadow-raise", "shadow-pop"],
    ["shadow-fab", "shadow-none"],
    ["max-w-content", "max-w-reading"],
    ["max-w-reading", "max-w-full"],
    ["animate-sheet-in", "animate-fade-in"],
    ["animate-drawer-in", "animate-spin"],
  ];
  for (const [first, second] of themeTokens) {
    test(`knows Sierra's theme tokens: ${second} overrides ${first}`, () => {
      assert.equal(cx(first, second), second);
    });
  }
});

describe("buttonClass", () => {
  test("is a secondary, medium button by default", () => {
    assert.equal(buttonClass(), buttonClass({ variant: "secondary", size: "md" }));
    assert.equal(buttonClass({}), buttonClass());
  });

  test("every variant and size gives a different look", () => {
    const looks = (["primary", "secondary", "ghost", "danger", "soft"] as const).flatMap((variant) => (["sm", "md", "lg"] as const).map((size) => buttonClass({ variant, size })));
    assert.equal(new Set(looks).size, 15);
  });

  test("sizes differ in minimum height: 9, the tap target, 12", () => {
    const minHeight = (size: "sm" | "md" | "lg") => classes(buttonClass({ size })).filter((c) => c.startsWith("min-h-"));
    assert.deepEqual([minHeight("sm"), minHeight("md"), minHeight("lg")], [["min-h-9"], ["min-h-tap"], ["min-h-12"]]);
  });

  test("a custom class is added after the built-in ones", () => {
    assert.equal(buttonClass({ className: "w-full" }), `${buttonClass()} w-full`);
  });

  test("a custom class overrides the built-in class for the same property", () => {
    const result = classes(buttonClass({ size: "sm", className: "min-h-12 rounded-full" }));
    assert.deepEqual(
      result.filter((c) => c.startsWith("min-h-") || c.startsWith("rounded-")),
      ["min-h-12", "rounded-full"],
    );
    assert.deepEqual(
      classes(buttonClass({ size: "sm" })).filter((c) => !result.includes(c)),
      ["rounded-control", "min-h-9"],
    );
  });
});

describe("iconButtonClass", () => {
  test("is a square tap target by default", () => {
    assert.ok(classes(iconButtonClass()).includes("size-tap"));
    assert.equal(iconButtonClass(undefined), iconButtonClass());
  });

  test("a custom size and colour replace the default ones", () => {
    const result = classes(iconButtonClass("size-9 text-danger"));
    assert.deepEqual(result.slice(-2), ["size-9", "text-danger"]);
    assert.deepEqual(
      classes(iconButtonClass()).filter((c) => !result.includes(c)),
      ["size-tap", "text-muted"],
    );
  });
});

describe("appendText", () => {
  const cases: [rule: string, prev: string, addition: string, result: string][] = [
    ["starts an empty field with a capital letter", "", "kup olej", "Kup olej"],
    ["capitalises Polish letters too", "", "żniwa od jutra", "Żniwa od jutra"],
    ["trims what was dictated", "", "  kup olej  ", "Kup olej"],
    ["treats a field with only white space as empty", "  \n", "kup olej", "Kup olej"],
    ["joins onto existing text with a space", "Kup olej.", "i filtr", "Kup olej. i filtr"],
    ["does not capitalise what it appends", "Kup", "olej", "Kup olej"],
    ["does not add a second space after a trailing space", "Kup olej. ", "i filtr", "Kup olej. i filtr"],
    ["continues directly on a new line", "Kup olej.\n", "i filtr", "Kup olej.\ni filtr"],
    ["trims the addition before appending", "Kup", "  olej \n", "Kup olej"],
    ["keeps the text when nothing was dictated", "Kup olej.", "", "Kup olej."],
    ["keeps the text when only white space was dictated", "Kup olej. ", "   ", "Kup olej. "],
    ["keeps an empty field empty when nothing was dictated", "", "", ""],
  ];
  for (const [rule, prev, addition, result] of cases) {
    test(rule, () => {
      assert.equal(appendText(prev, addition), result);
    });
  }
});
