import type { IValues } from "../fields/BaseCollection.js";
import type { ISchema } from "../schemas/ISchema.js";
import Schema from "../schemas/Schema.js";
import FieldSecret from "../fields/fields/FieldSecret.js";
import ValidationError from "../schemas/ValidationError.js";
import { assertRequiredSecrets, collectSecretOperations, isSecretFieldPath, secretFields } from "./contentSecrets.js";

/**
 * @file Tests for the secret fields of a content schema: where they are, which operations a payload
 * sends, the required check on create, the refusal inside lists, and the field never storing a value.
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
