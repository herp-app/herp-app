import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IPermission } from "./Permission.js";
import Schema from "../schemas/Schema.js";
import Permission from "./Permission.js";
import PermissionSchemaDefinition from "./PermissionSchemaDefinition.js";

/**
 * @file The schema of a permission entry. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 */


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
    build(data: IPermission, dataBeforeUpdate?: IPermission, options?: ISchemaValidationOptions): Permission {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Permission(fieldsValues.values as IPermission, this);
    }
}