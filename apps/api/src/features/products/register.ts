import { and, asc, eq, like, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { foldText, registerStatusAt, type ProductUnit, type RegisterDoseUnit, type RegisterProductDto } from "@sierra/shared";
import { db } from "../../db/client.js";
import { registerProducts, registerState, registerUses } from "../../db/schema.js";
import { notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";

type RegisterRow = typeof registerProducts.$inferSelect;

export const registerProductDto = (r: RegisterRow): RegisterProductDto => ({
  id: r.id,
  name: r.name,
  registrationNo: r.registrationNo,
  kind: r.kind,
  holder: r.holder,
  substances: r.substances,
  authorisedUntil: r.authorisedUntil,
  saleUntil: r.saleUntil,
  useUntil: r.useUntil,
  withdrawnOn: r.withdrawnOn,
  unit: r.unit as ProductUnit,
  labelUrl: r.labelUrl,
});

/** A word for LIKE, its wildcards taken literally. */
export const likeText = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Whether an entry exists; a farm product may only link to one that does. */
export async function registerEntryExists(id: string) {
  const [row] = await db.select({ id: registerProducts.id }).from(registerProducts).where(eq(registerProducts.id, id));
  return !!row;
}

/** How well an entry matches the folded query: lower is better. */
function rank(r: RegisterRow, q: string, words: string[]) {
  const name = foldText(r.name);
  if (name.startsWith(q)) return 0;
  if (name.split(/[\s-]+/).some((w) => w.startsWith(words[0]!))) return 1;
  if (words.every((w) => name.includes(w))) return 2;
  if (words.some((w) => name.includes(w))) return 3;
  if (words.every((w) => foldText(r.registrationNo).includes(w))) return 4;
  return 5;
}

/** Register entries: global, read by every member of every farm; only the import writes them. */
export async function registerRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /register", async () => {
    const [state] = await db.select().from(registerState).where(eq(registerState.id, 1));
    return { dataDate: state?.dataDate ?? null, loadedAt: state?.loadedAt?.toISOString() ?? null, products: state?.products ?? 0, uses: state?.uses ?? 0 };
  });

  orgRoute(app, "GET /register/products", async (req) => {
    const raw = typeof req.query.q === "string" ? req.query.q : "";
    const q = foldText(raw).trim().replace(/\s+/g, " ").slice(0, 100);
    const words = q.split(" ").filter(Boolean).slice(0, 6);
    if (!words.length) return [];
    const rows = await db
      .select()
      .from(registerProducts)
      .where(and(...words.map((w) => like(registerProducts.search, `%${likeText(w)}%`))))
      .limit(400);
    const today = new Date().toISOString().slice(0, 10);
    const gone = (r: RegisterRow) => (["expired", "withdrawn"].includes(registerStatusAt(r, today)) ? 1 : 0);
    return rows
      .map((r) => ({ r, rank: rank(r, q, words) }))
      .sort((a, b) => a.rank - b.rank || gone(a.r) - gone(b.r) || a.r.name.localeCompare(b.r.name, "pl"))
      .slice(0, 30)
      .map(({ r }) => registerProductDto(r));
  });

  orgRoute(app, "GET /register/products/:id", async (req) => {
    const [row] = await db.select().from(registerProducts).where(eq(registerProducts.id, req.params.id));
    if (!row) throw notFound("Register product");
    const uses = await db.select().from(registerUses).where(eq(registerUses.productId, row.id)).orderBy(asc(registerUses.position));
    return {
      ...registerProductDto(row),
      uses: uses.map((u) => ({
        crops: u.crops,
        pests: u.pests,
        dose: u.dose,
        maxDose: u.maxDose,
        doseUnit: u.doseUnit as RegisterDoseUnit | null,
        timing: u.timing,
        method: u.method,
        group: u.grp,
        minorUse: u.minorUse,
        combined: u.combined,
      })),
    };
  });
}

/** Entries to suggest for unlinked products: the same authorisation number, else the same name. */
export async function registerSuggestions(products: { id: string; name: string; key: string | null }[]) {
  const found = new Map<string, RegisterRow>();
  if (!products.length) return found;
  const keys = [...new Set(products.flatMap((p) => (p.key ? [p.key] : [])))];
  const names = [...new Set(products.map((p) => foldText(p.name).trim()).filter(Boolean))];
  const conditions = [...keys.map((k) => eq(registerProducts.registrationKey, k)), ...names.map((n) => like(registerProducts.search, `${likeText(n)} %`))];
  const rows = (await db.select().from(registerProducts).where(or(...conditions))).sort((a, b) => Number(!!a.withdrawnOn) - Number(!!b.withdrawnOn) || a.name.localeCompare(b.name));
  for (const p of products) {
    const name = foldText(p.name).trim();
    const match = rows.find((r) => p.key && r.registrationKey === p.key) ?? rows.find((r) => foldText(r.name) === name);
    if (match) found.set(p.id, match);
  }
  return found;
}

/**
 * Register entries whose name an invoice line contains ("Roundup 360 Plus 5L" -> "Roundup 360 Plus"), by line; the
 * longest name wins. Lines are matched on their first word, so a handful of queries serve a whole invoice.
 */
export async function registerInLines(lines: string[]): Promise<Map<string, RegisterProductDto>> {
  const found = new Map<string, RegisterProductDto>();
  const words = (s: string) => ` ${foldText(s).replace(/[^a-z0-9]+/g, " ").trim()} `;
  const firsts = [...new Set(lines.map((l) => words(l).trim().split(" ")[0]!).filter((w) => w.length >= 3))].slice(0, 50);
  if (!firsts.length) return found;
  const rows = await db
    .select()
    .from(registerProducts)
    .where(or(...firsts.map((w) => like(registerProducts.search, `${likeText(w)} %`))));
  for (const line of lines) {
    const text = words(line);
    const best = rows.filter((r) => text.includes(words(r.name))).sort((a, b) => b.name.length - a.name.length || Number(!!a.withdrawnOn) - Number(!!b.withdrawnOn))[0];
    if (best) found.set(line, registerProductDto(best));
  }
  return found;
}
