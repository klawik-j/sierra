# Team, roles and invitations

Who belongs to a farm, what each role may do, and how people join. Roles are per farm: the same user can be an owner on one farm and an employee on another.

## Code

Feature folder: `team`. The roles and `can()` are core, because every feature asks them.

| Where | Holds |
|---|---|
| `packages/shared/src/core/` | `permissions.ts` (`capabilities`, `can()`), `enums.ts` (`roles`) |
| `packages/shared/src/features/team/` | `rules.ts` (`manageableRoles()`), `schemas.ts` (`memberCreateInput`, `memberUpdateInput`, `memberPasswordInput`, `invitationInput`, `acceptInviteInput`), `types.ts` (`MemberDto`, `InvitationDto`, `InvitationInfoDto`), `contract.ts` |
| `apps/api/src/features/team/` | `routes.ts` (members, invitations), `members.ts` (`listMembers()`, `activeMemberIds()`) |
| `apps/web/src/features/team/` | `TeamPage.tsx` (member list), `MemberDialogs.tsx` (add member, manage member), `Invitations.tsx` (invite, share the link), `InvitePage.tsx` (`/invite/:token`), `RoleBadge.tsx`, `queries.ts` (`useInvitations()`) |

## Roles and capabilities

`can(role, capability, settings)` is the only place that maps roles to permissions.

| Capability | Owner | Admin | Employee |
|---|:-:|:-:|:-:|
| `org.manage` | yes | | |
| `members.manage`, `assets.manage`, `categories.manage`, `contacts.manage` | yes | yes | |
| `tickets.editAny`, `tickets.assign`, `tickets.delete` | yes | yes | |
| `worktime.manage` | yes | yes | |
| `fieldwork.manage` (crops, product list, anyone's treatments and yields) | yes | yes | |
| `economics.manage` (purchases, prices, costs, revenues, the economics report) | yes | yes | |
| `tickets.create` | yes | yes | farm setting `employeesCreateTickets` |
| `tickets.viewAll` | yes | yes | farm setting `employeesSeeAllTickets` |
| `notes.viewShared` | yes | yes | yes |
| `fieldwork.record` (treatments, yields, adding a missing product) | yes | yes | yes |

An admin gets every capability except `org.manage`, so a new capability is granted to admins automatically. To give it to employees, add a `case` in `can()`.

`manageableRoles(actorRole)`: an owner may grant or change `owner`, `admin`, `employee`; an admin may grant or change `admin`, `employee`; an employee none.

## Data

- `memberships`: primary key (`orgId`, `userId`), `role`, `active`.
- `invitations`: `token` (unique, the secret), `email` (optional, informational), `role`, `invitedBy`, `expiresAt` (14 days), `acceptedAt`.

## API

All under `/api/o/:orgId` and requiring `members.manage`, except the two public invitation endpoints.

| Method and path | Notes |
|---|---|
| `POST /members` | Creates an account with a password chosen by the manager and adds it to the farm. If the e-mail already has an account, that account is added and its name and password are left alone. 409 `already_member` |
| `PATCH /members/:id` | `role`, `active`. 400 `last_owner` when it would leave the farm without an active owner |
| `POST /members/:id/password` | Sets a temporary password and signs the member out everywhere. 409 `multi_farm_account` when the account belongs to another farm too; not allowed on oneself |
| `GET /invitations`, `POST /invitations`, `DELETE /invitations/:id` | Open invitations; create returns `{ id, token }` |
| `GET /api/invitations/:token` | Public. `InvitationInfoDto`; 404 `invite_invalid` when used or expired |
| `POST /api/invitations/:token/accept` | Public, rate-limited. Signed in: the current user joins. Not signed in: body `acceptInviteInput` creates the account and a session; 409 `email_taken` if the e-mail has an account |

## Rules

- A manager can only act on a member whose current role is in `manageableRoles(theirRole)`, and can only grant roles from that list. An admin can therefore neither change an owner nor make one.
- Removing someone sets `active: false`. The row stays, so tickets, history and working hours keep the person's name. An inactive member loses access on the next request and cannot be newly assigned to tickets; existing assignments are not removed.
- Accepting an invitation as a former member re-activates the old membership and keeps its old role; the invitation's role only applies to a new membership.
- An invitation works once. No e-mail is sent: the manager copies or shares the link, which the web app builds as `<origin>/invite/<token>`.
- `GET /bootstrap` returns all members, including inactive ones, with e-mail and phone, to every member of the farm.

## Web

- `/team` is visible to everyone: names, roles, tap-to-call and e-mail. Managers also see Invite, Add member, the open invitations, and a Manage button on members they are allowed to change.
- `useOrg().members` includes inactive members (needed to show names in history); use `activeMembers` for pickers.
- `InvitePage` stores the joined farm in `localStorage` key `sierra.org` so it opens after sign-in.

## Tests

`apps/api/test/team.test.ts` (what each role may do, joining by invitation), `apps/api/test/team-members.test.ts`, `apps/api/test/team-invitations.test.ts`. The capability table itself: `packages/shared/test/permissions.test.ts`; input rules: `packages/shared/test/team-schemas.test.ts`. In the browser: `e2e/team.spec.ts`.

## Not built

Guest or contractor role, custom roles per farm, invitation e-mails.
