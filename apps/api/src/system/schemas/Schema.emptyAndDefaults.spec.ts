import type { IValues } from "../fields/BaseCollection.js";
import { hidPattern } from "herp-types";
import { ValidationMode } from "./ISchema.js";
import Schema from "./Schema.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldBoolean from "../fields/fields/FieldBoolean.js";
import FieldKeyValue from "../fields/fields/FieldKeyValue.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import FieldDocument from "../fields/fields/FieldDocument.js";
import ValidationError from "./ValidationError.js";

/**
 * @file Spec of how a build treats empty and absent values: a `null` empties a field on an update
 * and, for records (nullEmpties), on a create; a build without defaults leaves an absent key absent
 * but still generates a hid. An empty keyValue counts as no value, so a null on a required keyValue
 * is refused like a null on a required string, and an optional one still empties.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function recordSchema(): Schema {
    return new Schema("BaseCollection")
        .setField("plain", new FieldString({ type: "field", name: "plain", bundle: BUNDLE, fieldType: "string", label: "Plain", optional: true }))
        .setField("withDefault", new FieldString({ type: "field", name: "withDefault", bundle: BUNDLE, fieldType: "string", label: "With default", optional: true, defaultValue: "DEF" }))
        .setField("flag", new FieldBoolean({ type: "field", name: "flag", bundle: BUNDLE, fieldType: "boolean", label: "Flag", optional: true, defaultValue: true }))
        .setField("required", new FieldString({ type: "field", name: "required", bundle: BUNDLE, fieldType: "string", label: "Required" }))
        .setField("map", new FieldKeyValue({ type: "field", name: "map", bundle: BUNDLE, fieldType: "keyValue", label: "Map", optional: true, items: { type: "field", name: "value", bundle: BUNDLE, fieldType: "string", label: "Value" } } as unknown as ConstructorParameters<typeof FieldKeyValue>[0]))
        .setField("tags", new FieldMultiple({ type: "field", name: "tags", bundle: BUNDLE, fieldType: "multiple", label: "Tags", optional: true, items: { type: "field", name: "tag", bundle: BUNDLE, fieldType: "string", label: "Tag" } } as unknown as ConstructorParameters<typeof FieldMultiple>[0]))
        .setField("address", new FieldDocument({
            type: "field", name: "address", bundle: BUNDLE, fieldType: "document", label: "Address", optional: true,
            fields: {
                street: { type: "field", name: "street", bundle: BUNDLE, fieldType: "string", label: "Street", optional: true },
                city: { type: "field", name: "city", bundle: BUNDLE, fieldType: "string", label: "City", optional: true, defaultValue: "Krumbach" },
            },
        } as unknown as ConstructorParameters<typeof FieldDocument>[0]));
}

const STORED: IValues = {
    _hid: "BaseCollection.60225da27a5b7d4bff0bf776",
    plain: "old",
    withDefault: "set",
    flag: false,
    required: "kept",
    map: { a: "1" },
    tags: ["x", "y"],
    address: { street: "Main", city: "Ulm" },
};

describe("a null empties a field of a record", () => {

    it("empties every field type on an update, nested leaves included", () => {
        const update = recordSchema().build(
            { plain: null, withDefault: null, flag: null, map: null, tags: null, address: { street: null } },
            STORED,
            { nullEmpties: true },
        );

        expect(update.values).toEqual({ _hid: STORED._hid, required: "kept", address: { city: "Ulm" } });
    });

    it("lets the strict re-validation without defaults keep the emptied fields empty", () => {
        const schema = recordSchema();
        const update = schema.build({ withDefault: null, flag: null }, STORED, { nullEmpties: true });
        const revalidated = schema.build(update.values, undefined, { nullEmpties: true, applyDefaults: false });

        expect(revalidated.values).not.toHaveProperty("withDefault");
        expect(revalidated.values).not.toHaveProperty("flag");
    });

    it("fills no default on a create and refuses it for a required field", () => {
        const schema = recordSchema();
        const created = schema.build({ required: "r", withDefault: null, flag: null, address: { city: null } }, undefined, { nullEmpties: true });

        expect(created.values).not.toHaveProperty("withDefault");
        expect(created.values).not.toHaveProperty("flag");
        expect(created.values).not.toHaveProperty("address");
        expect(() => schema.build({ required: null }, undefined, { nullEmpties: true })).toThrow(ValidationError);
    });

    it("keeps a protected field on an update", () => {
        const schema = recordSchema().protectField("plain");
        const update = schema.build({ plain: null }, STORED, { nullEmpties: true });

        expect(update.values.plain).toBe("old");
    });

    it("empties on an update without nullEmpties too, while a create without it keeps the null", () => {
        const update = recordSchema().build({ map: null, tags: null }, STORED);
        const created = recordSchema().build({ required: "r", plain: null });

        expect(update.values).not.toHaveProperty("map");
        expect(update.values).not.toHaveProperty("tags");
        expect(created.values.plain).toBeNull();
    });
});

describe("a build without defaults", () => {

    it("leaves an absent key absent when reading, and still generates a missing hid", () => {
        const read = recordSchema().build({ required: "r" }, undefined, { validationMode: ValidationMode.saveRead, applyDefaults: false });

        expect(read.values).not.toHaveProperty("withDefault");
        expect(read.values).not.toHaveProperty("flag");
        expect(read.values._hid).toMatch(hidPattern("BaseCollection"));
    });

    it("leaves nested defaults out as well", () => {
        const read = recordSchema().build({ required: "r", address: { street: "Main" } }, undefined, { validationMode: ValidationMode.saveRead, applyDefaults: false });

        expect(read.values.address).toEqual({ street: "Main" });
    });

    it("still refuses a missing required field in a create-mode re-validation", () => {
        expect(() => recordSchema().build({ plain: "p" }, undefined, { applyDefaults: false })).toThrow(ValidationError);
    });

    it("fills defaults when it is not asked to leave them out", () => {
        const created = recordSchema().build({ required: "r" });

        expect(created.values).toMatchObject({ withDefault: "DEF", flag: true });
    });
});

describe("an empty keyValue counts as no value", () => {

    const mapField = (name: string, optional: boolean): FieldKeyValue => new FieldKeyValue({
        type: "field", name, bundle: BUNDLE, fieldType: "keyValue", label: name, optional,
        items: { type: "field", name: "value", bundle: BUNDLE, fieldType: "string", label: "Value", optional: true },
    } as unknown as ConstructorParameters<typeof FieldKeyValue>[0]);

    function mapSchema(): Schema {
        return new Schema("BaseCollection")
            .setField("required", new FieldString({ type: "field", name: "required", bundle: BUNDLE, fieldType: "string", label: "Required" }))
            .setField("kvReq", mapField("kvReq", false))
            .setField("kvOpt", mapField("kvOpt", true));
    }

    const STORED_MAPS: IValues = {
        _hid: "BaseCollection.60225da27a5b7d4bff0bf776",
        required: "kept",
        kvReq: { a: "1" },
        kvOpt: { b: "2" },
    };

    /** The update, then the strict re-validation without defaults, as ContentService.update runs it. */
    const updateAndRevalidate = (schema: Schema, data: IValues): IValues => {
        const update = schema.build(data, STORED_MAPS, { nullEmpties: true });
        return schema.build(update.values, undefined, { nullEmpties: true, applyDefaults: false }).values;
    };

    const validationError = (run: () => unknown): ValidationError => {
        try {
            run();
        } catch (e) {
            if (e instanceof ValidationError) { return e; }
            throw e;
        }
        throw new Error("the build did not fail");
    };

    it("refuses a null on a required keyValue in the re-validation of the update, like a required string", () => {
        const schema = mapSchema();

        const mapError = validationError(() => updateAndRevalidate(schema, { kvReq: null }));
        const stringError = validationError(() => updateAndRevalidate(schema, { required: null }));

        expect(mapError.errorText).toBe("This field is required");
        expect(mapError.path).toEqual(["kvReq"]);
        expect(mapError.errorText).toBe(stringError.errorText);
    });

    it("refuses a create of a required keyValue with only null entries", () => {
        const error = validationError(() => mapSchema().build({ required: "r", kvReq: { k: null } }, undefined, { nullEmpties: true }));

        expect(error.path).toEqual(["kvReq"]);
    });

    it("still empties an optional keyValue with a null", () => {
        const revalidated = updateAndRevalidate(mapSchema(), { kvOpt: null });

        expect(revalidated.kvOpt ?? {}).toEqual({});
        expect(revalidated.kvReq).toEqual({ a: "1" });
    });
});
