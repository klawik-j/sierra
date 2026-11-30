import type { Role } from "../../core/enums";

/** Roles a member with `actorRole` is allowed to grant, change or remove. */
export function manageableRoles(actorRole: Role): readonly Role[] {
  if (actorRole === "owner") return ["owner", "admin", "employee"];
  if (actorRole === "admin") return ["admin", "employee"];
  return [];
}
