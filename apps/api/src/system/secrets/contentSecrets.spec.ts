import { jest } from "@jest/globals";
import type { IValues } from "../fields/BaseCollection.js";
import type Field from "../fields/Field.js";
import type { ISchema } from "../schemas/ISchema.js";
import Schema from "../schemas/Schema.js";
import FieldService from "../fields/FieldService.js";
import FieldDocument from "../fields/fields/FieldDocument.js";
import FieldSecret from "../fields/fields/FieldSecret.js";
import ValidationError from "../schemas/ValidationError.js";
import { assertRequiredSecrets, collectSecretOperations, isSecretFieldPath, secretFields } from "./contentSecrets.js";

/**
 * @file Tests for the secret fields of a content schema: where they are, which operations a payload
 * sends, the required check on create, the refusal inside lists, and the field never storing a value.
 * A list or a keyValue whose items are secrets themselves is found too, and an operation there is
 * refused, also when the schema has no other secret field. This also holds for items given as the
 * hid of a registered field, inside a document or a list, and for a registered document that holds
 * a secret.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const secret = (name: string, optional = true) => ({ type: "field", bundle: BUNDLE, fieldType: "secret", name, label: name, optional });

const schema = () => new Schema("Content__vault__accounts").load({
    label: { type: "field", bundle: BUNDLE, fieldType: "string", name: "label", label: "Label", optional: true },
    password: secret("password", false),
    credentials: { type: "field", bundle: BUNDLE, fieldType: "document", name: "credentials", label: "Credentials", optional: true, fields: { token: secret("token") } },
    accounts: {
        type: "field", bundle: BUNDLE, fieldType: "multiple", name: "accounts", label: "Accounts", optional: true,
        items: { type: "field", bundle: BUNDLE, fieldType: "document", name: "items", label: "Account", fields: { pin: secret("pin") } },
    },
} as unknown as ISchema);

const keyValue = (name: string, items: Record<string, unknown> | string) => ({ type: "field", bundle: BUNDLE, fieldType: "keyValue", name, label: name, optional: true, items });
const multiple = (name: string, items: Record<string, unknown>) => ({ type: "field", bundle: BUNDLE, fieldType: "multiple", name, label: name, optional: true, items });

/** Secrets only as items: of a keyValue, of a list, of a keyValue of lists, and of a keyValue in a list item. */
const itemsFields = {
    label: { type: "field", bundle: BUNDLE, fieldType: "string", name: "label", label: "Label", optional: true },
    codes: keyValue("codes", secret("items")),
    pins: multiple("pins", secret("items", false)),
    codeLists: keyValue("codeLists", multiple("items", secret("items"))),
    rows: multiple("rows", { type: "field", bundle: BUNDLE, fieldType: "document", name: "items", label: "Row", fields: { keys: keyValue("keys", secret("items")) } }),
};
const itemsSchema = () => new Schema("Content__vault__items").load(itemsFields as unknown as ISchema);
const itemsWithPasswordSchema = () => new Schema("Content__vault__itemsWithPassword").load({ ...itemsFields, password: secret("password") } as unknown as ISchema);

/** Registered fields, given by hid as the yml configs give the items of a keyValue. */
const SECRET_REF = "Field__secret.6aed60c7c8c1b66bb275c64b";
const PIN_DOCUMENT_REF = "Field__document.6aed60c77531462c0b020433";
const registered: ReadonlyMap<string, () => Field> = new Map<string, () => Field>([
    [SECRET_REF, () => new FieldSecret({ ...secret("code"), _hid: SECRET_REF } as never)],
    [PIN_DOCUMENT_REF, () => new FieldDocument({ _hid: PIN_DOCUMENT_REF, type: "field", bundle: BUNDLE, fieldType: "document", name: "pinDocument", label: "Pin", optional: true, fields: { pin: secret("pin") } } as never)],
]);
const document = (name: string, fields: Record<string, unknown>) => ({ type: "field", bundle: BUNDLE, fieldType: "document", name, label: name, optional: true, fields });

/** Each shape alone, with no other secret field: the items hid of a keyValue in a document, in a list, and a document hid. */
const refShapes: Array<{ name: string; fields: Record<string, unknown>; path: Array<string>; payload: IValues; refusedAt: Array<string> }> = [
    {
        name: "keyValueInDocument",
        fields: { doc: document("doc", { kv: keyValue("kv", SECRET_REF) }) },
        path: ["doc", "kv"],
        payload: { doc: { kv: { a: { $secret: "set", value: "R-1" } } } } as IValues,
        refusedAt: ["doc", "kv", "a"],
    },
    {
        name: "keyValueInList",
        fields: { rows: multiple("rows", keyValue("items", SECRET_REF)) },
        path: ["rows"],
        payload: { rows: [{ a: { $secret: "set", value: "R-2" } }] } as IValues,
        refusedAt: ["rows", "0", "a"],
    },
    {
        name: "documentRefInDocument",
        fields: { doc: document("doc", { kv: keyValue("kv", PIN_DOCUMENT_REF) }) },
        path: ["doc", "kv"],
        payload: { doc: { kv: { a: { pin: { $secret: "set", value: "R-3" } } } } } as IValues,
        refusedAt: ["doc", "kv", "a", "pin"],
    },
];
const refSchema = (shape: typeof refShapes[number]) => new Schema(`Content__vault__${shape.name}`).load({
    label: { type: "field", bundle: BUNDLE, fieldType: "string", name: "label", label: "Label", optional: true },
    ...shape.fields,
} as unknown as ISchema);

describe("contentSecrets", () => {

    it("finds the secret fields, nested and in lists", () => {
        expect(secretFields(schema())).toEqual([
            { path: ["password"], optional: false, inList: false },
            { path: ["credentials", "token"], optional: true, inList: false },
            { path: ["accounts", "pin"], optional: true, inList: true },
        ]);
        expect(isSecretFieldPath(schema(), ["credentials", "token"])).toBe(true);
        expect(isSecretFieldPath(schema(), ["label"])).toBe(false);
        expect(isSecretFieldPath(schema(), ["accounts", "pin"])).toBe(false);
    });

    it("collects the operations and keeps a returned status out of them", () => {
        const operations = collectSecretOperations(schema(), {
            password: { $secretStatus: "set" },
            credentials: { token: { $secret: "set", value: "tok" } },
        } as IValues);
        expect(operations).toEqual([{ path: ["credentials", "token"], operation: { $secret: "set", value: "tok" } }]);
    });

    it("refuses an operation inside a list item", () => {
        expect(() => collectSecretOperations(schema(), { accounts: [{ pin: { $secret: "set", value: "1234" } }] } as IValues))
            .toThrow(ValidationError);
    });

    it("finds a secret that is the items field of a keyValue, a list or a keyValue of lists", () => {
        expect(secretFields(itemsSchema())).toEqual([
            { path: ["codes"], optional: true, inList: true },
            { path: ["pins"], optional: false, inList: true },
            { path: ["codeLists"], optional: true, inList: true },
            { path: ["rows", "keys"], optional: true, inList: true },
        ]);
        expect(isSecretFieldPath(itemsSchema(), ["codes"])).toBe(false);
        expect(isSecretFieldPath(itemsSchema(), ["codes", "a"])).toBe(false);
    });

    it("refuses an operation on secret items, with and without another secret field", () => {
        const payloads: Array<[IValues, Array<string>]> = [
            [{ codes: { a: { $secret: "set", value: "S-1" } } } as IValues, ["codes", "a"]],
            [{ pins: [{ $secret: "set", value: "S-2" }] } as IValues, ["pins", "0"]],
            [{ codeLists: { a: [{ $secret: "clear" }] } } as IValues, ["codeLists", "a", "0"]],
            [{ rows: [{ keys: { a: { $secret: "set", value: "S-3" } } }] } as IValues, ["rows", "0", "keys", "a"]],
        ];
        for (const build of [itemsSchema, itemsWithPasswordSchema]) {
            for (const [payload, path] of payloads) {
                let error: unknown;
                try {
                    collectSecretOperations(build(), payload);
                } catch (caught) {
                    error = caught;
                }
                expect(error).toBeInstanceOf(ValidationError);
                expect((error as ValidationError).errorText).toBe("This field cannot take a secret here");
                expect((error as ValidationError).path).toEqual(path);
            }
        }
    });

    describe("items given as the hid of a registered field", () => {
        let lookup: ReturnType<typeof jest.spyOn>;

        beforeEach(() => {
            lookup = jest.spyOn(FieldService.getInstance(), "getFieldById")
                .mockImplementation(((id: string) => registered.get(id)?.()) as unknown as FieldService["getFieldById"]);
        });
        afterEach(() => lookup.mockRestore());

        it("finds a secret behind the items hid of a keyValue in a document or a list, and inside a document hid", () => {
            for (const shape of refShapes) {
                expect(secretFields(refSchema(shape))).toEqual([{ path: shape.path, optional: true, inList: true }]);
            }
        });

        it("refuses an operation there, also when the schema has no other secret field", () => {
            for (const shape of refShapes) {
                let error: unknown;
                try {
                    collectSecretOperations(refSchema(shape), shape.payload);
                } catch (caught) {
                    error = caught;
                }
                expect(error).toBeInstanceOf(ValidationError);
                expect((error as ValidationError).errorText).toBe("This field cannot take a secret here");
                expect((error as ValidationError).path).toEqual(shape.refusedAt);
            }
        });
    });

    it("takes a payload without operations on secret items", () => {
        expect(collectSecretOperations(itemsSchema(), { label: "x", codes: {}, pins: [] } as IValues)).toEqual([]);
        const payload = { label: "x" } as IValues;
        expect(() => assertRequiredSecrets(itemsSchema(), payload, collectSecretOperations(itemsSchema(), payload))).not.toThrow();
    });

    it("requires a set for a required secret on create", () => {
        const payload = { label: "x" } as IValues;
        expect(() => assertRequiredSecrets(schema(), payload, collectSecretOperations(schema(), payload))).toThrow(ValidationError);

        const withPassword = { password: { $secret: "set", value: "pw" } } as IValues;
        expect(() => assertRequiredSecrets(schema(), withPassword, collectSecretOperations(schema(), withPassword))).not.toThrow();
    });

    it("never builds a value into the record and refuses a plain text", () => {
        const built = schema().build({ password: { $secret: "set", value: "pw" }, credentials: { token: { $secret: "clear" } } } as IValues);
        expect(built.values).not.toHaveProperty("password");
        expect(JSON.stringify(built.values)).not.toContain("pw");
        expect(() => schema().build({ password: "pw" } as IValues)).toThrow("This value is not valid");
    });

    it("is always sensitive and takes no default", () => {
        expect(new FieldSecret(secret("pw") as never).getDefinition().sensitive).toBe(true);
        expect(() => new FieldSecret({ ...secret("pw"), defaultValue: "x" } as never)).toThrow();
    });
});
