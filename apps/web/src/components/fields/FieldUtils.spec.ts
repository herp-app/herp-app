import type { IField } from "herp-types";
import { FormValidationModes } from "herp-types";
import type { IFormOverrides } from "../forms/FormInterfaces";
import { getSelectFieldOverrides, getTextFieldOverrides, isFieldInputDisabled } from "./FieldUtils";

/**
 * @file Specs of the shared input widget helpers: the read-only rule of `isFieldInputDisabled` and
 * how `getTextFieldOverrides` maps the MUI-typed TextField overrides of today's callers (the
 * filter forms, the phone connect dialog) onto herp-ui TextField props and an outer margin.
 */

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

describe("getTextFieldOverrides", () => {
    it("hands a widget without overrides nothing to change", () => {
        expect(getTextFieldOverrides(undefined, ["name"])).toEqual({ props: {} });
        expect(getTextFieldOverrides({ props: { SelectField: { size: "small" } } }, ["name"])).toEqual({ props: {} });
    });

    it("hides the label of a filter value visually and keeps its margin, dropping variant and size", () => {
        // The overrides of FilterConditionValue.
        const overrides: IFormOverrides = {
            props: { TextField: { variant: "outlined", label: undefined, size: "small", margin: "none" } },
        };
        expect(getTextFieldOverrides(overrides, ["value"])).toEqual({ props: { hideLabel: true }, margin: "none" });
    });

    it("lets a matching propsByPath rule replace props.TextField, as getOverrides does", () => {
        // The overrides of FilterWidgetSimple.
        const overrides = (): IFormOverrides => ({
            props: { TextField: { variant: "outlined", label: undefined, size: "small" } },
            propsByPath: [
                [/^filters\.[\d]*$/, { label: undefined, placeholder: "Field", variant: "outlined", size: "small" }],
            ],
        });
        expect(getTextFieldOverrides(overrides(), ["filters", "0"])).toEqual({ props: { hideLabel: true, placeholder: "Field" } });
        expect(getTextFieldOverrides(overrides(), ["search"])).toEqual({ props: { hideLabel: true } });
    });

    it("passes autoFocus and autoComplete on to the input", () => {
        // The overrides of ConnectPhoneDialog.
        const overrides: IFormOverrides = { props: { TextField: { autoFocus: true, autoComplete: "current-password" } } };
        expect(getTextFieldOverrides(overrides, ["password"])).toEqual({ props: { autoFocus: true, autoComplete: "current-password" } });
    });

    it("keeps a dense or normal margin and leaves the label alone unless the override empties it", () => {
        expect(getTextFieldOverrides({ props: { TextField: { margin: "dense" } } }, ["name"])).toEqual({ props: {}, margin: "dense" });
        expect(getTextFieldOverrides({ props: { TextField: { margin: "normal", label: "Other" } } }, ["name"])).toEqual({ props: {}, margin: "normal" });
        expect(getTextFieldOverrides({ props: { TextField: { label: "" } } }, ["name"]).props).toEqual({ hideLabel: true });
    });

    it("drops the MUI props herp-ui has no use for", () => {
        const overrides: IFormOverrides = {
            props: { TextField: { size: "medium", fullWidth: true, inputProps: { maxLength: 3 }, type: "number", InputProps: { readOnly: true } } },
        };
        expect(getTextFieldOverrides(overrides, ["name"])).toEqual({ props: {} });
    });
});

describe("getSelectFieldOverrides", () => {
    it("hands a widget without a SelectField override nothing to change", () => {
        expect(getSelectFieldOverrides(undefined, ["status"])).toEqual({ props: {} });
        expect(getSelectFieldOverrides({ props: { TextField: { size: "small" } } }, ["status"])).toEqual({ props: {} });
    });

    it("hides the label of a filter select visually, keeps its margin and drops variant and size", () => {
        const overrides: IFormOverrides = { props: { SelectField: { variant: "outlined", label: undefined, size: "small", margin: "none" } } };
        expect(getSelectFieldOverrides(overrides, ["value"])).toEqual({ props: { hideLabel: true }, margin: "none" });
    });
});
