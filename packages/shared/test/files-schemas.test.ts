import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fileTags } from "../src/features/files/enums";
import { fileUpdateInput } from "../src/features/files/schemas";
import { chars, issues, parsed } from "./helpers";

describe("fileUpdateInput", () => {
  test("accepts every file tag with an optional caption up to 300 characters", () => {
    for (const tag of fileTags) assert.deepEqual(parsed(fileUpdateInput, { tag }), { tag, caption: null });
    assert.deepEqual(parsed(fileUpdateInput, { tag: "before", caption: " Left side " }), { tag: "before", caption: "Left side" });
    assert.deepEqual(issues(fileUpdateInput, { tag: "before", caption: chars(301) }), ["caption:too_big"]);
  });

  test("rejects a missing or unknown tag", () => {
    assert.deepEqual(issues(fileUpdateInput, { tag: "cover" }), ["tag:invalid_value"]);
    assert.deepEqual(issues(fileUpdateInput, { caption: "x" }), ["tag:invalid_value"]);
  });
});
