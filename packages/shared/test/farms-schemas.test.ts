import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { orgCreateInput, orgInput, orgSettingsInput } from "../src/features/farms/schemas";
import { chars, issues, parsed } from "./helpers";

describe("organisation inputs", () => {
  const settings = { employeesSeeAllTickets: true, employeesCreateTickets: false };

  test("org upper-cases the ticket prefix and normalises optional text to null", () => {
    assert.deepEqual(parsed(orgInput, { name: " Alpha ", ticketPrefix: " alp ", address: "", settings }), { name: "Alpha", ticketPrefix: "ALP", address: null, phone: null, settings });
  });

  test("ticket prefix is 2 to 5 letters", () => {
    const withPrefix = (ticketPrefix: string) => issues(orgInput, { name: "Alpha", ticketPrefix, settings });
    for (const ok of ["AB", "abcde", "Farm"]) assert.deepEqual(withPrefix(ok), [], ok);
    for (const bad of ["", "A", "ABCDEF", "AB1", "A-B", "A B", "ŁÓD"]) assert.deepEqual(withPrefix(bad), ["ticketPrefix:invalid_format"], bad);
  });

  test("org requires both settings flags as booleans", () => {
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP" }), ["settings:invalid_type"]);
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP", settings: { employeesSeeAllTickets: true } }), ["settings.employeesCreateTickets:invalid_type"]);
    assert.deepEqual(issues(orgSettingsInput, { employeesSeeAllTickets: "yes", employeesCreateTickets: 1 }), ["employeesSeeAllTickets:invalid_type", "employeesCreateTickets:invalid_type"]);
  });

  test("org limits the address to 300 and the phone to 40 characters", () => {
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP", settings, address: chars(300), phone: chars(40) }), []);
    assert.deepEqual(issues(orgInput, { name: "Alpha", ticketPrefix: "ALP", settings, address: chars(301), phone: chars(41) }), ["address:too_big", "phone:too_big"]);
  });

  test("a new farm only needs a name", () => {
    assert.deepEqual(parsed(orgCreateInput, { name: " Beta " }), { name: "Beta" });
    assert.deepEqual(issues(orgCreateInput, { name: " " }), ["name:too_small"]);
    assert.deepEqual(issues(orgCreateInput, {}), ["name:invalid_type"]);
  });
});
