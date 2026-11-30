import { resolveRoute, type HttpMethod, type OrgRoutes, type PathsOf, type ResOf, type RootRoutes, type RouteArgs, type RouteOf, type ValidationIssue } from "@sierra/shared";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** Rejected fields when `code` is "validation". */
    public issues: ValidationIssue[] = [],
  ) {
    super(message);
  }
}

type Init = { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; json?: unknown; body?: BodyInit };

export async function api<T = unknown>(path: string, init: Init = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      credentials: "same-origin",
      // Required by the API on every mutating request (CSRF protection).
      headers: { "x-requested-with": "sierra", ...(init.json !== undefined ? { "content-type": "application/json" } : {}) },
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  } catch {
    throw new ApiError(0, "offline", "No connection");
  }
  if (!res.ok) {
    let code = "server_error";
    let message = res.statusText;
    let issues: ValidationIssue[] = [];
    try {
      const body = await res.json();
      code = body.error ?? code;
      message = body.message ?? message;
      if (Array.isArray(body.issues)) issues = body.issues;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, code, message, issues);
  }
  return res.json() as Promise<T>;
}

export const fileUrl = (orgId: string, id: string, variant: "thumb" | "preview" | "original" | "download" = "preview") => `/api/o/${orgId}/files/${id}/${variant}`;

type Call<R, M extends HttpMethod> = <P extends PathsOf<R, M>>(path: P, ...args: RouteArgs<RouteOf<R, M, P>, P>) => Promise<ResOf<RouteOf<R, M, P>>>;

/** The endpoints of a route table (packages/shared/src/contract.ts) as typed calls. */
export interface Client<R> {
  get: Call<R, "GET">;
  post: Call<R, "POST">;
  patch: Call<R, "PATCH">;
  put: Call<R, "PUT">;
  del: Call<R, "DELETE">;
}

/**
 * `client.post("/tickets/:id/comments", { id }, { body: "…" })`: the path comes from the contract, then its parameters, then the body
 * (or the query, for GET and DELETE). Paths, bodies and answers are all checked against the contract by the compiler.
 */
export function client<R>(base: string): Client<R> {
  const call = (method: HttpMethod) => (path: string, ...args: unknown[]) => {
    const { url, body } = resolveRoute(method, path, args);
    // POST, PATCH and PUT always carry a JSON body, `{}` when the route has none.
    return api(base + url, method === "GET" ? {} : method === "DELETE" ? { method } : { method, json: body ?? {} });
  };
  return { get: call("GET"), post: call("POST"), patch: call("PATCH"), put: call("PUT"), del: call("DELETE") } as unknown as Client<R>;
}

/** Endpoints outside a farm: sign-in, profile, invitations. */
export const rootApi = client<RootRoutes>("");
/** Endpoints of one farm. Inside components use `useOrgApi()`, which knows the current farm. */
export const orgClient = (orgId: string) => client<OrgRoutes>(`/api/o/${orgId}`);
