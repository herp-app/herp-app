import type { IValues } from "./general.js";
import type { IPermission } from "./IPermission.js";

export interface IRole extends IValues {
    title: string;
    type: "system" | "user" | "custom" | "microservice";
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
