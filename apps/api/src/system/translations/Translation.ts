import BaseCollection, { IValues } from "../fields/BaseCollection";
import { ISchema } from "../schemas/ISchema";
import TranslationSchema from "./TranslationSchema";


export interface ITranslationStrings {
    [keys: string]: string;
}

export interface ITranslation extends IValues {
    type: "translation" | "untranslated";
    language: string;
    strings: ITranslationStrings;
}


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
    };


    public readonly language: string;
    
    protected _schema: TranslationSchema;
    protected _values: ITranslation;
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