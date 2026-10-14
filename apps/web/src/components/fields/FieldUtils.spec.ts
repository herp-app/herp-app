import type { IField } from "herp-types";
import { FormValidationModes } from "herp-types";
import { isFieldInputDisabled } from "./FieldUtils";

function field(flags: { disabled?: boolean; protected?: boolean }): Pick<IField, "options" | "protected"> {
    return { protected: flags.protected, options: flags.disabled ? { disabled: true } : {} };
}

describe("isFieldInputDisabled", () => {
    it("locks a write-once field on a saved record only: a create form still sets it", () => {
        expect(isFieldInputDisabled(field({ protected: true }), { mode: FormValidationModes.edit })).toBe(true);
        expect(isFieldInputDisabled(field({ protected: true }), { mode: FormValidationModes.create })).toBe(false);
    });

    it("locks a disabled field in create and edit forms alike", () => {
        expect(isFieldInputDisabled(field({ disabled: true }), { mode: FormValidationModes.create })).toBe(true);
        expect(isFieldInputDisabled(field({ disabled: true }), { mode: FormValidationModes.edit })).toBe(true);
    });

    it("keeps every field usable in a search form", () => {
        expect(isFieldInputDisabled(field({ disabled: true, protected: true }), { mode: FormValidationModes.search })).toBe(false);
    });

    it("leaves a plain field editable", () => {
        expect(isFieldInputDisabled(field({}), { mode: FormValidationModes.edit })).toBe(false);
        expect(isFieldInputDisabled(field({}), undefined)).toBe(false);
    });
});
