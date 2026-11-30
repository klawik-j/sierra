import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { noteInput } from "../src/features/notes/schemas";
import { chars, issues, parsed } from "./helpers";

describe("noteInput", () => {
  test("an empty note is private, unlinked and has an empty body", () => {
    assert.deepEqual(parsed(noteInput, {}), { title: null, body: "", shared: false, ticketId: null, assetId: null, contactId: null });
  });

  test("keeps links and trims text", () => {
    assert.deepEqual(parsed(noteInput, { title: " Seeds ", body: "  order by Friday \n", shared: true, ticketId: "t1", assetId: "a1", contactId: "c1" }), { title: "Seeds", body: "order by Friday", shared: true, ticketId: "t1", assetId: "a1", contactId: "c1" });
    assert.deepEqual(parsed(noteInput, { title: "", ticketId: null }), { title: null, body: "", shared: false, ticketId: null, assetId: null, contactId: null });
  });

  test("limits the title to 200 and the body to 20 000 characters", () => {
    assert.deepEqual(issues(noteInput, { title: chars(200), body: chars(20000) }), []);
    assert.deepEqual(issues(noteInput, { title: chars(201), body: chars(20001) }), ["title:too_big", "body:too_big"]);
  });
});
