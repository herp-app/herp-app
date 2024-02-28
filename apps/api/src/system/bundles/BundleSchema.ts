import { IValues } from "../fields/BaseCollection";
import Schema from "../schemas/Schema";
import Bundle, { IBundle } from "./Bundle";


/**
 * A Schema that handles bundle data structure
 *
 * @export
 * @class BundleSchema
 * @extends {Schema}
 */
export default class BundleSchema extends Schema {

    constructor() {
        super("Bundle");

        // loading a configuration like a yml to build schema
        this._fields = this.load(Bundle.schemaDefinition).fields;
    }


    /**
     * Builds a Bundle instance containing this schema and the given data
     *
     * @param {*} data
     * @return {*}  {Bundle}
     * @memberof BundleSchema
     */
    build(data: IBundle, dataBeforeUpdate?: IValues): Bundle {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Bundle(fieldsValues.values as IBundle, this);
    }
}