import type Mongoose from "mongoose";

/**
 * Core migration 0001: no credential stays in the change history.
 *
 * Up to 0.8.5 the Versions module recorded credentials like any other value. A password change
 * wrote the old and the new bcrypt hash into the version's change list, and the snapshot of every
 * user, api key and device session carried the hash, the plain api-key secret or the refresh-token
 * digest. From 0.8.6 on the content bus carries no credential, and a credential change is recorded
 * as `{ path, redacted: true }`: the entry, its author and its time stay, the value does not.
 *
 * This script brings the existing history to that state:
 * - in `system__versions` (main database), every change-list entry of a credential field becomes
 *   `{ path, redacted: true }`;
 * - in `system__versionSnapshots` (versions store), the credential fields are removed from the
 *   snapshot JSON, the way a snapshot written by 0.8.6 never contains them.
 *
 * Only the core's own credential entities are touched, and only their credential fields; authors
 * and timestamps stay as they are. A document is rewritten only when something in it changes, so a
 * second run modifies nothing. The first normal boot of a release runs it once more
 * (SecurityReconciliation) to catch history the old core wrote while the update was under review.
 *
 * Erasable TypeScript only: the image runs it through Node's type stripping.
 */

type Db = Mongoose.mongo.Db;
type Collection = Mongoose.mongo.Collection;
type BulkOperation = Mongoose.mongo.AnyBulkWriteOperation;

/** The credential fields of the core's own entities, by entity name. */
const CREDENTIAL_FIELDS: Readonly<Record<string, ReadonlyArray<string>>> = {
    users: ["password"],
    userApiKeys: ["secret"],
    userDevicesLoggedIn: ["refreshToken"],
};

/** Parents whose history can hold a credential: `Content__system__<entity>.<id>`. */
const CREDENTIAL_PARENT = /^Content__system__(users|userApiKeys|userDevicesLoggedIn)\./;

const VERSIONS_COLLECTION = "system__versions";
const SNAPSHOTS_COLLECTION = "system__versionSnapshots";
const BATCH_SIZE = 500;

/** The other stores a databaseScript receives next to the main database. */
export interface ICredentialHistoryStores {
    /** The versions store (version snapshots); undefined when it is not connected. */
    versions?: Db;
}

export interface ICredentialHistoryScrubResult {
    /** Version records whose change list was rewritten. */
    versions: number;
    /** Snapshots whose JSON was rewritten. */
    snapshots: number;
    /** False when the versions store was not connected, so no snapshot was looked at. */
    snapshotsScanned: boolean;
}

/** Rewrites one stored JSON string; undefined means "leave the document alone". */
type Rewrite = (stored: string, fields: ReadonlyArray<string>) => string | undefined;

/** The credential fields a version parent can carry, by the entity its hid names. */
export function credentialFieldsOf(parent: unknown): ReadonlyArray<string> {
    if (typeof parent !== "string") {
        return [];
    }
    const match = CREDENTIAL_PARENT.exec(parent);
    return match ? CREDENTIAL_FIELDS[match[1]] ?? [] : [];
}

function isCredentialPath(path: unknown, fields: ReadonlyArray<string>): boolean {
    return typeof path === "string" && fields.some((field) => path === field || path.startsWith(`${field}.`));
}

function isRedactedEntry(entry: Record<string, unknown>): boolean {
    return entry.redacted === true && Object.keys(entry).every((key) => key === "path" || key === "redacted");
}

/**
 * The change list with every entry of a credential field reduced to `{ path, redacted: true }`.
 * The entry itself stays, so the history still shows that the credential changed. Undefined when
 * there is nothing to redact (or the list cannot be read).
 */
export function redactChanges(stored: string, fields: ReadonlyArray<string>): string | undefined {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stored);
    } catch {
        return undefined;
    }
    if (!Array.isArray(parsed)) {
        return undefined;
    }
    let changed = false;
    const redacted = parsed.map((entry: unknown) => {
        if (typeof entry !== "object" || entry === null) {
            return entry;
        }
        const change = entry as Record<string, unknown>;
        if (!isCredentialPath(change.path, fields) || isRedactedEntry(change)) {
            return entry;
        }
        changed = true;
        return { path: change.path, redacted: true };
    });
    return changed ? JSON.stringify(redacted) : undefined;
}

/** The snapshot without its credential fields; undefined when it carries none (or cannot be read). */
export function redactSnapshot(stored: string, fields: ReadonlyArray<string>): string | undefined {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stored);
    } catch {
        return undefined;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return undefined;
    }
    const values = parsed as Record<string, unknown>;
    const present = fields.filter((field) => Object.prototype.hasOwnProperty.call(values, field));
    if (present.length === 0) {
        return undefined;
    }
    const copy: Record<string, unknown> = { ...values };
    for (const field of present) {
        delete copy[field];
    }
    return JSON.stringify(copy);
}

async function flush(collection: Collection, operations: BulkOperation[]): Promise<number> {
    if (operations.length === 0) {
        return 0;
    }
    const result = await collection.bulkWrite(operations, { ordered: false });
    return result.modifiedCount;
}

/** Rewrites `key` of every credential-entity record in `collection` that still holds a credential. */
async function scrub(collection: Collection, key: "changes" | "snapshot", rewrite: Rewrite): Promise<number> {
    // The anchored prefix lets an index on `parent` serve the scan; the exact check happens below.
    const cursor = collection.find(
        { parent: { $regex: CREDENTIAL_PARENT.source } },
        { projection: { parent: 1, [key]: 1 } },
    );
    let operations: BulkOperation[] = [];
    let modified = 0;
    for await (const record of cursor) {
        const fields = credentialFieldsOf(record.parent);
        const stored: unknown = record[key];
        if (fields.length === 0 || typeof stored !== "string") {
            continue;
        }
        const next = rewrite(stored, fields);
        if (next === undefined) {
            continue;
        }
        operations.push({ updateOne: { filter: { _id: record._id }, update: { $set: { [key]: next } } } });
        if (operations.length >= BATCH_SIZE) {
            modified += await flush(collection, operations);
            operations = [];
        }
    }
    modified += await flush(collection, operations);
    return modified;
}

export default async function scrubCredentialHistory(db: Db, stores?: ICredentialHistoryStores): Promise<ICredentialHistoryScrubResult> {
    const versions = await scrub(db.collection(VERSIONS_COLLECTION), "changes", redactChanges);

    const versionsStore = stores?.versions;
    if (!versionsStore) {
        console.warn("[scrubCredentialHistory] The versions store is not connected; snapshots were not redacted.");
        return { versions, snapshots: 0, snapshotsScanned: false };
    }
    const snapshots = await scrub(versionsStore.collection(SNAPSHOTS_COLLECTION), "snapshot", redactSnapshot);

    console.log(`[scrubCredentialHistory] Redacted credentials in ${versions} version(s) and ${snapshots} snapshot(s).`);
    return { versions, snapshots, snapshotsScanned: true };
}
