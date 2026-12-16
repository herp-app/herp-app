import { jest } from '@jest/globals';
import { ValidationMode } from "../../schemas/ISchema.js";
import Schema from "../../schemas/Schema.js";
import ValidationError from "../../schemas/ValidationError.js";
import FieldHid, { type IFieldHid } from "./FieldHid.js";

/**
 * @file FieldHid: generates, protects and validates a record's `_hid`. A content record's own
 * `_hid` (the one its schema mints) names the record's own type on every write: a create, an
 * update without a stored hid and a build without a mode refuse one of another type (or none), an
 * update writes the record at its address (its type, the stored hex), and a read takes what is
 * stored. Other hids (a filter's condition, a nested document's or list item's `_hid`, a
 * configuration's, whose hid is its address in its registry) are taken as they come.
 */

describe("FieldHid Tests", () => {
    Date.now = jest.fn(() => Date.parse('2020-02-14T07:00:00.000Z'));

    const fieldConfiguration: IFieldHid = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "hid",
        label: "ID Field",
        idType: "BaseCollection",
        description: "My custom description of this field",
    };

    it("should validate data", async () => {
        const field = new FieldHid(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid as string).toMatch(new RegExp(`BaseCollection.5e464570`));
    });


    it("required field should be optional on update", async () => {
        const field = new FieldHid(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, "BaseCollection.5e464570b8bb5fe826741c97");

        expect(valid).toBe("BaseCollection.5e464570b8bb5fe826741c97");
    });

    
    it("should throw error on invalid data", async () => {
        const field = new FieldHid(fieldConfiguration);

        const data = "BaseCollection.5e464570b8bb5fe82674ol";

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });


    it("should protect the fields value on update", async () => {
        const field = new FieldHid(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.update}, "BaseCollection.5e46457051e6aab371ec6667", "BaseCollection.5e464570b8bb5fe826741c97");
        expect(value1).toEqual("BaseCollection.5e464570b8bb5fe826741c97");
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldHid(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, "BaseCollection.5e464570b8bb5fe826741c97");
        expect(value2).toEqual("BaseCollection.5e464570b8bb5fe826741c97");
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldHid({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, "BaseCollection.5e464570b8bb5fe826741c97");
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldHid(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "BaseCollection.5e46457051e6aab371ec6667", "BaseCollection.5e464570b8bb5fe826741c97");

        expect(valid).toBe("BaseCollection.5e464570b8bb5fe826741c97");
    });


    describe("a content record's own hid", () => {
        const TYPE = "Content__spec__note";
        const HEX = "6aea51d9bf399e0aea160ed8";
        const OWN = `${TYPE}.${HEX}`;
        const FOREIGN = `Content__spec__decoy.${HEX}`;
        const WRITES = [ValidationMode.create, ValidationMode.update];
        const READS = [ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead];
        /** The `_hid` field a content schema mints its records' ids with. */
        const ownHidField = (): FieldHid => new Schema(TYPE).fields._hid as FieldHid;
        const refusal = (run: () => unknown): unknown => {
            try {
                run();
            } catch (error) {
                return error instanceof ValidationError ? { refused: true, path: error.path } : error;
            }
            return { refused: false };
        };

        it("takes a hid of its own type on every write", () => {
            for (const validationMode of WRITES) {
                expect({ validationMode, hid: ownHidField().validate({ validationMode }, OWN) }).toEqual({ validationMode, hid: OWN });
            }
            expect(new Schema(TYPE).build({ _hid: OWN }).values._hid).toBe(OWN);
        });

        it("refuses a hid of another type on a create and on an update without a stored hid, in either form", () => {
            for (const validationMode of WRITES) {
                for (const value of [FOREIGN, { _type: "Content__spec__decoy", _objectId: HEX }, `Entity.${HEX}`]) {
                    expect({ validationMode, value, result: refusal(() => ownHidField().validate({ validationMode }, value)) })
                        .toEqual({ validationMode, value, result: { refused: true, path: ["_hid"] } });
                }
            }
        });

        it("refuses a hid without a type part, which used to become a type of its own", () => {
            expect(refusal(() => ownHidField().validate({ validationMode: ValidationMode.create }, HEX))).toEqual({ refused: true, path: ["_hid"] });
        });

        it("refuses a hid of another type in a build without a mode", () => {
            expect(refusal(() => new Schema(TYPE).build({ _hid: FOREIGN }))).toEqual({ refused: true, path: ["_hid"] });
        });

        it("keeps an update's stored hid, whatever the payload names", () => {
            expect(ownHidField().validate({ validationMode: ValidationMode.update }, FOREIGN, OWN)).toBe(OWN);
            expect(new Schema(TYPE).build({ _hid: FOREIGN }, { _hid: OWN }).values._hid).toBe(OWN);
        });

        it("writes an update of a record stored under another type at its address", () => {
            expect(ownHidField().validate({ validationMode: ValidationMode.update }, undefined, FOREIGN)).toBe(OWN);
            expect(ownHidField().validate({ validationMode: ValidationMode.update }, FOREIGN, FOREIGN)).toBe(OWN);
            expect(new Schema(TYPE).build({}, { _hid: FOREIGN }).values._hid).toBe(OWN);
        });

        it("reads a record stored under another type as it is stored", () => {
            for (const validationMode of READS) {
                expect({ validationMode, hid: ownHidField().validate({ validationMode }, FOREIGN) }).toEqual({ validationMode, hid: FOREIGN });
            }
        });

        it("takes other hids as they come: a filter's condition, a nested document's, a configuration's", () => {
            // A filter condition on `_hid` is a field built from the definition, matching any hid.
            const condition = new FieldHid(ownHidField().getDefinition());
            expect(condition.validate({ validationMode: ValidationMode.create }, FOREIGN)).toBe(FOREIGN);
            // A list item's stable id inside a nested document's schema.
            const nested = new Schema("Field_document_6aea51d903d646a0805f7e91__fields", { generateHid: false }).fields._hid as FieldHid;
            expect(nested.validate({ validationMode: ValidationMode.create }, `Item.${HEX}`)).toBe(`Item.${HEX}`);
            // A configuration is found by its hid in its registry: its hid is its address.
            const configuration = new Schema("Entity").fields._hid as FieldHid;
            expect(configuration.validate({ validationMode: ValidationMode.create }, `Form.${HEX}`)).toBe(`Form.${HEX}`);
        });
    });

});
