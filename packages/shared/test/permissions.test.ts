import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { roles, type Role } from "../src/core/enums";
import { can, capabilities, defaultOrgSettings, type Actor, type Capability, type OrgSettings } from "../src/core/permissions";
import { canEditWorkDay, workDayWindowStart } from "../src/features/worktime/rules";
import { manageableRoles } from "../src/features/team/rules";
import { canEditTicket, canViewTicket, canWorkOnTicket, type TicketAccessInfo } from "../src/features/tickets/rules";

const settingsCombos: OrgSettings[] = [
  { employeesSeeAllTickets: true, employeesCreateTickets: true },
  { employeesSeeAllTickets: true, employeesCreateTickets: false },
  { employeesSeeAllTickets: false, employeesCreateTickets: true },
  { employeesSeeAllTickets: false, employeesCreateTickets: false },
];
const describeSettings = (s: OrgSettings) => `seeAll=${s.employeesSeeAllTickets}, create=${s.employeesCreateTickets}`;

const actor = (role: Role, employeesSeeAllTickets = true, userId = "me"): Actor => ({ userId, role, settings: { employeesSeeAllTickets, employeesCreateTickets: true } });

describe("can", () => {
  test("the owner can do everything, whatever the farm settings", () => {
    for (const settings of settingsCombos) for (const capability of capabilities) assert.equal(can("owner", capability, settings), true, `${capability} (${describeSettings(settings)})`);
  });

  test("an admin can do everything except manage the organisation, whatever the farm settings", () => {
    for (const settings of settingsCombos) for (const capability of capabilities) assert.equal(can("admin", capability, settings), capability !== "org.manage", `${capability} (${describeSettings(settings)})`);
  });

  test("an employee only reads shared notes and records field work, plus what the farm settings allow", () => {
    for (const settings of settingsCombos) {
      const expected: Record<Capability, boolean> = {
        "org.manage": false,
        "members.manage": false,
        "assets.manage": false,
        "categories.manage": false,
        "contacts.manage": false,
        "tickets.create": settings.employeesCreateTickets,
        "tickets.viewAll": settings.employeesSeeAllTickets,
        "tickets.editAny": false,
        "tickets.assign": false,
        "tickets.delete": false,
        "notes.viewShared": true,
        "worktime.manage": false,
        "fieldwork.record": true,
        "fieldwork.manage": false,
        "fieldwork.plan": false,
        "economics.manage": false,
      };
      for (const capability of capabilities) assert.equal(can("employee", capability, settings), expected[capability], `${capability} (${describeSettings(settings)})`);
    }
  });

  test("without explicit settings employees may create and see all tickets", () => {
    assert.deepEqual(defaultOrgSettings, { employeesSeeAllTickets: true, employeesCreateTickets: true });
    assert.equal(can("employee", "tickets.create"), true);
    assert.equal(can("employee", "tickets.viewAll"), true);
    assert.equal(can("employee", "tickets.editAny"), false);
  });
});

describe("ticket access", () => {
  const reported: TicketAccessInfo = { reporterId: "me", assigneeIds: ["other"] };
  const assigned: TicketAccessInfo = { reporterId: "other", assigneeIds: ["someone", "me"] };
  const unrelated: TicketAccessInfo = { reporterId: "other", assigneeIds: ["someone"] };
  const orphan: TicketAccessInfo = { reporterId: null, assigneeIds: [] };

  const cases: [role: Role, employeesSeeAll: boolean, what: string, ticket: TicketAccessInfo, view: boolean, work: boolean, edit: boolean][] = [
    ["employee", true, "reported by them", reported, true, true, true],
    ["employee", true, "assigned to them", assigned, true, true, false],
    ["employee", true, "of other people", unrelated, true, false, false],
    ["employee", true, "without reporter and assignees", orphan, true, false, false],
    ["employee", false, "reported by them", reported, true, true, true],
    ["employee", false, "assigned to them", assigned, true, true, false],
    ["employee", false, "of other people", unrelated, false, false, false],
    ["employee", false, "without reporter and assignees", orphan, false, false, false],
    ["admin", false, "of other people", unrelated, true, true, true],
    ["admin", false, "without reporter and assignees", orphan, true, true, true],
    ["owner", false, "of other people", unrelated, true, true, true],
    ["owner", false, "without reporter and assignees", orphan, true, true, true],
  ];

  for (const [role, seeAll, what, ticket, view, work, edit] of cases) {
    const verbs = [view && "view", work && "work on", edit && "edit"].filter(Boolean).join(", ") || "do nothing with";
    test(`${role} (employees see all: ${seeAll}) can ${verbs} a ticket ${what}`, () => {
      const a = actor(role, seeAll);
      assert.deepEqual({ view: canViewTicket(a, ticket), work: canWorkOnTicket(a, ticket), edit: canEditTicket(a, ticket) }, { view, work, edit });
    });
  }
});

describe("manageableRoles", () => {
  const expected: Record<Role, Role[]> = { owner: ["owner", "admin", "employee"], admin: ["admin", "employee"], employee: [] };

  for (const role of roles) {
    test(`${role} may manage: ${expected[role].join(", ") || "nobody"}`, () => {
      assert.deepEqual(manageableRoles(role), expected[role]);
    });
  }
});

describe("workDayWindowStart", () => {
  const cases: [today: string, start: string][] = [
    ["2026-07-15", "2026-06-01"],
    ["2026-07-01", "2026-06-01"],
    ["2026-07-31", "2026-06-01"],
    ["2026-12-31", "2026-11-01"],
    ["2026-01-01", "2025-12-01"],
    ["2026-01-31", "2025-12-01"],
    ["2026-02-01", "2026-01-01"],
    ["2026-03-31", "2026-02-01"],
    ["2024-03-31", "2024-02-01"],
    ["2024-02-29", "2024-01-01"],
    ["2024-03-01", "2024-02-01"],
  ];

  for (const [today, start] of cases) {
    test(`on ${today} the window opens on ${start}`, () => {
      assert.equal(workDayWindowStart(today), start);
    });
  }
});

describe("canEditWorkDay", () => {
  const today = "2026-03-15";
  const employee = actor("employee");

  test("an employee edits their own days from the 1st of the previous month onwards", () => {
    assert.equal(canEditWorkDay(employee, "me", "2026-02-01", today), true);
    assert.equal(canEditWorkDay(employee, "me", "2026-02-28", today), true);
    assert.equal(canEditWorkDay(employee, "me", today, today), true);
  });

  test("an employee cannot edit their own days before the window", () => {
    assert.equal(canEditWorkDay(employee, "me", "2026-01-31", today), false);
    assert.equal(canEditWorkDay(employee, "me", "2025-03-15", today), false);
  });

  test("an employee may plan their own leave in the future", () => {
    assert.equal(canEditWorkDay(employee, "me", "2026-03-16", today), true);
    assert.equal(canEditWorkDay(employee, "me", "2027-01-04", today), true);
  });

  test("in January the window reaches back to 1 December of the previous year", () => {
    assert.equal(canEditWorkDay(employee, "me", "2025-12-01", "2026-01-20"), true);
    assert.equal(canEditWorkDay(employee, "me", "2025-11-30", "2026-01-20"), false);
  });

  test("an employee cannot edit somebody else's days, even inside the window", () => {
    assert.equal(canEditWorkDay(employee, "other", today, today), false);
    assert.equal(canEditWorkDay(employee, "other", "2026-02-01", today), false);
  });

  for (const role of ["owner", "admin"] as const) {
    test(`${role} edits any day of any member`, () => {
      const manager = actor(role);
      assert.equal(canEditWorkDay(manager, "me", "2020-01-01", today), true);
      assert.equal(canEditWorkDay(manager, "other", "2020-01-01", today), true);
      assert.equal(canEditWorkDay(manager, "other", "2026-01-31", today), true);
      assert.equal(canEditWorkDay(manager, "other", "2027-01-04", today), true);
    });
  }
});
