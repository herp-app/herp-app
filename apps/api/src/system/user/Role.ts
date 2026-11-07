import type { IPermission, IRole as IRoleBase } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers.js";
import Content from "../content/Content.js";
import ContentSchema from "../content/ContentSchema.js";

/**
 * @file A role: its title, type and permission entries, as the permission checker reads them. A
 * copy made for an app acting as the holder (permissions/actingApp, a delegated request) carries
 * that app.
 */

export interface IRole extends OverrideKeys<IRoleBase, {
    permissions: Array<MakeHidOptional<IPermission>>;
}> {}


/**
 * A Content that contains generic data and the schema
 *
 * @export
 * @class Content
 * @extends {BaseCollection}
 */
export default class Role extends Content {

    public title: IRole["title"];
    public type: IRole["type"];
    public permissions: IRole["permissions"];
    /** The app (record hid) acting as the holder on a delegated request; set only on actingAppRole copies. */
    public readonly actingApp?: string;

    constructor(values: IRole, schema: ContentSchema, options: { actingApp?: string } = {}) {
        super({
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: "roles",
            values: values,
        }, schema);

        this.title = values.title;
        this.type = values.type;
        this.permissions = values.permissions;
        this.actingApp = options.actingApp;
    }
}