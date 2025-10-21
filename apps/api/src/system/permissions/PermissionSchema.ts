import type { IPermission } from "./Permission.js";
import Schema from "../schemas/Schema.js";
import Permission from "./Permission.js";
import PermissionSchemaDefinition from "./PermissionSchemaDefinition.js";


/**
 * A Schema that handles bundle data structure
 *
 * @export
 * @class BundleSchema
 * @extends {Schema}
 */
export default class PermissionSchema extends Schema {

    constructor() {
        super("Permission");

        this.load(PermissionSchemaDefinition);

    }


    /**
     * Builds a Bundle instance containing this schema and the given data
     *
     * @param {*} data
     * @return {*}  {Bundle}
     * @memberof BundleSchema
     */
    build(data: IPermission, dataBeforeUpdate?: IPermission): Permission {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Permission(fieldsValues.values as IPermission, this);
    }
}