import type { IPermission } from "./Permission.js";
import Permission from "./Permission.js";
import SystemLogMessageError from "../systemLogMessages/SystemLogMessageError.js";

export default class PermissionError extends SystemLogMessageError {
    private _permission: IPermission;

    constructor(permission: IPermission | Permission) {
        const p = permission instanceof Permission ? permission.getValuesSave() : permission;
        const message = `You don't have the permission for ${p.label}`;
        super({
            message,
            category: "permission",
            readableOnUi: true,
        });
        this.name = "PermissionError";
        this._permission = p;
    }

    get permission() {
        return this._permission;
    }
}
