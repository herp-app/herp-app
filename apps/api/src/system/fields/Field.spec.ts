import Field, { type IField } from "./Field.js";
import fieldClasses, { getFieldInstance, type IFields } from "./fields/index.js";
import FieldDocument from "./fields/FieldDocument.js";
import type { IValues } from "./BaseCollection.js";
import SchemaStarter from "../schemas/SchemaStarter.js";
import ValidationError from "../schemas/ValidationError.js";
import { StorageTypes } from "../../adapters/MongoAdapter.js";
import FieldString from "./fields/FieldString.js";
import FieldNumber from "./fields/FieldNumber.js";

/**
 * @file Unit tests of the abstract Field base: its shared attributes, refusal of an invalid
 * configuration, forbidding a field and the hid shape of the default widgets. They also hold the
 * key `feature`, which names the feature a field belongs to: the base declares it for every field
 * type, a build keeps a Feature hid and refuses any other value, an update never changes a stored
 * value, and the definition of a field never holds its own key. An inner field that is written
 * inline in a document or a multiple field may carry the key in its own definition. The host keeps
 * it where its yml holds it. If an inner field has a `feature` value that is not a Feature hid, the
 * host field fails to load.
 */

// creates a test class to test the abstract class
class FieldTest extends Field {
    validate(): unknown { return undefined; }
    public readonly storageType = StorageTypes.String;
}

describe("Field Tests", () => {

    const fieldConfiguration: IField = {
        label: "Test Field",
        type: "field",
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "string",
        description: "My custom description of this field",
    };

    const fieldConfigurationSchema = Field.schemaRaw;

    const schema =  new SchemaStarter("Field", fieldConfigurationSchema);

    it("should setup attributes", async () => {
        const field = new FieldTest(fieldConfiguration, schema);

        expect(field.label).toEqual(fieldConfiguration.label);
        expect(field.description).toEqual(fieldConfiguration.description);
        expect(field.optional).toBeFalsy();
        expect(field.defaultValue).toBeUndefined();
    });


    it("should not load invalid configuration", async () => {
        expect(() => {
            // @ts-expect-error
            new FieldTest({jon: "doe"}, schema);
        }).toThrow();
    });

    it("should forbid the field", async () => {
        const field = new FieldTest(fieldConfiguration, schema);
        field.forbid();
        expect(field.forbidden).toBeTruthy();
    });

    // The pattern had an unescaped dot, so any character between type and id passed.
    it("takes only a FieldWidget hid as default widget", () => {
        const widget = "FieldWidget.67ce1a01b3f4e7a1c0d5e020";
        const field = new FieldTest({ ...fieldConfiguration, defaultInputWidget: widget, defaultDisplayWidget: widget }, schema);
        expect(field.defaultInputWidget).toBe(widget);
        expect(field.defaultDisplayWidget).toBe(widget);

        for (const invalid of [
            "FieldWidget_67ce1a01b3f4e7a1c0d5e020",
            "FieldWidgetX67ce1a01b3f4e7a1c0d5e020",
            "FieldWidgetType.67ce1a01b3f4e7a1c0d5e020",
            "FieldWidget.67CE1A01B3F4E7A1C0D5E020",
            "xFieldWidget.67ce1a01b3f4e7a1c0d5e020",
        ]) {
            expect(() => new FieldTest({ ...fieldConfiguration, defaultInputWidget: invalid }, schema)).toThrow();
            expect(() => new FieldTest({ ...fieldConfiguration, defaultDisplayWidget: invalid }, schema)).toThrow();
        }
    });



    describe("prefix and suffix with context pills", () => {
        const PILL = "{{context(contentValues:/article/code;defaultValue:)}}";
        const STORE_CONTEXT = { mode: "store", allowed: ["context"] };

        /** The sub-field definitions of the `options` document of a definition. */
        const optionFields = (definition: ReturnType<SchemaStarter["getDefinition"]>): Record<string, { expressions?: unknown }> =>
            (definition.options as unknown as { fields: Record<string, { expressions?: unknown }> }).fields;

        it("carries store-mode context expressions on the prefix and suffix definition", () => {
            const fields = optionFields(schema.getDefinition());
            expect(fields.prefix.expressions).toEqual(STORE_CONTEXT);
            expect(fields.suffix.expressions).toEqual(STORE_CONTEXT);
        });

        it("keeps the expressions in field types that add their own options", () => {
            for (const fieldClass of [FieldString, FieldNumber]) {
                const fields = optionFields(fieldClass.schema.getDefinition());
                expect(fields.prefix.expressions).toEqual(STORE_CONTEXT);
                expect(fields.suffix.expressions).toEqual(STORE_CONTEXT);
            }
        });

        it("keeps a stored pill when an update of the field config leaves the options out", () => {
            const stored = { ...fieldConfiguration, _hid: "Field__string.5e464570b8bb5fe826741c97", options: { prefix: PILL, suffix: PILL } };
            const built = schema.build({ label: "Renamed" } as unknown as Parameters<SchemaStarter["build"]>[0], stored as unknown as Parameters<SchemaStarter["build"]>[1]).values as unknown as IField;
            expect(built.label).toBe("Renamed");
            expect(built.options?.prefix).toBe(PILL);
            expect(built.options?.suffix).toBe(PILL);
        });

        it("keeps a pill sent in the field config unchanged", () => {
            const field = new FieldTest({ ...fieldConfiguration, options: { prefix: PILL, suffix: "pcs" } }, schema);
            expect(field.options.prefix).toBe(PILL);
            expect(field.options.suffix).toBe("pcs");
        });
    });

    // A field of a bundle names the feature it belongs to in `feature`, the way it names its bundle.
    describe("the key feature", () => {
        // Both hex parts come from `herp-cli hid`.
        const HEX = "6b0cd72a5913e07f7973878c";
        const FEATURE = `Feature.${HEX}`;
        const OTHER_FEATURE = "Feature.6b0cd72a18cd11c1ec2c9f41";
        const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

        /** Values that are no hid of a feature. A field takes the whole hid in lower case only. */
        const NO_FEATURE_HIDS: ReadonlyArray<[title: string, value: unknown]> = [
            ["a name", "tracking"],
            ["a hid that is too short", "Feature.6b0c"],
            ["a hid that is too long", `${FEATURE}0`],
            ["upper-case hex", `Feature.${HEX.toUpperCase()}`],
            ["a hid of another type", `Entity.${HEX}`],
            ["a type that only ends like Feature", `xFeature.${HEX}`],
            ["an underscore for the dot", `Feature_${HEX}`],
            ["any character for the dot", `FeatureX${HEX}`],
            ["a number", 7],
            ["a document", { _hid: FEATURE }],
        ];

        /** The key of built values: its value, or "no key". */
        function keyOf(values: Readonly<IValues>): unknown {
            return "feature" in values ? values.feature : "no key";
        }

        /** What a build of a field schema holds for the key. `before` makes it an update. */
        function builtKey(fieldSchema: SchemaStarter, data: IValues, before?: Readonly<IValues>): unknown {
            return keyOf(fieldSchema.build({ ...data }, before ? { ...before } : undefined).values);
        }

        /** A fresh schema of the base. Only the constructor of a field protects a key in it. */
        function freshSchema(): SchemaStarter {
            return new SchemaStarter("Field", Field.schemaRaw);
        }

        /** The stored values of a field of the feature, and the schema its constructor prepared. */
        function storedOfFeature(): { fieldSchema: SchemaStarter; stored: IValues } {
            const fieldSchema = freshSchema();
            const stored = new FieldTest({ ...fieldConfiguration, feature: FEATURE }, fieldSchema).cloneValues();
            return { fieldSchema, stored };
        }

        /** The stored values of a field of the core, and the schema its constructor prepared. */
        function storedOfCore(): { fieldSchema: SchemaStarter; stored: IValues } {
            const fieldSchema = freshSchema();
            const stored = new FieldTest({ ...fieldConfiguration }, fieldSchema).cloneValues();
            return { fieldSchema, stored };
        }

        /** The paths of every key `feature` in a value, at any depth. */
        function featureKeysIn(value: unknown, path: Array<string> = []): Array<string> {
            if (!value || typeof value !== "object") {
                return [];
            }
            return Object.entries(value as Record<string, unknown>).flatMap(([key, inner]) => [
                ...(key === "feature" ? [[...path, key].join(".")] : []),
                ...featureKeysIn(inner, [...path, key]),
            ]);
        }

        it("is declared by the base right after bundle", () => {
            const keys = Object.keys(Field.schemaRaw.describe().keys);
            expect(keys[keys.indexOf("bundle") + 1]).toBe("feature");
        });

        it("is an optional reference to a Feature in the form schema of a field, without a default and without a widget", () => {
            const definition = freshSchema().getDefinition().feature;
            expect(definition).toMatchObject({ name: "feature", label: "Feature", fieldType: "reference", optional: true, reference: { type: "Feature" } });
            expect(definition).not.toHaveProperty("defaultValue");
            expect(definition).not.toHaveProperty("defaultInputWidget");
            expect(definition).not.toHaveProperty("defaultDisplayWidget");
        });

        it.each(fieldClasses.map((fieldClass) => [fieldClass.fieldType, fieldClass] as const))("the field type %s knows the key by the rule of the base", (_fieldType, fieldClass) => {
            expect(Object.keys(fieldClass.schemaRaw.describe().keys)).toContain("feature");
            // No field type declares the key again in its own way.
            expect(fieldClass.schemaRaw.extract("feature").describe()).toEqual(Field.schemaRaw.extract("feature").describe());
        });

        it("a build keeps the hid of a feature", () => {
            expect(builtKey(freshSchema(), { ...fieldConfiguration, feature: FEATURE })).toBe(FEATURE);
            expect(new FieldTest({ ...fieldConfiguration, feature: FEATURE }, freshSchema()).values.feature).toBe(FEATURE);
        });

        it("a build without the key adds none: a field of the core has no key and no default", () => {
            expect(builtKey(freshSchema(), fieldConfiguration)).toBe("no key");
            expect(keyOf(new FieldTest({ ...fieldConfiguration }, freshSchema()).values)).toBe("no key");
        });

        it("a build drops an empty key: null and an empty text name no feature", () => {
            expect(builtKey(freshSchema(), { ...fieldConfiguration, feature: null })).toBe("no key");
            expect(builtKey(freshSchema(), { ...fieldConfiguration, feature: "" })).toBe("no key");
        });

        it.each(NO_FEATURE_HIDS)("refuses %s, which is no hid of a feature", (_title, value) => {
            expect(() => freshSchema().build({ ...fieldConfiguration, feature: value })).toThrow(ValidationError);
            // The constructor is what a load runs: the field is not made.
            expect(() => new FieldTest({ ...fieldConfiguration, feature: value }, freshSchema())).toThrow(ValidationError);
        });

        it("is protected by the constructor of a field: an update keeps the stored value, whatever the save sends", () => {
            const { fieldSchema, stored } = storedOfFeature();
            const saved = { ...fieldConfiguration, label: "Saved" };
            const saves: ReadonlyArray<[title: string, sent: IValues]> = [
                ["no key", saved],
                ["null", { ...saved, feature: null }],
                ["an empty text", { ...saved, feature: "" }],
                ["another Feature hid", { ...saved, feature: OTHER_FEATURE }],
                // The stored value is put back before the build looks at the sent one.
                ["a value that is no hid", { ...saved, feature: "tracking" }],
            ];

            for (const [title, sent] of saves) {
                const built = fieldSchema.build({ ...sent }, { ...stored }).values;
                expect({ save: title, label: built.label, feature: keyOf(built) }).toEqual({ save: title, label: "Saved", feature: FEATURE });
            }
        });

        // No rule of the key: every protected field takes a first value and keeps it. A first value
        // from a client is a known gap until the designer gets a picker for the key.
        it("a protected field is written once: an update of a field without the key takes a first value, and no empty one", () => {
            const { fieldSchema, stored } = storedOfCore();
            expect(builtKey(fieldSchema, { ...fieldConfiguration, feature: FEATURE }, stored)).toBe(FEATURE);
            expect(builtKey(fieldSchema, { ...fieldConfiguration }, stored)).toBe("no key");
            expect(builtKey(fieldSchema, { ...fieldConfiguration, feature: null }, stored)).toBe("no key");
            expect(builtKey(fieldSchema, { ...fieldConfiguration, feature: "" }, stored)).toBe("no key");
        });

        it("an update of a field without the key refuses a first value that is no hid of a feature", () => {
            const { fieldSchema, stored } = storedOfCore();
            expect(() => fieldSchema.build({ ...fieldConfiguration, feature: "tracking" }, { ...stored })).toThrow(ValidationError);
            expect(() => fieldSchema.build({ ...fieldConfiguration, feature: `Feature.${HEX.toUpperCase()}` }, { ...stored })).toThrow(ValidationError);
        });

        it("the definition of a field never holds the key: a copy of it in an entity or a document carries no membership", () => {
            const field = new FieldTest({ ...fieldConfiguration, feature: FEATURE }, freshSchema());
            expect(field.values.feature).toBe(FEATURE);
            expect(featureKeysIn(field.getDefinition())).toEqual([]);
        });

        describe("on a field of a real type", () => {

            /** A field definition as a yml holds it. Every call gives a new one, because a field keeps the object it is made from. */
            function inline(fieldType: string, name: string): IField {
                return { type: "field", fieldType, bundle: BUNDLE, name, label: name };
            }

            /** Fields of the feature, by a title: plain ones, and ones built from inner fields. */
            const REAL: ReadonlyArray<[title: string, definition: () => IValues, inner: Array<string>]> = [
                ["string", () => inline("string", "note"), []],
                ["boolean", () => inline("boolean", "done"), []],
                ["reference", () => ({ ...inline("reference", "owner"), reference: { type: "Entity" } }), []],
                ["document with inner fields", () => ({ ...inline("document", "address"), fields: { street: inline("string", "street"), open: inline("boolean", "open") } }), ["fields"]],
                ["multiple with an item field", () => ({ ...inline("multiple", "tags"), items: inline("string", "tag") }), ["items"]],
                [
                    "multiple of documents",
                    () => ({ ...inline("multiple", "rows"), items: { ...inline("document", "row"), fields: { text: inline("string", "text") } } }),
                    ["items"],
                ],
            ];

            /** The definition with the key right after `bundle`, where a writer puts it. */
            function ofFeature(definition: IValues, feature: unknown = FEATURE): IFields {
                const copy: IValues = {};
                for (const [key, value] of Object.entries(definition)) {
                    copy[key] = value;
                    if (key === "bundle") {
                        copy.feature = feature;
                    }
                }
                return copy as IFields;
            }

            describe.each(REAL)("%s", (_title, definition, inner) => {

                it("holds the key, and no inner field gains one", () => {
                    const field = getFieldInstance(ofFeature(definition()));
                    expect(featureKeysIn(field.cloneValues())).toEqual(["feature"]);
                    for (const key of inner) {
                        expect(featureKeysIn((field.values as IValues)[key])).toEqual([]);
                    }
                });

                it("has a definition without the key, at every depth", () => {
                    const field = getFieldInstance(ofFeature(definition()));
                    expect(featureKeysIn(field.getDefinition())).toEqual([]);
                });

                it("keeps the stored value through an update that sends no key, null or another hid", () => {
                    const field = getFieldInstance(ofFeature(definition()));
                    const saves: ReadonlyArray<[title: string, sent: IValues]> = [
                        ["no key", { ...definition(), label: "Saved" }],
                        ["null", { ...ofFeature(definition(), null), label: "Saved" }],
                        ["another Feature hid", { ...ofFeature(definition(), OTHER_FEATURE), label: "Saved" }],
                    ];

                    for (const [title, sent] of saves) {
                        const built = field.schema.build(sent, field.cloneValues()).values;
                        expect({ save: title, label: built.label, feature: keyOf(built) }).toEqual({ save: title, label: "Saved", feature: FEATURE });
                        // The field made from the build still holds the key at the top only.
                        expect(featureKeysIn(getFieldInstance(built as IFields).cloneValues())).toEqual(["feature"]);
                    }
                });

                it("is refused with a value that is no hid of a feature", () => {
                    expect(() => getFieldInstance(ofFeature(definition(), "tracking"))).toThrow(ValidationError);
                    expect(() => getFieldInstance(ofFeature(definition(), `Feature.${HEX.toUpperCase()}`))).toThrow(ValidationError);
                });
            });

            // An inner field is written inline in the yml of its host. It is no document of its own,
            // so the key means nothing there. Nothing takes it out either: these rows hold what a
            // host does today with an inner field that carries the key.
            describe("an inner field that holds the key in its own definition", () => {

                /** An inner string field as a yml holds it inline, with the key. */
                function innerOfFeature(name: string, feature: unknown = FEATURE): IValues {
                    return { ...inline("string", name), feature };
                }

                /** A document field of the core with the inner field `street`. */
                function documentWith(street: IValues): IFields {
                    return { ...inline("document", "address"), fields: { street } } as IFields;
                }

                /** A multiple field of the core with this item field. */
                function multipleOf(items: IValues): IFields {
                    return { ...inline("multiple", "tags"), items } as IFields;
                }

                it("a document keeps the inner key where its yml holds it, and gains no key of its own", () => {
                    const field = getFieldInstance(documentWith(innerOfFeature("street")));
                    expect(featureKeysIn(field.cloneValues())).toEqual(["fields.street.feature"]);
                    // A document hands its inner definitions on as they are stored.
                    expect(featureKeysIn(field.getDefinition())).toEqual(["fields.street.feature"]);
                });

                it("the field a document builds from the inner definition has a definition without the key", () => {
                    const field = getFieldInstance(documentWith(innerOfFeature("street")));
                    if (!(field instanceof FieldDocument)) {
                        throw new Error("a document definition makes a document field");
                    }
                    expect(Object.keys(field.getSubSchema().getDefinition())).toContain("street");
                    expect(featureKeysIn(field.getSubSchema().getDefinition())).toEqual([]);
                });

                it("a multiple keeps the key of its item in its values, and builds the definition of the item again without it", () => {
                    const field = getFieldInstance(multipleOf(innerOfFeature("tag")));
                    expect(featureKeysIn(field.cloneValues())).toEqual(["items.feature"]);
                    expect(featureKeysIn(field.getDefinition())).toEqual([]);
                });

                it("an inner value that is no hid of a feature refuses the host", () => {
                    const refusal = '"Feature" with value "tracking" fails to match the required pattern';
                    expect(() => getFieldInstance(documentWith(innerOfFeature("street", "tracking")))).toThrow(refusal);
                    expect(() => getFieldInstance(multipleOf(innerOfFeature("tag", "tracking")))).toThrow(refusal);
                });

                it("an empty inner key refuses nothing", () => {
                    for (const empty of [null, ""]) {
                        expect(() => getFieldInstance(documentWith(innerOfFeature("street", empty)))).not.toThrow();
                        expect(() => getFieldInstance(multipleOf(innerOfFeature("tag", empty)))).not.toThrow();
                    }
                });
            });
        });
    });

});
