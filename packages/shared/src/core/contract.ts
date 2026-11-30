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
