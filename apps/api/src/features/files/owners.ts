import type { FastifyRequest } from "fastify";
import type { FileOwnerType, FileTag } from "@sierra/shared";

/**
 * What a file can be attached to (a ticket, a machine or building, a note). A file has no access rules of its own:
 * it inherits those of its owner, and the owner decides what else happens when a file arrives or goes.
 * `Found` is whatever `access` learned about the owner; `uploaded` gets it back.
 */
export interface FileOwner<Found = unknown> {
  /** Throws 404 when the caller may not see the owner, and 403 when `write` is asked for and not permitted. */
  access(req: FastifyRequest, ownerId: string, write: boolean): Promise<Found>;
  /** Runs after a file was stored. */
  uploaded?(req: FastifyRequest, ownerId: string, file: { id: string; isImage: boolean; tag: FileTag }, found: Found): Promise<void>;
  /** Runs after a file was deleted. */
  removed?(req: FastifyRequest, ownerId: string, file: { id: string }): Promise<void>;
}

const owners = new Map<FileOwnerType, FileOwner<any>>();

/** Called by the feature that owns the files, when its routes are registered. */
export function registerFileOwner<Found>(type: FileOwnerType, owner: FileOwner<Found>) {
  owners.set(type, owner);
}

export function fileOwner(type: FileOwnerType): FileOwner {
  const owner = owners.get(type);
  if (!owner) throw new Error(`Nothing registered as the owner of "${type}" files`);
  return owner;
}
