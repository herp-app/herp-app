import type { IFieldPreparation, IFieldWithPreparation, IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldVocabulary as IFieldVocabularyBase } from "herp-types";
import { fieldTypeOf } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import type { Hid } from "herp-types";
import Joi from "joi";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

/**
 * @file The vocabulary field type. Its value is the key of a term from a shared list that users can
 * extend. Only writes check the term.
 */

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
 * Whether a vocabulary setting addresses its record by hid rather than by name.
 *
 * "Contains a dot" is not enough: a name is rejected with a dot on creation
 * nowadays, but older records and hand-written yml configs are not — and
 * mistaking such a name for a hid would silently resolve to nothing, so its
 * fields would never have their terms checked. Only the real hid shape (type
 * prefix plus a 24-hex object id) counts as one.
 */
export function isVocabularyHid(value: string): boolean {
    return /^[A-Za-z][A-Za-z0-9_]*\.[0-9a-fA-F]{24}$/.test(value);
}

/**
 * A value from a SHARED, named list whose terms are data (see
 * `system__vocabularies`). Stores the term's stable key.
 *
 * Terms are loaded through the asynchronous preparation pass, because `validate`
 * is synchronous and the list lives in a record. That also gives the semantics
 * we want for free: only WRITES check the term, so deactivating one keeps every
 * existing record readable while stopping new input from using it.
 *
 * Preparation reaches NESTED instances too — `Schema.prepare` recurses into
 * container fields (document/block/multiple/keyValue), so a vocabulary field
 * inside an embedded structure gets its terms checked on writes like a
 * top-level one. Only a subtree without any values is skipped, which cannot
 * carry a term to check anyway.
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
                .description("Enabled unless switched off: users with the permission to extend vocabularies can add a value to the list from within this field. Disable to restrict this field to choosing an existing value."),
            allowedTerms: Joi.array().items(Joi.string().meta({ fieldType: "vocabulary" })).optional().label("Allowed values")
                .description("A curated subset of the vocabulary this field accepts - leave empty for every value. The stored keys stay the shared vocabulary keys, so records remain comparable; an inheriting entry may only narrow a set restriction further.")
                .meta({ bindSetting: { from: "vocabulary", into: "items.vocabulary" } }),
        }),
    }).id("FieldVocabulary");

    static schema = new SchemaStarter(fieldTypeOf(FieldVocabulary.fieldType), FieldVocabulary.schemaRaw);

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
        if (!this.vocabulary) { return undefined; }

        // Lazily imported: ContentService pulls in the schema/field stack, so a
        // static import would close a cycle back onto this module.
        const { default: ContentService } = await import("../../content/ContentService.js");
        const { default: FilterService } = await import("../../filters/FilterService.js");

        try {
            const contentService = ContentService.getInstance();

            // The setting is a REFERENCE, so it normally holds the record's hid.
            // A plain name is still accepted: fields configured before the
            // setting became a reference carry one, and a name is what a yml
            // config is most likely to be written with by hand. Only the real
            // hid shape counts as one — a merely dotted name has to fall
            // through to the name lookup instead of resolving to nothing.
            const isHid = isVocabularyHid(this.vocabulary);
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
            if (!terms || typeof terms !== "object") { return undefined; }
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
        let valueToValidate = value;
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined
            && value === undefined
            && valueBeforeUpdate === undefined
        ) {
            // Not returned as-is: the default is a configured key like any other
            // input and passes the same term check below — a typo in the
            // configuration must not slip into every new record.
            valueToValidate = this.defaultValue;
        }
        if (validationOptions.keepEmptyValues && valueToValidate === null) {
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

        const joiValidation = joi.validate(valueToValidate);
        if (joiValidation.error) {
            throw new ValidationError({
                path: this._path,
                message: joiValidation.error.details[0].message,
            });
        }

        const key = joiValidation.value as string | undefined | null;
        if (!key) { return key === null ? undefined : key; }

        // Only AUTHORING checks the term: a stored value must stay readable even
        // after its term was deactivated or the vocabulary was renamed.
        const isAuthoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;

        // The curated subset is CONFIG-level and needs no loaded terms, so it
        // holds even where the vocabulary itself could not be resolved (e.g.
        // inside a runtime schema). What the record already stores stays
        // writable, as with retired terms. An EMPTY subset means unset — the
        // settings form emits an empty list for an untouched picker.
        const allowedTerms = (this.options as { allowedTerms?: Array<string> } | undefined)?.allowedTerms;
        if (isAuthoring && Array.isArray(allowedTerms) && allowedTerms.length > 0 && !allowedTerms.includes(key) && key !== valueBeforeUpdate) {
            throw new ValidationError({
                path: this._path,
                message: `"${key}" is not offered for this field.`,
                schemaName: this.name,
            });
        }

        const prepared = validationOptions.prepared?.get(this._path.join("/")) as IPreparedVocabulary | undefined;

        if (isAuthoring && prepared) {
            const term = prepared.terms[key];
            // What the record ALREADY stores stays writable even when its term
            // is unknown or retired — swapping the vocabulary or curating it
            // must never lock existing records out of unrelated updates.
            if (!term && key !== valueBeforeUpdate) {
                throw new ValidationError({
                    path: this._path,
                    message: `"${key}" is not a value of the vocabulary "${this.vocabulary}".`,
                    schemaName: this.name,
                });
            }
            if (term && term.active === false && key !== valueBeforeUpdate) {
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
