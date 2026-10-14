import type { IValues } from "./general.js";
import type { IPresentUser } from "./IUser.js";

// Shared Types
export interface IPatchClient {
    /** Client-generated, globally unique per patch. Mirrored by the server so an
     *  echo can be matched to its originating patch exactly, without relying on
     *  version arithmetic. */
    id?: string;
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
}

export interface IPatchServer {
    /** The originating client patch's id, mirrored back. null for
     *  server-originated updates (applyServerUpdate) and server-constructed
     *  patches that carry no client id. */
    id?: string | null;
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
    integrityCheck: string;
}

export interface ISyncDocumentServer {
    version: number;
    document: IValues;
}

/**
 * A participant of a shared document as every other participant sees them: the public user
 * projection, never roles or a credential.
 */
export interface ISyncDocumentPresent {
    user: IPresentUser;
    lastSeen: Date;
}

export type PatchResult = "applied" | "rejected" | "synced";
