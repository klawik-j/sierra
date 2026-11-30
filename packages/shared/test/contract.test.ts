import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { resolveRoute, type OrgRoutes, type PathParams, type PathsOf, type ResOf, type RouteArgs, type RouteOf, type TicketDto } from "../src/index";

describe("resolveRoute", () => {
  test("a path without parameters stays as it is", () => {
    assert.deepEqual(resolveRoute("GET", "/tickets", []), { url: "/tickets", body: undefined });
  });

  test("path parameters are filled in from the first argument", () => {
    assert.deepEqual(resolveRoute("DELETE", "/tickets/:id/time/:subId", [{ id: "t1", subId: "l9" }]), { url: "/tickets/t1/time/l9", body: undefined });
    assert.deepEqual(resolveRoute("GET", "/api/o/:orgId", [{ orgId: "o1" }]), { url: "/api/o/o1", body: undefined });
  });

  test("a parameter is escaped, so it cannot add a path segment or a query", () => {
    assert.equal(resolveRoute("GET", "/tickets/:id", [{ id: "a/b?c=d" }]).url, "/tickets/a%2Fb%3Fc%3Dd");
  });

  for (const params of [undefined, {}, { id: "" }]) {
    test(`a missing parameter is an error, not a request to a wrong address: ${JSON.stringify(params)}`, () => {
      assert.throws(() => resolveRoute("GET", "/tickets/:id", [params]), /Missing path parameter "id" for GET \/tickets\/:id/);
    });
  }

  for (const method of ["POST", "PATCH", "PUT"] as const) {
    test(`${method} hands the argument after the parameters back as the body`, () => {
      assert.deepEqual(resolveRoute(method, "/tickets/:id/comments", [{ id: "t1" }, { body: "Done" }]), { url: "/tickets/t1/comments", body: { body: "Done" } });
      assert.deepEqual(resolveRoute(method, "/tickets", [{ title: "Fix the gate" }]), { url: "/tickets", body: { title: "Fix the gate" } });
    });

    test(`${method} without a body has none`, () => {
      assert.deepEqual(resolveRoute(method, "/notifications/read", []), { url: "/notifications/read", body: undefined });
      assert.deepEqual(resolveRoute(method, "/notes/:id/convert", [{ id: "n1" }]), { url: "/notes/n1/convert", body: undefined });
    });
  }

  for (const method of ["GET", "DELETE"] as const) {
    test(`${method} appends the argument after the parameters as the query, in the order given`, () => {
      assert.equal(resolveRoute(method, "/absences", [{ userId: "u1", from: "2026-01-01", to: "2026-01-05" }]).url, "/absences?userId=u1&from=2026-01-01&to=2026-01-05");
      assert.equal(resolveRoute(method, "/assets/:id/things", [{ id: "a1" }, { limit: 5 }]).url, "/assets/a1/things?limit=5");
    });

    test(`${method} leaves out query values that are not set`, () => {
      assert.equal(resolveRoute(method, "/worktime", [{ from: "2026-01-01", to: "2026-01-31", userId: undefined }]).url, "/worktime?from=2026-01-01&to=2026-01-31");
      assert.equal(resolveRoute(method, "/activity", [{ limit: undefined, assetId: null, q: "" }]).url, "/activity");
      assert.equal(resolveRoute(method, "/activity", []).url, "/activity");
    });

    test(`${method} escapes query values`, () => {
      assert.equal(resolveRoute(method, "/contacts", [{ q: "Jan & Syn" }]).url, "/contacts?q=Jan+%26+Syn");
    });
  }
});

// Compile-time checks: these lines fail `npm run typecheck` when the derived types stop following the contract.
type Expect<T extends true> = T;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type ContractTypeChecks = [
  Expect<Same<PathParams<"/tickets">, {}>>,
  Expect<Same<PathParams<"/tickets/:id">, { id: string }>>,
  Expect<Same<PathParams<"/tickets/:id/time/:subId">, { id: string; subId: string }>>,
  Expect<Same<ResOf<RouteOf<OrgRoutes, "GET", "/tickets">>, TicketDto[]>>,
  Expect<Same<RouteArgs<RouteOf<OrgRoutes, "GET", "/tickets">, "/tickets">, []>>,
  Expect<Same<RouteArgs<RouteOf<OrgRoutes, "DELETE", "/tickets/:id">, "/tickets/:id">, [params: { id: string }]>>,
  Expect<Same<RouteArgs<RouteOf<OrgRoutes, "POST", "/notifications/read">, "/notifications/read">, [body?: { id?: string }]>>,
  Expect<Same<RouteArgs<RouteOf<OrgRoutes, "DELETE", "/absences">, "/absences">, [query: { userId: string; from: string; to: string }]>>,
  Expect<Same<"/tickets" extends PathsOf<OrgRoutes, "GET"> ? true : false, true>>,
  Expect<Same<"/tickets" extends PathsOf<OrgRoutes, "PUT"> ? true : false, false>>,
];
