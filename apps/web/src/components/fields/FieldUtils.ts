import type { FieldPath, IField, IFormState } from "herp-types";
import { FormValidationModes } from "herp-types";
import type { SelectProps as HerpSelectProps, TextFieldProps as HerpTextFieldProps } from "herp-ui";
import type { IFormOverrides } from "../forms/FormInterfaces";

/**
 * @file Helpers the input widgets share: the props a form's `overrides` hand a widget for its path
 * (`getOverrides`, and `getTextFieldOverrides` / `getSelectFieldOverrides` for widgets on the herp-ui
 * TextField, Select and Autocomplete) and whether a
 * widget renders its field read-only (`isFieldInputDisabled`).
 */

type variants = Exclude<IFormOverrides["props"], undefined>;
type Keys = keyof variants;
export function getOverrides<K extends Keys>(type: K, overrides: IFormOverrides | undefined, path?: FieldPath): variants[K] {
    if (!overrides) {
        return undefined;
    }

    let props: variants[K] = undefined;

    // First overall props settings
    if (overrides?.props && overrides.props[type]) {
        props = overrides.props[type];
    }

    // find matching overrides per path
    if (path && overrides.propsByPath) {
        
        for (const rule of overrides.propsByPath.reverse()) {
            if (path.join(".").match(rule[0])) {
                props = rule[1] as variants[K];
            }
        }
    }
    
    return props;
}

/** Outer spacing of a field input, MUI FormControl's `margin`: `normal` 16px top / 8px bottom, `dense` 8px / 4px, `none` 0. */
export type FieldInputMargin = "none" | "dense" | "normal";

/** What a form's MUI-typed `TextField` override means for a widget on the herp-ui TextField. */
export interface ITextFieldOverrides {
    /** herp-ui TextField props; only the keys the override sets are present, so a widget spreads them last. */
    props: Pick<HerpTextFieldProps, "hideLabel" | "autoFocus" | "autoComplete" | "placeholder">;
    /** The override's `margin`; undefined when it sets none, so the widget keeps its own default. */
    margin?: FieldInputMargin;
}

/**
 * Transition adapter for widgets moved from the MUI TextField to the herp-ui TextField: reads the
 * `TextField` override for `path` (`getOverrides`, so a matching `propsByPath` rule replaces
 * `props.TextField` as before) and keeps the parts that still mean something:
 * - a `label` key with an empty value (`label: undefined` in the filter forms) → `hideLabel`: the
 *   label stays for screen readers and is hidden visually, where MUI dropped it;
 * - `autoFocus`, `autoComplete` and `placeholder` → the same input props;
 * - `margin` → `margin`, the outer spacing the widget applies to the TextField root.
 *
 * Everything else is dropped on purpose. `variant` has no herp-ui counterpart (one look). `size`
 * is not taken over either: the app theme (`herpGeneral`) renders every MUI TextField `small`,
 * 40px high, which is herp-ui's default `medium` (`--herp-size-control-height`), so an override's
 * `size: "small"` keeps that height; herp-ui `small` (32px) would shrink the filter inputs next to
 * their 40px MUI selects. A `label` with text (it would replace the field label), `InputProps`,
 * `inputProps` and `type` are not mapped: no caller sets them. `IFormOverrides` stays MUI-typed until
 * the sweep is done; then it takes herp-ui props and this adapter goes away.
 */
export function getTextFieldOverrides(overrides: IFormOverrides | undefined, path?: FieldPath): ITextFieldOverrides {
    const source = getOverrides("TextField", overrides, path);
    const result: ITextFieldOverrides = { props: {} };
    if (!source) {
        return result;
    }

    if ("label" in source && !source.label) {
        result.props.hideLabel = true;
    }
    if (source.autoFocus !== undefined) {
        result.props.autoFocus = source.autoFocus;
    }
    if (source.autoComplete !== undefined) {
        result.props.autoComplete = source.autoComplete;
    }
    if (source.placeholder !== undefined) {
        result.props.placeholder = source.placeholder;
    }
    if (source.margin) {
        result.margin = source.margin;
    }
    return result;
}

/** What a form's MUI-typed `SelectField` override means for a widget on the herp-ui Select. */
export interface ISelectFieldOverrides {
    /** herp-ui Select props; only the keys the override sets are present, so a widget spreads them last. */
    props: Pick<HerpSelectProps, "hideLabel" | "placeholder">;
    /** The override's `margin`; undefined when it sets none, so the widget keeps its own default. */
    margin?: FieldInputMargin;
}

/**
 * Transition adapter for widgets moved from the MUI Select to the herp-ui Select or Autocomplete,
 * the counterpart of `getTextFieldOverrides`: reads the `SelectField` override for `path` and keeps
 * `label: undefined` → `hideLabel`, `placeholder` and `margin`. `variant` and `size` are dropped for
 * the reasons given there (one look; the app's small MUI fields are herp-ui's default height).
 */
export function getSelectFieldOverrides(overrides: IFormOverrides | undefined, path?: FieldPath): ISelectFieldOverrides {
    const source = getOverrides("SelectField", overrides, path);
    const result: ISelectFieldOverrides = { props: {} };
    if (!source) {
        return result;
    }
    if ("label" in source && !source.label) {
        result.props.hideLabel = true;
    }
    const placeholder = (source as { placeholder?: unknown }).placeholder;
    if (typeof placeholder === "string") {
        result.props.placeholder = placeholder;
    }
    const margin = (source as { margin?: unknown }).margin;
    if (margin === "none" || margin === "dense" || margin === "normal") {
        result.margin = margin;
    }
    return result;
}

/**
 * Whether an input widget renders its field read-only: the field is flagged `options.disabled`,
 * by its configuration or by the loaded record for a viewer who may read but not change it
 * (see `withReadOnlyFields`), or it is write-once (`protected`) and the form edits a saved record
 * — the server keeps a protected value once it is set, a create form still sets it. A search form
 * keeps the field usable.
 */
export function isFieldInputDisabled(field: Pick<IField, "options" | "protected">, formConfiguration: IFormState["formConfiguration"] | undefined): boolean {
    const mode = formConfiguration?.mode;
    if (mode === FormValidationModes.search) return false;
    return !!field.options?.disabled || (!!field.protected && mode === FormValidationModes.edit);
}
