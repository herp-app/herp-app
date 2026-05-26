import type { IUser as IUserBase } from "herp-types";
import type { IRole } from "./Role.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import Content from "../content/Content.js";
import ContentSchema from "../content/ContentSchema.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import Role from "./Role.js";
import UserService from "./UserService.js";

export interface IUser extends OverrideKeys<IUserBase, {
    roles: Array<ReferenceValue | IRole | string>;
    createdBy?: ReferenceValue | IRole | string;
    updatedBy?: ReferenceValue | IRole | string;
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
    public roles: Array<ReferenceValue>;

    private _roles: Array<Role> = [];

    constructor(values: IUser, schema: ContentSchema) {
        super({
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: "users",
            values: values,
        }, schema);

        this.email = values.email;
        this.password = values.password;
        this.language = values.language;
        this.roles = values.roles.map(role => (role instanceof ReferenceValue) ? role : new ReferenceValue(role));
    }

    public async getRoles(): Promise<Array<Role>> {
        if (this._roles.length !== this.roles.length) {
            for (const roleId of this.roles) {
                const role = await roleId.getPopulatedData();
                this._roles.push(UserService.getInstance().getRoleByData(role.values));
            }
        }

        return this._roles;
    }

    getValuesSave(): IUser {
        return super.getValuesSave() as IUser;
    }

}