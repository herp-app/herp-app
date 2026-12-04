import type { IValues } from "./general.js";
import type { IPermission } from "./IPermission.js";

/**
 * @file The shared contracts of users and roles: a role with its permissions, the user record (with
 * the user's own time zone), and the default user role every installation has under one hid.
 */

/**
 * The hid of the default user role: the role the installation creates for ordinary users, titled
 * "User". It is the same on every instance, so an app can grant its users access to what it brings
 * (the manifest's `userRolePermissions`) and the community can talk about one role. Nobody deletes
 * it. An installation older than this hid has the role under another one: there it is the system
 * role titled "User".
 */
export const DEFAULT_USER_ROLE_HID = "Content__system__roles.6aff0cae5f1f00501e68f360";

/** The title the installation gives the default user role. */
export const DEFAULT_USER_ROLE_TITLE = "User";

/**
 * Whether a role is the default user role: the one of the fixed hid, or the system role titled
 * "User" of an installation older than that hid.
 */
export function isDefaultUserRole(role: { _hid?: unknown; title?: unknown; type?: unknown } | undefined | null): boolean {
    if (!role) {
        return false;
    }
    return String(role._hid ?? "") === DEFAULT_USER_ROLE_HID || (role.type === "system" && role.title === DEFAULT_USER_ROLE_TITLE);
}

export interface IRole extends IValues {
    title: string;
    type: "system" | "user" | "custom" | "app";
    permissions: Array<IPermission>;
}

// USER
export interface IUser extends IValues {
    _hid: string;
    realName: string;
    username: string;
    email: string;
    password: string;
    language: string;
    /**
     * The user's own time zone, an IANA name such as "Europe/Berlin". Not set means the zone of the
     * tenant. Outside the content API only the user gets it (`/api/users/info`). Presence and
     * collaborators do not, so it is not part of IPresentUser.
     */
    timezone?: string;
    roles: Array<string>;
    /** Asset reference (Image AssetType): a hid string, or the populated asset record. */
    avatar?: string | IValues;
    userType?: Array<string>;
}

/**
 * A user as the other participants of a live document see them: presence on a shared document and
 * the collaborators of a form. Identity and display fields only, never roles or a credential;
 * `_hid` is the plain hid string.
 */
export type IPresentUser = Pick<IUser, "_hid" | "realName" | "username" | "email" | "avatar" | "userType" | "language">;
