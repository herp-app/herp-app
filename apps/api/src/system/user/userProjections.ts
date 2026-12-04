import type { IPresentUser } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type User from "./User.js";
import _ from "lodash";

/**
 * @file The user values handed out outside the content API: what other participants see of a user
 * and what the caller gets of themselves in `/api/users/info`.
 */

/**
 * The user fields shown to other users outside the content API (presence, form collaborators: the
 * shared contract IPresentUser) and, with the roles and the time zone added, to the caller in
 * `/api/users/info`: a fixed allowlist of identity and display fields. What the content API answers
 * about user rows is decided by the guarded-entity rules (guardedEntities: every row, the roles
 * restricted) and the `sensitive` flag.
 */
const PUBLIC_USER_KEYS = ["_hid", "realName", "username", "email", "avatar", "userType", "language"] as const satisfies ReadonlyArray<keyof IPresentUser>;

type PublicUserKey = typeof PUBLIC_USER_KEYS[number];

export type IPublicUserValues = Partial<Record<PublicUserKey, unknown>>;

export interface ISelfUserValues extends IPublicUserValues {
    /** The caller's role hids in stored order: the personal role comes first. */
    roles?: unknown;
    /** The caller's own time zone (IANA name). Missing when not set, then the tenant's zone applies. */
    timezone?: string;
}

function userValues(user: User | IValues): IValues {
    return typeof (user as User).cloneValues === "function" ? (user as User).cloneValues() : { ...(user as IValues) };
}

function pickPublic(values: IValues): IPublicUserValues {
    const output: IPublicUserValues = {};
    for (const key of PUBLIC_USER_KEYS) {
        if (values[key] !== undefined) {
            output[key] = values[key];
        }
    }
    return output;
}

/**
 * A participant as every other participant of a live document sees them (presence, form
 * collaborators): the directory view of the user — identity, display and language fields — with
 * the plain hid string. No roles, no credentials.
 */
export function presentUserValues(user: User): IPresentUser {
    return { ..._.pick(user.cloneValues(), PUBLIC_USER_KEYS), _hid: user._hid.toString() };
}

/**
 * The caller's own view of themselves, for `/api/users/info` only: the public fields plus `roles` in
 * stored order (the personal role first; notifications, tasks and WebDAV rely on that) and their own
 * time zone. Presence and collaborators never get the zone, only the content API shows it like
 * the other directory fields. Never a credential.
 */
export function selfUserValues(user: User | IValues): ISelfUserValues {
    const values = userValues(user);
    const output: ISelfUserValues = pickPublic(values);
    if (values.roles !== undefined) {
        output.roles = values.roles;
    }
    // A cleared zone is stored as null. We leave it out, so the web uses the tenant's zone.
    if (typeof values.timezone === "string") {
        output.timezone = values.timezone;
    }
    return output;
}
