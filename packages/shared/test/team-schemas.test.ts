import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { roles } from "../src/core/enums";
import { acceptInviteInput, invitationInput, memberCreateInput, memberPasswordInput, memberUpdateInput } from "../src/features/team/schemas";
import { issues, parsed } from "./helpers";

describe("member inputs", () => {
  const member = { email: "wanda@example.com", name: "Wanda", password: "password1", role: "employee" };

  test("member creation normalises the e-mail and defaults the phone to null", () => {
    assert.deepEqual(parsed(memberCreateInput, { ...member, email: "Wanda@Example.com " }), { ...member, phone: null });
  });

  test("member creation accepts every role and nothing else", () => {
    for (const role of roles) assert.deepEqual(issues(memberCreateInput, { ...member, role }), []);
    assert.deepEqual(issues(memberCreateInput, { ...member, role: "manager" }), ["role:invalid_value"]);
    assert.deepEqual(issues(memberCreateInput, { ...member, role: undefined }), ["role:invalid_value"]);
  });

  test("member passwords are at least 8 characters", () => {
    assert.deepEqual(issues(memberCreateInput, { ...member, password: "1234567" }), ["password:too_small"]);
    assert.deepEqual(issues(memberPasswordInput, { password: "1234567" }), ["password:too_small"]);
    assert.deepEqual(parsed(memberPasswordInput, { password: "12345678" }), { password: "12345678" });
  });

  test("member update requires both the role and the active flag", () => {
    assert.deepEqual(parsed(memberUpdateInput, { role: "admin", active: false }), { role: "admin", active: false });
    assert.deepEqual(issues(memberUpdateInput, { role: "owner" }), ["active:invalid_type"]);
    assert.deepEqual(issues(memberUpdateInput, { active: true, role: "boss" }), ["role:invalid_value"]);
  });

  test("an invitation may be open (no e-mail) or addressed to a normalised e-mail", () => {
    assert.deepEqual(parsed(invitationInput, { role: "employee" }), { role: "employee", email: null });
    assert.deepEqual(parsed(invitationInput, { role: "admin", email: null }), { role: "admin", email: null });
    assert.deepEqual(parsed(invitationInput, { role: "admin", email: " Adam@Example.COM" }), { role: "admin", email: "adam@example.com" });
    assert.deepEqual(issues(invitationInput, { role: "admin", email: "adam" }), ["email:invalid_format"]);
    assert.deepEqual(issues(invitationInput, { email: "adam@example.com" }), ["role:invalid_value"]);
  });

  test("accepting an invitation needs an e-mail, a name and a password of at least 8 characters", () => {
    assert.deepEqual(parsed(acceptInviteInput, { email: "NEW@example.com", name: " New ", password: "password1" }), { email: "new@example.com", name: "New", password: "password1" });
    assert.deepEqual(issues(acceptInviteInput, { email: "", name: "", password: "short" }), ["email:invalid_format", "name:too_small", "password:too_small"]);
  });
});
