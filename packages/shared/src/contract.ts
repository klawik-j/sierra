import type { Locale } from "./enums";
import type {
  AbsenceInput,
  AcceptInviteInput,
  AssetContactInput,
  AssetInput,
  CategoryInput,
  ChecklistItemInput,
  ChecklistItemUpdate,
  CommentInput,
  ContactInput,
  FileUpdateInput,
  InvitationInput,
  LoginInput,
  MemberCreateInput,
  MemberPasswordInput,
  MemberUpdateInput,
  MeterReadingInput,
  NoteInput,
  OrgCreateInput,
  OrgInput,
  PasswordInput,
  ProfileInput,
  RegisterInput,
  TicketCreateInput,
  TicketInput,
  TimeLogInput,
  WorkDayInput,
} from "./schemas";
import type {
  AbsenceResultDto,
  ActivityDto,
  AssetDetailDto,
  AssetDto,
  BootstrapDto,
  ContactDto,
  FileDto,
  InvitationDto,
  InvitationInfoDto,
  MeDto,
  NoteDto,
  NotificationDto,
  TicketDetailDto,
  TicketDto,
  WorkTimeDto,
} from "./types";

/**
 * The API contract: every JSON endpoint, keyed "METHOD /path/:param".
 *
 *   body   what the client sends (POST, PATCH, PUT); the server still parses it with the zod schema
 *   query  query-string values (GET, DELETE)
 *   res    what the server answers
 *
 * The API registers its handlers from these keys and the web app calls them through these keys,
 * so a path, a field or an answer that changes on one side fails `npm run typecheck` on the other.
 */

export interface OkDto {
  ok: true;
}
export interface IdDto {
  id: string;
}
/** A ticket that was just created. */
export interface TicketRefDto {
  id: string;
  key: string;
}

/** Endpoints outside a farm. Paths are complete. */
export interface RootRoutes {
  "GET /api/health": { res: { ok: true; db: string; storage: string } };
  "GET /api/auth/config": { res: { allowSignup: boolean } };
  "POST /api/auth/register": { body: RegisterInput & { locale?: Locale }; res: OkDto };
  "POST /api/auth/login": { body: LoginInput; res: OkDto };
  "POST /api/auth/logout": { res: OkDto };
  "GET /api/me": { res: MeDto };
  "PATCH /api/me": { body: ProfileInput; res: OkDto };
  "POST /api/me/password": { body: PasswordInput; res: OkDto };
  "POST /api/orgs": { body: OrgCreateInput; res: IdDto };
  "PATCH /api/o/:orgId": { body: Partial<OrgInput>; res: OkDto };
  "GET /api/invitations/:token": { res: InvitationInfoDto };
  /** Signed in: no body needed. Not signed in: the new account. */
  "POST /api/invitations/:token/accept": { body: AcceptInviteInput | Record<string, never>; res: { orgId: string } };
}

/** Endpoints of one farm. Paths are relative to `/api/o/:orgId`. */
export interface OrgRoutes {
  "GET /bootstrap": { res: BootstrapDto };

  "POST /categories": { body: CategoryInput; res: IdDto };
  "PATCH /categories/:id": { body: CategoryInput; res: OkDto };
  "DELETE /categories/:id": { res: OkDto };

  "POST /members": { body: MemberCreateInput; res: { userId: string } };
  "PATCH /members/:id": { body: Partial<MemberUpdateInput>; res: OkDto };
  "POST /members/:id/password": { body: MemberPasswordInput; res: OkDto };
  "GET /invitations": { res: InvitationDto[] };
  "POST /invitations": { body: InvitationInput; res: { id: string; token: string } };
  "DELETE /invitations/:id": { res: OkDto };

  "GET /notifications": { res: NotificationDto[] };
  /** One notification, or all of them when `id` is left out. */
  "POST /notifications/read": { body: { id?: string }; res: OkDto };
  "GET /activity": { query: { limit?: number; assetId?: string }; res: ActivityDto[] };

  "GET /tickets": { res: TicketDto[] };
  "GET /tickets/:id": { res: TicketDetailDto };
  "POST /tickets": { body: TicketCreateInput; res: TicketRefDto };
  "PATCH /tickets/:id": { body: Partial<TicketInput>; res: OkDto };
  "DELETE /tickets/:id": { res: OkDto };
  "POST /tickets/:id/comments": { body: CommentInput; res: IdDto };
  "DELETE /tickets/:id/comments/:subId": { res: OkDto };
  "POST /tickets/:id/checklist": { body: ChecklistItemInput; res: IdDto };
  "PATCH /tickets/:id/checklist/:subId": { body: Partial<ChecklistItemUpdate>; res: OkDto };
  "DELETE /tickets/:id/checklist/:subId": { res: OkDto };
  "POST /tickets/:id/time": { body: TimeLogInput; res: IdDto };
  "DELETE /tickets/:id/time/:subId": { res: OkDto };

  "GET /assets": { res: AssetDto[] };
  "GET /assets/:id": { res: AssetDetailDto };
  "POST /assets": { body: AssetInput; res: IdDto };
  "PATCH /assets/:id": { body: Partial<Omit<AssetInput, "kind">>; res: OkDto };
  "DELETE /assets/:id": { res: OkDto };
  "POST /assets/:id/cover": { body: { fileId: string }; res: OkDto };
  "POST /assets/:id/readings": { body: MeterReadingInput; res: IdDto };
  "DELETE /assets/:id/readings/:readingId": { res: OkDto };
  "PUT /assets/:id/contacts/:contactId": { body: Omit<AssetContactInput, "contactId">; res: OkDto };
  "DELETE /assets/:id/contacts/:contactId": { res: OkDto };

  "GET /contacts": { res: ContactDto[] };
  "POST /contacts": { body: ContactInput; res: IdDto };
  "PATCH /contacts/:id": { body: Partial<ContactInput>; res: OkDto };
  "DELETE /contacts/:id": { res: OkDto };

  "GET /notes": { res: NoteDto[] };
  "POST /notes": { body: NoteInput; res: IdDto };
  "PATCH /notes/:id": { body: Partial<NoteInput>; res: OkDto };
  "DELETE /notes/:id": { res: OkDto };
  "POST /notes/:id/convert": { res: TicketRefDto };

  "GET /worktime": { query: { from: string; to: string; userId?: string }; res: WorkTimeDto };
  "PUT /worktime/:userId/:date": { body: WorkDayInput; res: OkDto };
  "DELETE /worktime/:userId/:date": { res: OkDto };
  "POST /absences": { body: AbsenceInput; res: AbsenceResultDto };
  "DELETE /absences": { query: { userId: string; from: string; to: string }; res: { removed: number } };

  /** `multipart/form-data`: text fields `ownerType`, `ownerId`, `tag`, `caption`, then one `file` part. */
  "POST /files": { res: FileDto };
  "PATCH /files/:id": { body: Partial<FileUpdateInput>; res: OkDto };
  "DELETE /files/:id": { res: OkDto };
}

// ---- Types derived from a route table ------------------------------------------------------------

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/** `{ id: string; subId: string }` for "/tickets/:id/time/:subId"; `{}` for a path without parameters. */
export type PathParams<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? { [K in Name | keyof PathParams<`/${Rest}`>]: string }
  : P extends `${string}:${infer Name}`
    ? { [K in Name]: string }
    : {};

/** Paths a route table has for one method. */
export type PathsOf<R, M extends HttpMethod> = keyof R extends infer K ? (K extends `${M} ${infer P}` ? P : never) : never;
export type RouteOf<R, M extends HttpMethod, P extends string> = R[`${M} ${P}` & keyof R];
export type ResOf<Route> = Route extends { res: infer T } ? T : never;
export type BodyOf<Route> = Route extends { body: infer T } ? T : undefined;
export type QueryOf<Route> = Route extends { query: infer T } ? T : {};

type Optional<T, Label extends "body" | "query"> = Label extends "body" ? ({} extends T ? [body?: T] : [body: T]) : {} extends T ? [query?: T] : [query: T];
/**
 * What a call passes after the path: the path parameters if the path has any, then the body or the query if the route
 * has one. `post("/tickets/:id/comments", { id }, { body: "…" })`, `get("/tickets")`, `del("/absences", { userId, from, to })`.
 */
export type RouteArgs<Route, P extends string> = [
  ...(keyof PathParams<P> extends never ? [] : [params: PathParams<P>]),
  ...(Route extends { body: infer B } ? Optional<B, "body"> : Route extends { query: infer Q } ? Optional<Q, "query"> : []),
];

/**
 * Turns a call into a request: fills the path parameters in, appends the query (GET, DELETE) and hands back the body (other methods).
 * `resolveRoute("DELETE", "/absences", [{ userId: "u1", from: "2026-01-01", to: "2026-01-05" }])` gives
 * `{ url: "/absences?userId=u1&from=2026-01-01&to=2026-01-05", body: undefined }`.
 */
export function resolveRoute(method: HttpMethod, path: string, args: readonly unknown[]): { url: string; body: unknown } {
  const rest = [...args];
  let url = path;
  if (path.includes(":")) {
    const params = (rest.shift() ?? {}) as Record<string, string>;
    url = path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
      const value = params[name];
      if (value === undefined || value === "") throw new Error(`Missing path parameter "${name}" for ${method} ${path}`);
      return encodeURIComponent(value);
    });
  }
  const payload = rest.shift();
  if (method !== "GET" && method !== "DELETE") return { url, body: payload };
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries((payload ?? {}) as Record<string, unknown>)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return { url: qs ? `${url}?${qs}` : url, body: undefined };
}
