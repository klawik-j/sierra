# Sign-up, sign-in and profile

Accounts are global: one user (e-mail and password) can belong to several farms. This file covers creating an account, the session, and the user's own profile. Membership of a farm is in [team-and-roles.md](team-and-roles.md).

## Code

Feature folder: `auth`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/auth/` | `schemas.ts` (`registerInput`, `loginInput`, `profileInput`, `passwordInput`), `types.ts` (`UserDto`, `MeDto`), `contract.ts` |
| `apps/api/src/features/auth/` | `routes.ts` (register, login, logout, `/api/me`, own password), `users.ts` (`createUser()`) |
| `apps/api/src/core/session.ts` | Password hashing, session cookie, `userFromRequest()` |
| `apps/api/src/app.ts` | The hook that requires a session and the CSRF header |
| `apps/web/src/features/auth/` | `AuthPages.tsx` (`LoginPage`, `RegisterPage`, `AuthShell`, `useAuthAction()`), `logout.ts` |
| `apps/web/src/features/settings/ProfilePanels.tsx` | Profile, appearance and password panels |
| `apps/web/src/App.tsx` | `Authed`: redirect to `/login`, loading and error screens |
| `apps/web/src/core/org.tsx` | `useMe()` |

## Data

- `users`: `email` (unique, stored lower-case), `name`, `phone`, `passwordHash`, `locale` (`pl` or `en`).
- `sessions`: `id` is the cookie value, `userId`, `expiresAt`.

## API

| Method and path | Notes |
|---|---|
| `GET /api/auth/config` | `{ allowSignup }`; public |
| `POST /api/auth/register` | Creates the user, a farm with the user as owner, and default ticket categories in the user's language. 409 `email_taken`, 403 `signup_disabled` |
| `POST /api/auth/login` | 401 `invalid_credentials` |
| `POST /api/auth/logout` | Deletes the session row and clears the cookie |
| `GET /api/me` | `MeDto`: the user and their active memberships, oldest first |
| `PATCH /api/me` | `profileInput`: `name`, `phone`, `locale`. Not partial: all three are parsed every time |
| `POST /api/me/password` | Needs the current password (400 `wrong_password`); signs out every other session |

## Rules

- Passwords are hashed with scrypt and stored as `salt:hash`. Minimum length 8.
- The session cookie is `sierra_session`: HTTP-only, `SameSite=Lax`, `Secure` when `NODE_ENV=production`, valid 90 days. Expired rows are ignored on lookup; nothing deletes them.
- Register, login, own password change and invitation acceptance are rate-limited per IP (`AUTH_RATE_LIMIT` per minute, default 20). Tests raise the limit through that variable.
- `ALLOW_SIGNUP=false` blocks both `POST /api/auth/register` and `POST /api/orgs`. Joining through an invitation still works.
- Login does not reveal whether the e-mail exists: the same error covers both cases.

## Web

- `Authed` in `App.tsx` calls `useMe()`. A 401 redirects to `/login?next=<path>`; `LoginPage` only follows a `next` that passes `safeNext()`.
- After login or registration `useAuthAction` clears the whole query cache and navigates.
- The profile language is applied on every device: `Authed` calls `setLocale(user.locale)` when the profile loads. Before sign-in the language comes from `localStorage` or the browser.
- `LoginPage` shows the link to `/register` only when `GET /api/auth/config` reports that sign-up is open. `RegisterPage` sends the current UI language as `locale`.
- Theme is a device setting (`localStorage`), not part of the profile: see [../platform/web-app-shell.md](../platform/web-app-shell.md).

## Tests

`apps/api/test/auth.test.ts` (registration, the sign-up switch, sessions and logout, profile, password) and `apps/api/test/rate-limit.test.ts`. Input rules: `packages/shared/test/auth-schemas.test.ts`. In the browser: `e2e/auth.spec.ts`, and language, theme and password in `e2e/settings.spec.ts`.

## Not built

Sign in with Google, password reset by e-mail, username and PIN accounts, e-mail verification, deleting an account. A manager can set a temporary password for a member instead (see [team-and-roles.md](team-and-roles.md)).
