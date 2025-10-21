import type { IPermission } from "./Permission.js";
import Permission from "./Permission.js";

export default class PermissionError extends Error {
    private _permission: IPermission;

    constructor(permission: IPermission | Permission) {
        const p = permission instanceof Permission ? permission.getValuesSave() : permission;
        const message = `You don't have the permission for ${p.label}`;
        super(message);
        this._permission = p;
    }
}
