import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { locales } from "../src/core/enums";
import { loginInput, passwordInput, profileInput, registerInput } from "../src/features/auth/schemas";
import { chars, issues, parsed } from "./helpers";

describe("account inputs", () => {
  const register = { email: "olga@example.com", password: "password1", name: "Olga", orgName: "Alpha Farm" };

  test("register trims text and lower-cases the e-mail", () => {
    assert.deepEqual(parsed(registerInput, { email: "  Olga@Example.COM ", password: "password1", name: "  Olga ", orgName: " Alpha Farm " }), register);
  });

  test("register requires every field", () => {
    assert.deepEqual(issues(registerInput, {}), ["email:invalid_type", "password:invalid_type", "name:invalid_type", "orgName:invalid_type"]);
  });

  test("register rejects a malformed e-mail, a short password and blank names", () => {
    assert.deepEqual(issues(registerInput, { email: "olga.example.com", password: "1234567", name: "   ", orgName: "" }), ["email:invalid_format", "password:too_small", "name:too_small", "orgName:too_small"]);
  });

  test("passwords are 8 to 200 characters and are not trimmed", () => {
    assert.equal(parsed(registerInput, { ...register, password: "  1234  " }).password, "  1234  ");
    assert.deepEqual(issues(registerInput, { ...register, password: chars(200) }), []);
    assert.deepEqual(issues(registerInput, { ...register, password: chars(201) }), ["password:too_big"]);
  });

  test("names are at most 120 characters after trimming", () => {
    assert.equal(parsed(registerInput, { ...register, name: ` ${chars(120)} ` }).name, chars(120));
    assert.deepEqual(issues(registerInput, { ...register, name: chars(121), orgName: chars(121) }), ["name:too_big", "orgName:too_big"]);
  });

  test("e-mails are at most 200 characters", () => {
    const domain = `@${chars(60)}.pl`;
    assert.deepEqual(issues(loginInput, { email: chars(200 - domain.length) + domain, password: "x" }), []);
    assert.deepEqual(issues(loginInput, { email: chars(201 - domain.length) + domain, password: "x" }), ["email:too_big"]);
  });

  test("login accepts any non-empty password, so old short passwords still work", () => {
    assert.deepEqual(parsed(loginInput, { email: " Olga@Example.com", password: "x" }), { email: "olga@example.com", password: "x" });
    assert.deepEqual(issues(loginInput, { email: "olga@example.com", password: "" }), ["password:too_small"]);
    assert.deepEqual(issues(loginInput, { email: "olga@example.com", password: chars(201) }), ["password:too_big"]);
  });

  test("profile normalises a missing or empty phone to null", () => {
    assert.deepEqual(parsed(profileInput, { name: " Olga ", phone: "", locale: "pl" }), { name: "Olga", phone: null, locale: "pl" });
    assert.deepEqual(parsed(profileInput, { name: "Olga", locale: "en" }), { name: "Olga", phone: null, locale: "en" });
    assert.deepEqual(parsed(profileInput, { name: "Olga", phone: " 601 234 567 ", locale: "en" }), { name: "Olga", phone: "601 234 567", locale: "en" });
  });

  test("profile accepts only supported locales and phones up to 40 characters", () => {
    for (const locale of locales) assert.deepEqual(issues(profileInput, { name: "Olga", locale }), []);
    assert.deepEqual(issues(profileInput, { name: "Olga", locale: "de" }), ["locale:invalid_value"]);
    assert.deepEqual(issues(profileInput, { name: "Olga", phone: chars(40), locale: "pl" }), []);
    assert.deepEqual(issues(profileInput, { name: "Olga", phone: chars(41), locale: "pl" }), ["phone:too_big"]);
  });

  test("password change needs the current password and a new one of at least 8 characters", () => {
    assert.deepEqual(parsed(passwordInput, { current: "x", next: "12345678" }), { current: "x", next: "12345678" });
    assert.deepEqual(issues(passwordInput, { current: "", next: "1234567" }), ["current:too_small", "next:too_small"]);
  });
});
