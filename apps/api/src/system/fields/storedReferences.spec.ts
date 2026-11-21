import type { IField } from "./Field.js";
import { REFERENCE_FIELD_TYPES } from "herp-types";
import HerpId from "../utils/idProvider/IdProvider.js";
import { followedReference, isReferenceFieldType, storedReference } from "./storedReferences.js";

/**
 * @file The hid a reference value is stored under, from its field definition alone: a single
 * reference takes its declared type with the given id, a referenceMultiple only a type it lists (any
 * content type when it lists none), an asset slot only an asset, a backwards reference only its declared type; a write's preparation pass
 * follows only what a record stores (never a backwards value, never a field that is no reference).
 * The reference field types are the list herp-types shares with the clients, no more and no less.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const HEX = "6aea5f6e8827323d31f755ed";
const TYPE = "Content__prep__type";
const SECRET = "Content__prep__secret";

const field = (fieldType: string, extra: Record<string, unknown> = {}): IField =>
    ({ type: "field", bundle: BUNDLE, name: fieldType, label: fieldType, fieldType, optional: true, ...extra });
const reference = field("reference", { reference: { type: TYPE } });
const multiple = field("referenceMultiple", { references: [{ type: TYPE }, { type: "Content__prep__other" }] });
const asset = field("asset", { assetType: "AssetType.6b0000000000000000000120" });
const backwards = field("referenceBackwards", { reference: { type: SECRET, field: "Field__reference.6aea5f6ab774621a45ad33aa", fieldKey: "holder" } });

describe("storedReference", () => {
    it("takes a single reference as its declared type with the given id, whatever type the value names", () => {
        expect(storedReference(reference, `${SECRET}.${HEX}`)).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(reference, `${TYPE}.${HEX}`)).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(reference, HEX)).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(reference, HEX.toUpperCase())).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(reference, new HerpId(SECRET, HEX))).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(reference, { _hid: `${SECRET}.${HEX}`, title: "populated" })).toEqual({ hid: `${TYPE}.${HEX}` });
    });

    it("takes a referenceMultiple only of a type it lists, in every shape it accepts", () => {
        expect(storedReference(multiple, `${TYPE}.${HEX}`)).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(multiple, { _type: TYPE, _objectId: HEX })).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(multiple, { _hid: `${TYPE}.${HEX}` })).toEqual({ hid: `${TYPE}.${HEX}` });
        expect(storedReference(multiple, `${SECRET}.${HEX}`).refused).toMatch(/Content__prep__secret is not allowed/);
        expect(storedReference(multiple, { _type: SECRET, _objectId: HEX }).refused).toBeDefined();
        expect(storedReference(multiple, HEX).refused).toBeDefined();
    });

    it("takes a referenceMultiple that lists no type of any content type, and nothing else", () => {
        for (const anyContent of [field("referenceMultiple"), field("referenceMultiple", { references: [] })]) {
            expect(storedReference(anyContent, `${SECRET}.${HEX}`)).toEqual({ hid: `${SECRET}.${HEX}` });
            expect(storedReference(anyContent, { _type: TYPE, _objectId: HEX })).toEqual({ hid: `${TYPE}.${HEX}` });
            expect(storedReference(anyContent, `Entity.${HEX}`).refused).toMatch(/Entity is not allowed/);
        }
    });

    it("takes an asset slot only of an asset", () => {
        expect(storedReference(asset, `Content__system__assets.${HEX}`)).toEqual({ hid: `Content__system__assets.${HEX}` });
        expect(storedReference(asset, HEX)).toEqual({ hid: `Content__system__assets.${HEX}` });
        expect(storedReference(asset, `${SECRET}.${HEX}`).refused).toMatch(/holds an asset/);
        expect(storedReference(asset, { _hid: `${SECRET}.${HEX}` }).refused).toBeDefined();
    });

    it("takes a backwards reference only of its declared type", () => {
        expect(storedReference(backwards, `${SECRET}.${HEX}`)).toEqual({ hid: `${SECRET}.${HEX}` });
        expect(storedReference(backwards, HEX)).toEqual({ hid: `${SECRET}.${HEX}` });
        expect(storedReference(backwards, `${TYPE}.${HEX}`).refused).toMatch(/lists records of Content__prep__secret/);
    });

    it("leaves a value without an id, and a field that is no reference, to the field's own validation", () => {
        expect(storedReference(reference, "not an id")).toEqual({});
        expect(storedReference(reference, `${TYPE}.1.2`)).toEqual({});
        expect(storedReference(multiple, ["a list"])).toEqual({});
        expect(storedReference(field("string"), `${TYPE}.${HEX}`)).toEqual({});
        expect(storedReference(field("reference"), `${TYPE}.${HEX}`)).toEqual({});
    });
});

describe("followedReference", () => {
    it("follows what a record stores: a reference, a listed referenceMultiple, an asset", () => {
        expect(followedReference(reference, `${SECRET}.${HEX}`)).toBe(`${TYPE}.${HEX}`);
        expect(followedReference(multiple, `${TYPE}.${HEX}`)).toBe(`${TYPE}.${HEX}`);
        expect(followedReference(asset, HEX)).toBe(`Content__system__assets.${HEX}`);
    });

    it("follows nothing else: a backwards value, a refused type, a field that is no reference, no field", () => {
        expect(followedReference(backwards, `${SECRET}.${HEX}`)).toBeUndefined();
        expect(followedReference(multiple, `${SECRET}.${HEX}`)).toBeUndefined();
        expect(followedReference(field("string"), `${TYPE}.${HEX}`)).toBeUndefined();
        expect(followedReference(undefined, `${TYPE}.${HEX}`)).toBeUndefined();
    });
});

describe("isReferenceFieldType", () => {
    it("names the references and the asset slot", () => {
        expect(["reference", "referenceMultiple", "referenceBackwards", "asset"].every(isReferenceFieldType)).toBe(true);
        expect(["string", "document", "multiple", "unknown", undefined].some(isReferenceFieldType)).toBe(false);
    });

    it("is the list herp-types shares with the clients", () => {
        expect([...REFERENCE_FIELD_TYPES].sort()).toEqual(["asset", "reference", "referenceBackwards", "referenceMultiple"]);
        expect(REFERENCE_FIELD_TYPES.every(isReferenceFieldType)).toBe(true);
    });
});
