import type { ITranslation as ITranslationBase, ITranslationStrings } from "herp-types";
import type { ISchema } from "../schemas/ISchema.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import TranslationSchema from "./TranslationSchema.js";

export interface ITranslation extends OverrideKeys<ITranslationBase, {}> {}

/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Translation
 * @extends {BaseCollection}
 */
export default class Translation extends BaseCollection {

    static schemaDefinition: ISchema = {
        type: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "type",
            label: "Type",
        },
        language: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "language",
            label: "Language",
        },
        // Optional: system-level translation files live outside any bundle. A bundled translation
        // needs it so bundle capture picks it up and ensureTranslation can find the right file.
        bundle: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "bundle",
            label: "Bundle",
            optional: true,
        },
    };


    public readonly language: string;
    
    declare protected _schema: TranslationSchema;
    declare protected _values: ITranslation;
    public get values(): ITranslation {
        return this._values;
    }

    protected _strings: ITranslationStrings = {};

    constructor(values: ITranslation, schema: TranslationSchema) {
        super(values, schema);
        this.language = this.values.language;
    }


    public get schema(): TranslationSchema {
        return this._schema;
    }

    public get strings(): ITranslationStrings {
        return this._strings;
    }

    public setStrings(strings: ITranslationStrings): Translation {
        this._strings = {...strings, ...this._strings};
        this._values.strings = this._strings;
        return this;
    }

}