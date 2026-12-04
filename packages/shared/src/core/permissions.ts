import type { Role } from "./enums";

/**
 * Permissions are named capabilities mapped to roles. Routes and UI ask `can(...)`,
 * never compare roles directly, so per-tenant custom roles can be added later.
 */
export const capabilities = [
  "org.manage",
  "members.manage",
  "assets.manage",
  "categories.manage",
  "contacts.manage",
  "tickets.create",
  "tickets.viewAll",
  "tickets.editAny",
  "tickets.assign",
  "tickets.delete",
  "notes.viewShared",
  "worktime.manage",
  /** Record treatments and yields, and add a missing product while doing so. */
  "fieldwork.record",
  /** Plan crops per field and season, keep the product list, correct anyone's records. */
  "fieldwork.manage",
  /** Plan treatments ahead (on one or many fields) and hand a plan to a worker as a ticket. Marking a plan done is `fieldwork.record`. */
  "fieldwork.plan",
  /** Prices, purchases, costs, revenues and the economics report. Employees see no money at all. */
  "economics.manage",
] as const;
export type Capability = (typeof capabilities)[number];

export interface OrgSettings {
  /** Employees see every ticket (true) or only those they reported / are assigned to (false). */
  employeesSeeAllTickets: boolean;
  /** Employees may report new tickets. */
  employeesCreateTickets: boolean;
}

export const defaultOrgSettings: OrgSettings = {
  employeesSeeAllTickets: true,
  employeesCreateTickets: true,
};

const adminCaps: readonly Capability[] = capabilities.filter((c) => c !== "org.manage");

export function can(role: Role, capability: Capability, settings: OrgSettings = defaultOrgSettings): boolean {
  if (role === "owner") return true;
  if (role === "admin") return adminCaps.includes(capability);
  switch (capability) {
    case "tickets.create":
      return settings.employeesCreateTickets;
    case "tickets.viewAll":
      return settings.employeesSeeAllTickets;
    case "notes.viewShared":
    case "fieldwork.record":
      return true;
    default:
      return false;
  }
}

export interface Actor {
  userId: string;
  role: Role;
  settings: OrgSettings;
}
