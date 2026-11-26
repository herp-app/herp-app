import type { IUser as IUserBase, Hid } from "herp-types";
import type { IRole } from "./Role.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import Content from "../content/Content.js";
import ContentSchema from "../content/ContentSchema.js";
import Resolver from "../resolver/Resolver.js";
import Role from "./Role.js";
import UserService from "./UserService.js";
import { actingAppRole } from "../permissions/actingApp.js";

/**
 * @file A user: the account's values (the own time zone among them) and its roles, loaded once per
 * instance. `withActingApp` gives the view an app acting as the user works with on a delegated
 * request — a separate instance whose roles are acting-app copies (permissions/actingApp), so the
 * cached user is never marked.
 */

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
    /** The user's own time zone. Undefined means the zone of the tenant. */
    public timezone: IUser["timezone"];
    public roles: Array<Hid>;

    /** The roles once loaded (see getRoles). */
    private _roles?: Array<Role>;
    /** The load in flight, shared by the calls that arrive while it runs. */
    private _rolesLoading?: Promise<Array<Role>>;
    /** The app (record hid) this view is for (see withActingApp). */
    private _actingApp?: string;

    constructor(values: IUser, schema: ContentSchema) {
        super({
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: "users",
            values: values,
        }, schema);

        this.email = values.email;
        this.password = values.password;
        this.language = values.language;
        this.timezone = values.timezone ?? undefined;
        this.roles = values.roles.map(role => String(role) as Hid);
    }

    /** The app (record hid) acting as this user on a delegated request; undefined otherwise. */
    public get actingApp(): string | undefined {
        return this._actingApp;
    }

    /**
     * This user as `app` (its record's hid) acts for them: a separate instance, never the cached
     * one, whose roles are actingAppRole copies — roles already loaded are copied, not reloaded.
     */
    public withActingApp(app: string): User {
        const view = new User(this.values as IUser, this.schema);
        view._actingApp = app;
        view._roles = this._roles?.map((role) => actingAppRole(role, app));
        return view;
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
        const app = this._actingApp;
        return app === undefined ? roles : roles.map((role) => actingAppRole(role, app));
    }

    cloneValues(): IUser {
        return super.cloneValues() as IUser;
    }

}