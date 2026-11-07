import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ITranslation } from "./Translation.js";
import Schema from "../schemas/Schema.js";
import _ from 'lodash';
import Translation from "./Translation.js";
import Joi from "joi";
import { consoleError } from "../utils/helper.js";

/**
 * @file The schema of a translation configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 */

/**
 * A Schema that handles translations
 *
 * @export
 * @class TranslationSchema
 * @extends {Schema}
 */
export default class TranslationSchema extends Schema {

    constructor() {
        super("Translation");

        // loading a configuration like a yml to build schema
        this._fields = this.load(Translation.schemaDefinition).fields;
    }

    /**
     *  Builds an Translation instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Translation}
     * @memberof TranslationSchema
     */
    build(data: ITranslation, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Translation {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        const translation =  new Translation(_.omit({...{}, ...fieldsValues.values}, "strings") as ITranslation, this); // there is no field for storing an object with unknown properties. Thats why we omit the strings and add them after validation separately.

        // add strings to Translation
        const stringsValidation = Joi.object().keys({}).pattern(/./, Joi.string());
        const validStrings = stringsValidation.validate(data.strings);

        if (validStrings.error) {
            consoleError("Translation File", validStrings.error);
        } else {
            return translation.setStrings(validStrings.value);
        }
        return translation;
    }
}