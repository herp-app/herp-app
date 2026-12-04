import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IBundle } from "./Bundle.js";
import Schema from "../schemas/Schema.js";
import Bundle from "./Bundle.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import ValidationError from "../schemas/ValidationError.js";
import { requirementProblems, withoutNullRequires } from "../features/requirements.js";
import { requiresField } from "../features/requiresField.js";

/**
 * @file The schema of a bundle configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back). `requires` says what the core of the bundle
 * needs from other bundles. A broken list is refused before the build, on the raw data: the build
 * would drop an unknown key of an entry without a word. An empty `requires:` key of a yml (null) is
 * no list. Only an update build keeps the null, there it empties the field.
 */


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
        this.setField("requires", requiresField("What the core of the bundle needs: cores and features of other bundles"));

    }


    /**
     * Builds a Bundle instance containing this schema and the given data
     *
     * @param {*} data
     * @return {*}  {Bundle}
     * @memberof BundleSchema
     */
    build(data: IBundle, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Bundle {
        // A bundle without a hid yet cannot be named by its own list.
        const self = data?._hid ? { bundle: String(data._hid) } : undefined;
        const problems = requirementProblems(data?.requires, self);
        if (problems.length) {
            throw new ValidationError({ path: ["requires"], message: problems.join("; ") });
        }
        // An update gets the data as sent: there a null empties the list.
        const fieldsValues = super.build(dataBeforeUpdate ? data : withoutNullRequires(data), dataBeforeUpdate, options);
        return new Bundle(fieldsValues.values as IBundle, this);
    }
}