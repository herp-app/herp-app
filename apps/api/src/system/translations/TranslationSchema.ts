import { IValues } from "../fields/BaseCollection";
import Schema from "../schemas/Schema";
import Translation from "./Translation";
import * as _ from "lodash";
import * as Joi from 'joi';
import { consoleError } from "../utils/helper";
import { ITranslation } from "herp-types";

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
    build(data: ITranslation, dataBeforeUpdate?: IValues): Translation {
        const fieldsValues = super.build(data, dataBeforeUpdate);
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