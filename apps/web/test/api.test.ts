import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { api, ApiError, client, fileUrl, orgClient, rootApi } from "../src/core/api";

type FetchArgs = Parameters<typeof fetch>;

const realFetch = globalThis.fetch;
let calls: { input: FetchArgs[0]; init: FetchArgs[1] }[] = [];

/** Replaces `fetch` with a stub that records the call and answers with `respond()`. */
function stubFetch(respond: () => Response | Promise<Response>) {
  globalThis.fetch = async (input, init) => {
    calls.push({ input, init });
    return respond();
  };
}
const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" }, ...init });

/** The `ApiError` that `promise` rejects with. */
async function apiErrorOf(promise: Promise<unknown>): Promise<ApiError> {
  const err = await promise.then(
    () => assert.fail("expected the call to be rejected"),
    (e: unknown) => e,
  );
  assert.ok(err instanceof ApiError, `expected an ApiError, got ${String(err)}`);
  return err;
}
const summary = (e: ApiError) => ({ status: e.status, code: e.code, message: e.message, issues: e.issues });

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("api request", () => {
  test("a plain call is a same-origin GET with the CSRF header and no body", async () => {
    stubFetch(() => json({ ok: true }));
    await api("/api/me");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.input, "/api/me");
    assert.deepEqual(calls[0]!.init, { method: "GET", credentials: "same-origin", headers: { "x-requested-with": "sierra" }, body: undefined });
  });

  for (const method of ["POST", "PATCH", "PUT", "DELETE"] as const) {
    test(`${method} without a payload sends the CSRF header but neither a body nor a content type`, async () => {
      stubFetch(() => json({}));
      await api("/api/o/org1/things/1", { method });
      assert.deepEqual(calls[0]!.init, { method, credentials: "same-origin", headers: { "x-requested-with": "sierra" }, body: undefined });
    });
  }

  test("a json payload is serialised and sent with the JSON content type", async () => {
    stubFetch(() => json({ id: "t1" }));
    await api("/api/o/org1/tickets", { method: "POST", json: { title: "Fix the gate", labels: ["gate"] } });
    assert.deepEqual(calls[0]!.init, {
      method: "POST",
      credentials: "same-origin",
      headers: { "x-requested-with": "sierra", "content-type": "application/json" },
      body: '{"title":"Fix the gate","labels":["gate"]}',
    });
  });

  test("falsy json payloads are still sent as JSON", async () => {
    stubFetch(() => json({}));
    const payloads: [value: unknown, body: string][] = [
      [null, "null"],
      [false, "false"],
      [0, "0"],
      ["", '""'],
      [{}, "{}"],
    ];
    for (const [value] of payloads) await api("/api/x", { method: "PUT", json: value });
    assert.deepEqual(
      calls.map((c) => c.init?.body),
      payloads.map(([, body]) => body),
    );
    for (const call of calls) assert.deepEqual(call.init?.headers, { "x-requested-with": "sierra", "content-type": "application/json" });
  });

  test("a raw body (file upload) is passed through without a content type, so the browser sets the multipart boundary", async () => {
    stubFetch(() => json({ id: "f1" }));
    const form = new FormData();
    form.append("ownerId", "t1");
    await api("/api/o/org1/files", { method: "POST", body: form });
    assert.equal(calls[0]!.init?.body, form);
    assert.deepEqual(calls[0]!.init?.headers, { "x-requested-with": "sierra" });
  });

  test("json wins when both json and a raw body are given", async () => {
    stubFetch(() => json({}));
    await api("/api/x", { method: "POST", json: { a: 1 }, body: "raw" });
    assert.equal(calls[0]!.init?.body, '{"a":1}');
    assert.deepEqual(calls[0]!.init?.headers, { "x-requested-with": "sierra", "content-type": "application/json" });
  });
});

describe("api response", () => {
  test("resolves to the parsed JSON of a successful response", async () => {
    stubFetch(() => json({ id: "t1", labels: ["a", "b"], due: null }, { status: 201 }));
    assert.deepEqual(await api("/api/o/org1/tickets", { method: "POST", json: {} }), { id: "t1", labels: ["a", "b"], due: null });
    stubFetch(() => json([1, 2, 3]));
    assert.deepEqual(await api<number[]>("/api/numbers"), [1, 2, 3]);
  });

  test("an error response becomes an ApiError with the server's status, code, message and issues", async () => {
    const issues = [{ path: "title", code: "too_small", origin: "string", minimum: 1 }];
    stubFetch(() => json({ error: "validation", message: "Invalid input", issues }, { status: 400, statusText: "Bad Request" }));
    const err = await apiErrorOf(api("/api/o/org1/tickets", { method: "POST", json: {} }));
    assert.deepEqual(summary(err), { status: 400, code: "validation", message: "Invalid input", issues });
    assert.ok(err instanceof Error);
  });

  test("an error response without issues has an empty issue list", async () => {
    stubFetch(() => json({ error: "forbidden", message: "Not allowed" }, { status: 403, statusText: "Forbidden" }));
    assert.deepEqual(summary(await apiErrorOf(api("/api/x"))), { status: 403, code: "forbidden", message: "Not allowed", issues: [] });
  });

  test("issues that are not a list are ignored", async () => {
    stubFetch(() => json({ error: "validation", message: "Invalid", issues: "title" }, { status: 400 }));
    assert.deepEqual((await apiErrorOf(api("/api/x"))).issues, []);
  });

  test("an error body without code and message falls back on server_error and the status text", async () => {
    stubFetch(() => json({}, { status: 500, statusText: "Internal Server Error" }));
    assert.deepEqual(summary(await apiErrorOf(api("/api/x"))), { status: 500, code: "server_error", message: "Internal Server Error", issues: [] });
  });

  test("a non-JSON error body (proxy error page) is tolerated", async () => {
    stubFetch(() => new Response("<html><body>Bad Gateway</body></html>", { status: 502, statusText: "Bad Gateway", headers: { "content-type": "text/html" } }));
    assert.deepEqual(summary(await apiErrorOf(api("/api/x"))), { status: 502, code: "server_error", message: "Bad Gateway", issues: [] });
  });

  test("an empty or null error body is tolerated", async () => {
    stubFetch(() => new Response("", { status: 503, statusText: "Service Unavailable" }));
    assert.deepEqual(summary(await apiErrorOf(api("/api/x"))), { status: 503, code: "server_error", message: "Service Unavailable", issues: [] });
    stubFetch(() => new Response("null", { status: 404, statusText: "Not Found" }));
    assert.deepEqual(summary(await apiErrorOf(api("/api/x"))), { status: 404, code: "server_error", message: "Not Found", issues: [] });
  });

  test("a network failure becomes ApiError(0, offline)", async () => {
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    assert.deepEqual(summary(await apiErrorOf(api("/api/me"))), { status: 0, code: "offline", message: "No connection", issues: [] });
  });
});

describe("ApiError", () => {
  test("is an Error carrying status, code, message and issues", () => {
    const issues = [{ path: "name", code: "too_small" }];
    const err = new ApiError(400, "validation", "Invalid", issues);
    assert.ok(err instanceof Error);
    assert.deepEqual(summary(err), { status: 400, code: "validation", message: "Invalid", issues });
  });

  test("has no issues unless given", () => {
    assert.deepEqual(new ApiError(404, "not_found", "Not found").issues, []);
  });
});

describe("fileUrl", () => {
  test("points at the preview by default", () => {
    assert.equal(fileUrl("org1", "f1"), "/api/o/org1/files/f1/preview");
  });

  for (const variant of ["thumb", "preview", "original", "download"] as const) {
    test(`points at the ${variant} variant when asked`, () => {
      assert.equal(fileUrl("org1", "f1", variant), `/api/o/org1/files/f1/${variant}`);
    });
  }
});

describe("typed clients", () => {
  const sent = () => ({ url: calls[0]!.input, method: calls[0]!.init?.method, body: calls[0]!.init?.body });

  test("a farm's endpoint is called under /api/o/<orgId>, with the path parameters filled in", async () => {
    stubFetch(() => json({ id: "c1" }));
    assert.deepEqual(await orgClient("org1").post("/tickets/:id/comments", { id: "t1" }, { body: "Done" }), { id: "c1" });
    assert.deepEqual(sent(), { url: "/api/o/org1/tickets/t1/comments", method: "POST", body: '{"body":"Done"}' });
  });

  test("an endpoint outside a farm is called by its whole path", async () => {
    stubFetch(() => json({ ok: true }));
    await rootApi.patch("/api/o/:orgId", { orgId: "org1" }, { name: "Alpha Farm" });
    assert.deepEqual(sent(), { url: "/api/o/org1", method: "PATCH", body: '{"name":"Alpha Farm"}' });
  });

  test("GET sends the query in the address and no body", async () => {
    stubFetch(() => json({ days: [], ticketTime: [], absences: [] }));
    await orgClient("org1").get("/worktime", { from: "2026-01-01", to: "2026-01-31" });
    assert.deepEqual(sent(), { url: "/api/o/org1/worktime?from=2026-01-01&to=2026-01-31", method: "GET", body: undefined });
  });

  test("DELETE sends the query in the address, and neither a body nor a content type", async () => {
    stubFetch(() => json({ removed: 3 }));
    assert.deepEqual(await orgClient("org1").del("/absences", { userId: "u1", from: "2026-01-01", to: "2026-01-05" }), { removed: 3 });
    assert.deepEqual(calls[0]!.init, { method: "DELETE", credentials: "same-origin", headers: { "x-requested-with": "sierra" }, body: undefined });
    assert.equal(calls[0]!.input, "/api/o/org1/absences?userId=u1&from=2026-01-01&to=2026-01-05");
  });

  for (const method of ["post", "patch", "put"] as const) {
    test(`${method} without a body still sends an empty JSON object, which the server expects`, async () => {
      stubFetch(() => json({ ok: true }));
      // A table of its own: no real route is reachable by all three methods.
      await client<{ "POST /x": { res: unknown }; "PATCH /x": { res: unknown }; "PUT /x": { res: unknown } }>("/api")[method]("/x");
      assert.deepEqual(sent(), { url: "/api/x", method: method.toUpperCase(), body: "{}" });
    });
  }

  test("a failed call rejects with the server's error", async () => {
    stubFetch(() => json({ error: "forbidden", message: "Not allowed" }, { status: 403 }));
    assert.deepEqual(summary(await apiErrorOf(orgClient("org1").del("/tickets/:id", { id: "t1" }))), { status: 403, code: "forbidden", message: "Not allowed", issues: [] });
  });
});
