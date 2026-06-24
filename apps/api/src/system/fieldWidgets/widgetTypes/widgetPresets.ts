import type { IFieldBoolean } from "../../fields/fields/FieldBoolean.js";
import type { IFieldEnumeration } from "../../fields/fields/FieldEnumeration.js";
import type { IFieldNumber } from "../../fields/fields/FieldNumber.js";
import type { ISchema } from "../../schemas/ISchema.js";

interface IPresetTypes extends ISchema {
    /** Boolean toggle for input widgets — display widgets use `displayLabel` instead. */
    hideLabel: IFieldBoolean;
    displayLabel: IFieldEnumeration;
    /** Display widgets: wrap the value (+ label) in a filled box. */
    displayBox: IFieldBoolean;
    displayVariant: IFieldEnumeration;
    maxStringLength: IFieldNumber;
}

const widgetPreset: IPresetTypes = {
    hideLabel: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "boolean",
        name: "hideLabel",
        label: "Hide the label?",
        optional: true,
    },
    displayLabel: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "enumeration",
        name: "displayLabel",
        label: "Display Label",
        description: "How to show the label of the field",
        items: {
            disable: "Always hide Label",
            above: "Always show Label above",
            aboveHide: "Show Label above when value exists",
            inline: "Always show Label inline",
            inlineHide: "Show label inline when value exists",
        },
        // No baked-in default: leaving this unset lets the render context's
        // `display.displayLabel` cascade govern (see resolveDisplayLabel). A
        // default here would always be "set" and so always override the
        // context, defeating the documented cascade. Optional so an unset
        // value validates instead of being required.
        optional: true,
    },
    displayBox: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "boolean",
        name: "displayBox",
        label: "Show value in a box",
        description: "Wrap the value and its label in a filled box (on by default; turn off to render plain).",
        // No baked-in default — leaving it unset lets the render-context
        // cascade (display.displayBox) govern, and `resolveDisplayBox` treats
        // unset as `true`. Only an explicit `false` opts out of the box.
        optional: true,
    },
    displayVariant: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "enumeration",
        name: "displayVariant",
        label: "The wrapping element",
        items: {
            h1: "Headline 1",
            h2: "Headline 2",
            h3: "Headline 3",
            h4: "Headline 4",
            h5: "Headline 5",
            h6: "Headline 6",
            body1: "Body",
            subtitle1: "subtitle thin",
            subtitle2: "subtitle bold",
            caption: "Caption",
            overline: "Overline",
        },
        optional: true,
    },
    maxStringLength: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "number",
        name: "maxLength",
        label: "Maximum length of input characters",
        optional: true,
    },
};

export default widgetPreset;
