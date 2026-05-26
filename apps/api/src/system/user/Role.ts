import type { IPermission, IRole as IRoleBase } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers.js";
import Content from "../content/Content.js";
import ContentSchema from "../content/ContentSchema.js";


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

    constructor(values: IRole, schema: ContentSchema) {
        super({
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: "roles",
            values: values,
        }, schema);

        this.title = values.title;
        this.type = values.type;
        this.permissions = values.permissions;
    }
}