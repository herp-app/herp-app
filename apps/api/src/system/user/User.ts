import type { IUser as IUserBase, Hid } from "herp-types";
import type { IRole } from "./Role.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import Content from "../content/Content.js";
import ContentSchema from "../content/ContentSchema.js";
import Resolver from "../resolver/Resolver.js";
import Role from "./Role.js";
import UserService from "./UserService.js";

export interface IUser extends OverrideKeys<IUserBase, {
    roles: Array<Hid | IRole | string>;
    createdBy?: Hid | IRole | string;
    updatedBy?: Hid | IRole | string;
}> {}


/**
 * A Content that contains generic data and the schema
 *
 * @export
 * @class Content
 * @extends {BaseCollection}
 */
export default class User extends Content {

    public email: IUser["email"];
    public password: IUser["password"];
    public language: IUser["language"];
    public roles: Array<Hid>;

    /** The roles once loaded (see getRoles). */
    private _roles?: Array<Role>;
    /** The load in flight, shared by the calls that arrive while it runs. */
    private _rolesLoading?: Promise<Array<Role>>;

    constructor(values: IUser, schema: ContentSchema) {
        super({
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: "users",
            values: values,
        }, schema);

        this.email = values.email;
        this.password = values.password;
        this.language = values.language;
        this.roles = values.roles.map(role => String(role) as Hid);
    }

    /**
     * The user's roles, loaded on first use and kept for the life of this instance. Calls that
     * arrive while the load runs share it: each used to append its own copy, after which the count
     * never matched again and every later call appended the roles once more. A failed load is not
     * kept, so the next call loads again.
     */
    public async getRoles(): Promise<Array<Role>> {
        if (this._roles) {
            return this._roles;
        }
        this._rolesLoading ??= this._loadRoles()
            .then((roles) => {
                this._roles = roles;
                return roles;
            })
            .finally(() => {
                this._rolesLoading = undefined;
            });
        return this._rolesLoading;
    }

    private async _loadRoles(): Promise<Array<Role>> {
        const roles: Array<Role> = [];
        for (const roleId of this.roles) {
            const role = await Resolver.resolve("BaseCollection", roleId);
            roles.push(UserService.getInstance().getRoleByData(role.values));
        }
        return roles;
    }

    cloneValues(): IUser {
        return super.cloneValues() as IUser;
    }

}