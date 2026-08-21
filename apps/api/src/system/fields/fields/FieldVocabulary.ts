import type { IFieldPreparation, IFieldWithPreparation, IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldVocabulary as IFieldVocabularyBase } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import type { Hid } from "herp-types";
import Joi from "joi";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

export interface IFieldVocabulary extends OverrideKeys<IFieldVocabularyBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/** One term as the vocabulary record stores it. */
interface IVocabularyTerm {
    label?: string;
    active?: boolean;
}

/** What the preparation pass hands to `validate`. */
export interface IPreparedVocabulary {
    /** Terms of the vocabulary, keyed by their stable key. */
    terms: Record<string, IVocabularyTerm>;
}

/**
 * A value from a SHARED, named list whose terms are data (see
 * `system__vocabularies`). Stores the term's stable key.
 *
 * Terms are loaded through the asynchronous preparation pass, because `validate`
 * is synchronous and the list lives in a record. That also gives the semantics
 * we want for free: only WRITES check the term, so deactivating one keeps every
 * existing record readable while stopping new input from using it.
 */
export default class FieldVocabulary extends Field implements IFieldWithPreparation {

    static fieldType: IFieldVocabulary["fieldType"] = "vocabulary";
    static fieldInformation = {
        label: "Selection list (extensible)",
        description: "A value from a shared list that permitted users can extend while entering data",
    };

    public readonly storageType = StorageTypes.String;

    public readonly vocabulary: string;
    declare public readonly defaultValue: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__vocabulary").toString()),
        fieldType: Joi.string().valid("vocabulary").required(),
        vocabulary: Joi.string().required().label("Vocabulary")
            .description("The shared list this field takes its values from. Fields pointing at the same list share its values. Lists are created and curated under Administration > Vocabularies.")
            .meta({
                fieldType: "reference",
                reference: { type: "Content__system__vocabularies" },
            }),
        defaultValue: Joi.string().optional().label("Default value")
            .description("Key of the value preselected on a new record. Note that this is the stored key, not the label."),
        options: Field.schemaOptions.keys({
            allowExtend: Joi.boolean().optional().label("Allow adding values")
                .description("Lets users add a value to the list from within this field instead of only choosing an existing one. They still need the permission to extend vocabularies; this only decides whether the option is offered here at all."),
        }),
    }).id("FieldVocabulary");

    static schema = new SchemaStarter("Field__" + FieldVocabulary.fieldType, FieldVocabulary.schemaRaw);

    constructor(field: IFieldVocabulary) {
        super(field, FieldVocabulary.schema);
        this.vocabulary = field.vocabulary;
    }

    /**
     * Loads the vocabulary's terms so `validate` can check the value against
     * them. Returns `undefined` when the vocabulary does not exist (yet) —
     * validation then accepts the value rather than blocking a write on a
     * missing list.
     */
    public async prepare(_preparation: IFieldPreparation): Promise<IPreparedVocabulary | undefined> {
        if (!this.vocabulary) return undefined;

        // Lazily imported: ContentService pulls in the schema/field stack, so a
        // static import would close a cycle back onto this module.
        const { default: ContentService } = await import("../../content/ContentService.js");
        const { default: FilterService } = await import("../../filters/FilterService.js");

        try {
            const contentService = ContentService.getInstance();

            // The setting is a REFERENCE, so it normally holds the record's hid.
            // A plain name is still accepted: fields configured before the
            // setting became a reference carry one, and a name is what a yml
            // config is most likely to be written with by hand.
            const isHid = this.vocabulary.includes(".");
            const record = isHid
                ? await contentService.getByHerpId(new HerpId(this.vocabulary))
                : (await contentService.get("system", "vocabularies", {
                    // Built from the filter schema, not hand-written: a plain
                    // object has no `values`, and the adapter then reads an
                    // empty filter.
                    filter: FilterService.getInstance()
                        .getFilterSchema(contentService.getContentSchemaByName("system", "vocabularies"))
                        .build({ fields: { name: { $eq: this.vocabulary } } }),
                    limit: 1,
                }))?.data?.[0];

            const terms = record?.values?.terms;
            if (!terms || typeof terms !== "object") return undefined;
            return { terms: terms as Record<string, IVocabularyTerm> };
        } catch {
            return undefined;
        }
    }

    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;

        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }
        if (validationMode === ValidationMode.update && this._protected && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }
        if (this._forbidden && validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }
        if (this._forbidden) {
            return undefined;
        }
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined
            && value === undefined
            && valueBeforeUpdate === undefined
        ) {
            return this.defaultValue;
        }
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        let joi = Joi.string();
        if (
            [ValidationMode.update, ValidationMode.saveLoad, ValidationMode.saveRead].indexOf(validationMode) === -1
            && this.optional !== true
        ) {
            joi = joi.required();
        } else {
            joi = joi.allow("", null);
        }

        const joiValidation = joi.validate(value);
        if (joiValidation.error) {
            throw new ValidationError({
                path: this._path,
                message: joiValidation.error.details[0].message,
            });
        }

        const key = joiValidation.value as string | undefined | null;
        if (!key) return key === null ? undefined : key;

        // Only AUTHORING checks the term: a stored value must stay readable even
        // after its term was deactivated or the vocabulary was renamed.
        const isAuthoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;
        const prepared = validationOptions.prepared?.get(this._path.join("/")) as IPreparedVocabulary | undefined;

        if (isAuthoring && prepared) {
            const term = prepared.terms[key];
            if (!term) {
                throw new ValidationError({
                    path: this._path,
                    message: `"${key}" is not a value of the vocabulary "${this.vocabulary}".`,
                    schemaName: this.name,
                });
            }
            if (term.active === false && key !== valueBeforeUpdate) {
                throw new ValidationError({
                    path: this._path,
                    message: `"${term.label ?? key}" is no longer offered and cannot be selected.`,
                    schemaName: this.name,
                });
            }
        }

        return key;
    }

    public getDefinition(): IFieldVocabulary {
        return {
            ...super.getDefinition(),
            fieldType: FieldVocabulary.fieldType,
            vocabulary: this.vocabulary,
            defaultValue: this.defaultValue,
        };
    }
}
