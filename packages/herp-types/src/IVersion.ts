import type { HerpId, IUser, IValues } from "./types.js";

/** The kind of change a version records. */
export type VersionAction = "create" | "update" | "delete";

/**
 * A single field-level change between two versions of a content document — the
 * "compact patch" shape: richer than RFC-6902 (it carries `before`) and
 * renderable directly. `before` / `after` are omitted when that side is absent
 * (set vs. cleared vs. changed).
 */
export interface IFieldChange {
    path: string;
    before?: unknown;
    after?: unknown;
    /**
     * The change is recorded without its values: the field holds a credential
     * (a password, an api-key secret), or the reader may not see it on that
     * record (another user's roles). The history still says that the field
     * changed and who changed it; `before` and `after` are absent.
     */
    redacted?: boolean;
}

/**
 * A light-history version record (one per content change). `changes` is a
 * JSON-encoded {@link IFieldChange}[] (populated for updates). Reference fields
 * are the populated form here; the API overrides them to hids.
 */
export interface IVersion extends IValues {
    _hid: HerpId;
    parent: string;
    action: VersionAction;
    changes: string;
    createdBy: IUser;
    createdAt: Date;
    updatedBy: IUser;
    updatedAt: Date;
    tenant?: string;
    deleted?: boolean;
}

/**
 * A full snapshot record (the complete content state at a change), stored on
 * the versions database for point-in-time reconstruction. `snapshot` is the
 * JSON-encoded values.
 */
export interface IVersionSnapshot {
    _hid?: HerpId;
    parent: string;
    version?: string;
    action: VersionAction;
    snapshot: string;
    createdBy?: IUser;
    createdAt: Date;
    tenant?: string;
}
