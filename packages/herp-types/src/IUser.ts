import type { IValues } from "./general.js";
import type { IPermission } from "./IPermission.js";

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
