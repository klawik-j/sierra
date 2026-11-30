import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { noteInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { files, notes, organizations, ticketAssets, tickets } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { allowed, pickPresent, requireCap } from "../../core/context.js";
import { forbidden, notFound } from "../../core/errors.js";
import { loadTicket } from "../../lib/tickets.js";
import { assertAssetIds } from "../assets/index.js";
import { assertContactIds } from "../contacts/index.js";
import { fileDto, type FileOwner, registerFileOwner, removeOwnerFiles } from "../files/index.js";
import { orgRoute } from "../../core/route.js";

/** A member sees their own notes plus notes shared with the farm. */
const visibleTo = (req: FastifyRequest) =>
  and(eq(notes.orgId, req.org.id), allowed(req, "notes.viewShared") ? or(eq(notes.authorId, req.user.id), eq(notes.shared, true)) : eq(notes.authorId, req.user.id));

async function findOwnNote(req: FastifyRequest, id: string) {
  const [row] = await db
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), visibleTo(req)));
  if (!row) throw notFound("Note");
  if (row.authorId !== req.user.id) throw forbidden();
  return row;
}

async function assertLinks(req: FastifyRequest, links: { ticketId?: string | null; assetId?: string | null; contactId?: string | null }) {
  if (links.ticketId) await loadTicket(req, links.ticketId);
  if (links.assetId) await assertAssetIds(req.org.id, [links.assetId]);
  if (links.contactId) await assertContactIds(req.org.id, [links.contactId]);
}

/** Photos of a note: readable by whoever may read the note, changed only by its author. */
const noteFiles: FileOwner = {
  async access(req, noteId, write) {
    const [note] = await db
      .select({ authorId: notes.authorId, shared: notes.shared })
      .from(notes)
      .where(and(eq(notes.id, noteId), eq(notes.orgId, req.org.id)));
    const mine = note?.authorId === req.user.id;
    if (!note || (!mine && !(note.shared && allowed(req, "notes.viewShared")))) throw notFound("Note");
    if (write && !mine) throw forbidden();
  },
};

export async function noteRoutes(app: FastifyInstance) {
  registerFileOwner("note", noteFiles);

  orgRoute(app, "GET /notes", async (req) => {
    const rows = await db.select().from(notes).where(visibleTo(req)).orderBy(desc(notes.updatedAt));
    const fileRows = rows.length
      ? await db
          .select()
          .from(files)
          .where(and(eq(files.orgId, req.org.id), eq(files.ownerType, "note"), inArray(files.ownerId, rows.map((r) => r.id))))
          .orderBy(files.createdAt)
      : [];
    return rows.map((r) => ({
      id: r.id,
      authorId: r.authorId,
      title: r.title,
      body: r.body,
      shared: r.shared,
      ticketId: r.ticketId,
      assetId: r.assetId,
      contactId: r.contactId,
      files: fileRows.filter((f) => f.ownerId === r.id).map(fileDto),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  });

  orgRoute(app, "POST /notes", async (req) => {
    const body = noteInput.parse(req.body);
    await assertLinks(req, body);
    const id = randomUUID();
    await db.insert(notes).values({ id, orgId: req.org.id, authorId: req.user.id, ...body });
    return { id };
  });

  orgRoute(app, "PATCH /notes/:id", async (req) => {
    const row = await findOwnNote(req, req.params.id);
    const patch = pickPresent(noteInput.partial().parse(req.body), req.body);
    await assertLinks(req, patch);
    await db
      .update(notes)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(notes.id, row.id), eq(notes.orgId, req.org.id)));
    return { ok: true };
  });

  orgRoute(app, "DELETE /notes/:id", async (req) => {
    const row = await findOwnNote(req, req.params.id);
    await db.delete(notes).where(and(eq(notes.id, row.id), eq(notes.orgId, req.org.id)));
    await removeOwnerFiles(req.org.id, "note", row.id);
    return { ok: true };
  });

  /**
   * Turns a note into a ticket: the text becomes the description and its photos move over.
   * A note that already has a ticket answers with that ticket; a deleted ticket does not count, since nobody can open it.
   */
  orgRoute(app, "POST /notes/:id/convert", async (req) => {
    requireCap(req, "tickets.create");
    const orgId = req.org.id;
    const { id: noteId } = await findOwnNote(req, req.params.id);
    const result = await db.transaction(async (tx) => {
      // The row lock makes two converts of one note (a double tap) run one after the other, so the second finds the first one's ticket.
      const [note] = await tx
        .select()
        .from(notes)
        .where(and(eq(notes.id, noteId), eq(notes.orgId, orgId)))
        .for("update");
      if (!note) throw notFound("Note");
      if (note.ticketId) {
        const [existing] = await tx
          .select({ id: tickets.id })
          .from(tickets)
          .where(and(eq(tickets.id, note.ticketId), eq(tickets.orgId, orgId), isNull(tickets.deletedAt)));
        if (existing) return { existing: existing.id };
      }
      const firstLine = note.body.split("\n").find((l) => l.trim())?.trim() ?? "";
      const title = (note.title || firstLine || "Note").slice(0, 200);
      const ticketId = randomUUID();
      const [seq] = await tx
        .update(organizations)
        .set({ ticketSeq: sql`${organizations.ticketSeq} + 1` })
        .where(eq(organizations.id, orgId))
        .returning({ number: organizations.ticketSeq });
      await tx.insert(tickets).values({ id: ticketId, orgId, number: seq.number, title, description: note.body || null, reporterId: req.user.id });
      if (note.assetId) await tx.insert(ticketAssets).values({ orgId, ticketId, assetId: note.assetId });
      await tx
        .update(files)
        .set({ ownerType: "ticket", ownerId: ticketId })
        .where(and(eq(files.orgId, orgId), eq(files.ownerType, "note"), eq(files.ownerId, note.id)));
      await tx
        .update(notes)
        .set({ ticketId, updatedAt: new Date() })
        .where(and(eq(notes.id, note.id), eq(notes.orgId, orgId)));
      await logActivity(tx, { orgId, entityType: "ticket", entityId: ticketId, entityLabel: `${req.org.ticketPrefix}-${seq.number} ${title}`, actorId: req.user.id, action: "created", data: { fromNote: true } });
      return { created: { id: ticketId, key: `${req.org.ticketPrefix}-${seq.number}` } };
    });
    if (result.created) return result.created;
    // Answers 404 when the author may no longer see the ticket the note is linked to.
    const { row, key } = await loadTicket(req, result.existing);
    return { id: row.id, key };
  });
}
