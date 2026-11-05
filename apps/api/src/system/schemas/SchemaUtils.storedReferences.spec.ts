import type { IField } from "../fields/Field.js";
import type { IValues } from "../fields/BaseCollection.js";
import Schema from "./Schema.js";
import ValidationError from "./ValidationError.js";
import { referencesAsStored } from "./SchemaUtils.js";

/**
 * @file A write's preparation pass gets its payload with every reference as the hid it is stored
 * under (referencesAsStored): a single reference as its declared type with the given id, wherever
 * it sits (documents, list items, keyValue entries); a populated record as that hid; a reference of
 * a type its field does not take (referenceMultiple, asset, backwards) refused at its path. A hid
 * held by any other field is data and stays as it is.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const TYPE = "Content__prep__type";
const SECRET = "Content__prep__secret";
const HEX = "6aea5f6e8827323d31f755ed";
const OTHER_HEX = "6aea5f6dd610160fbd1e0950";

const field = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField =>
    ({ type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });
const reference = (name: string): IField => field(name, "reference", { reference: { type: TYPE } });

const schema = new Schema("Content__prep__holder").load({
    text: field("text", "string"),
    ref: reference("ref"),
    doc: field("doc", "document", { fields: { ref: reference("ref"), note: field("note", "string") } }),
    refs: field("refs", "multiple", { items: reference("refs") }),
    rows: field("rows", "multiple", { items: field("row", "document", { fields: { ref: reference("ref") } }) }),
    byKey: field("byKey", "keyValue", { items: reference("byKey") }),
    rm: field("rm", "referenceMultiple", { references: [{ type: TYPE }] }),
    file: field("file", "asset", { assetType: "AssetType.6b0000000000000000000120" }),
    back: field("back", "multiple", { items: field("back", "referenceBackwards", { reference: { type: SECRET, field: "Field__reference.6aea5f6ab774621a45ad33aa", fieldKey: "holder" } }) }),
});

/** The ValidationError `run` throws, or undefined. */
function refusal(run: () => unknown): ValidationError | undefined {
    try {
        run();
        return undefined;
    } catch (error) {
        if (error instanceof ValidationError) {
            return error;
        }
        throw error;
    }
}

describe("referencesAsStored", () => {
    it("takes every reference as its declared type with the given id, wherever it sits", () => {
        const values: IValues = {
            text: `${SECRET}.${HEX}`,
            ref: `${SECRET}.${HEX}`,
            doc: { ref: { _hid: `${SECRET}.${OTHER_HEX}`, title: "populated" }, note: `${SECRET}.${HEX}` },
            refs: [`${SECRET}.${HEX}`, OTHER_HEX],
            rows: [{ ref: `${SECRET}.${HEX}` }],
            byKey: { a: `${SECRET}.${HEX}` },
        };

        const stored = referencesAsStored(schema, values);

        expect(stored).toEqual({
            text: `${SECRET}.${HEX}`,
            ref: `${TYPE}.${HEX}`,
            doc: { ref: `${TYPE}.${OTHER_HEX}`, note: `${SECRET}.${HEX}` },
            refs: [`${TYPE}.${HEX}`, `${TYPE}.${OTHER_HEX}`],
            rows: [{ ref: `${TYPE}.${HEX}` }],
            byKey: { a: `${TYPE}.${HEX}` },
        });
        // Copy-on-write: the payload itself is untouched.
        expect(values.ref).toBe(`${SECRET}.${HEX}`);
        expect((values.doc as IValues).ref).toEqual({ _hid: `${SECRET}.${OTHER_HEX}`, title: "populated" });
    });

    it("comes back as is when every reference already is its stored hid, and leaves a value without an id", () => {
        const values: IValues = { ref: `${TYPE}.${HEX}`, rm: `${TYPE}.${HEX}`, file: `Content__system__assets.${HEX}`, back: [`${SECRET}.${HEX}`] };
        expect(referencesAsStored(schema, values)).toBe(values);

        const garbage: IValues = { ref: "not an id" };
        expect(referencesAsStored(schema, garbage)).toBe(garbage);
    });

    it("refuses a reference of a type its field does not take, at its path", () => {
        expect(refusal(() => referencesAsStored(schema, { rm: `${SECRET}.${HEX}` }))?.path).toEqual(["rm"]);
        expect(refusal(() => referencesAsStored(schema, { file: `${SECRET}.${HEX}` }))?.path).toEqual(["file"]);
        expect(refusal(() => referencesAsStored(schema, { file: { _hid: `${TYPE}.${HEX}` } }))?.path).toEqual(["file"]);
        expect(refusal(() => referencesAsStored(schema, { back: [`${SECRET}.${HEX}`, `${TYPE}.${HEX}`] }))?.path).toEqual(["back", "1"]);
    });
});
