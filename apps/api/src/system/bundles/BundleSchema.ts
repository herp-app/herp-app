import type { IValues } from "../fields/BaseCollection.js";
import type { IBundle } from "./Bundle.js";
import Schema from "../schemas/Schema.js";
import Bundle from "./Bundle.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";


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
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("icon", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "icon")));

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