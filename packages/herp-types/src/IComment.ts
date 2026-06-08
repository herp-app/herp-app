import type { HerpId, IUser, IValues } from "./types.js";

/**
 * A user comment attached to a content document — a built-in timeline source.
 * `parent` is the hid of the commented content. Reference fields are the
 * populated form here (the API overrides them to hids via OverrideKeys).
 */
export interface IComment extends IValues {
    _hid: HerpId;
    parent: string;
    body: string;
    mentions?: IUser[];
    createdBy: IUser;
    createdAt: Date;
    updatedBy: IUser;
    updatedAt: Date;
    tenant?: string;
    deleted?: boolean;
}

/** Payload a client sends to create a comment. */
export interface ICommentCreate {
    body: string;
    mentions?: string[];
}
