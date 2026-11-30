import type { FastifyInstance, FastifyReply, FastifyRequest, RouteShorthandOptions } from "fastify";
import type { HttpMethod, OrgRoutes, PathParams, QueryOf, ResOf, RootRoutes } from "@sierra/shared";

type PathOfKey<K extends string> = K extends `${string} ${infer P}` ? P : never;
/** Query-string values arrive as text and may be missing, whatever the contract promises. */
type QueryStrings<Route> = { [K in keyof QueryOf<Route>]?: string };

/** A handler for one route of the contract: typed path parameters and query, and it must answer what the contract says. */
type Handler<R, K extends keyof R & string, Fixed> = (
  req: FastifyRequest<{ Params: PathParams<PathOfKey<K>> & Fixed; Querystring: QueryStrings<R[K]> }>,
  reply: FastifyReply,
) => ResOf<R[K]> | Promise<ResOf<R[K]>>;

function register(app: FastifyInstance, prefix: string, key: string, a: unknown, b: unknown) {
  const [method, path] = key.split(" ") as [HttpMethod, string];
  const options = (b ? a : {}) as RouteShorthandOptions;
  const handler = (b ?? a) as (req: FastifyRequest, reply: FastifyReply) => unknown;
  app.route({ ...options, method, url: prefix + path, handler });
}

/**
 * Registers an endpoint of the farm, `/api/o/:orgId` + the path in the key: `orgRoute(app, "POST /tickets/:id/comments", async (req) => …)`.
 * The key must exist in `OrgRoutes` (packages/shared/src/contract.ts); add the endpoint there first.
 */
export function orgRoute<K extends keyof OrgRoutes>(app: FastifyInstance, key: K, handler: Handler<OrgRoutes, K, { orgId: string }>): void;
export function orgRoute<K extends keyof OrgRoutes>(app: FastifyInstance, key: K, options: RouteShorthandOptions, handler: Handler<OrgRoutes, K, { orgId: string }>): void;
export function orgRoute(app: FastifyInstance, key: string, a: unknown, b?: unknown) {
  register(app, "/api/o/:orgId", key, a, b);
}

/** Registers an endpoint outside a farm; the key in `RootRoutes` holds the whole path: `rootRoute(app, "POST /api/auth/login", …)`. */
export function rootRoute<K extends keyof RootRoutes>(app: FastifyInstance, key: K, handler: Handler<RootRoutes, K, {}>): void;
export function rootRoute<K extends keyof RootRoutes>(app: FastifyInstance, key: K, options: RouteShorthandOptions, handler: Handler<RootRoutes, K, {}>): void;
export function rootRoute(app: FastifyInstance, key: string, a: unknown, b?: unknown) {
  register(app, "", key, a, b);
}
