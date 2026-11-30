import { randomUUID } from "node:crypto";
import type { Locale } from "@sierra/shared";
import type { DB, Tx } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { hashPassword } from "../../core/session.js";

export async function createUser(conn: DB | Tx, input: { email: string; name: string; password: string; phone?: string | null; locale?: Locale }) {
  const id = randomUUID();
  await conn.insert(users).values({
    id,
    email: input.email,
    name: input.name,
    phone: input.phone ?? null,
    locale: input.locale ?? "pl",
    passwordHash: await hashPassword(input.password),
  });
  return id;
}
