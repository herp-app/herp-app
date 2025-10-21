import type { IFieldBoolean } from "../../fields/fields/FieldBoolean.js";
import type { IFieldEnumeration } from "../../fields/fields/FieldEnumeration.js";
import type { IFieldNumber } from "../../fields/fields/FieldNumber.js";
import type { ISchema } from "../../schemas/ISchema.js";

interface IPresetTypes extends ISchema {
    hideLabel: IFieldBoolean;
    displayVariant: IFieldEnumeration;
    maxStringLength: IFieldNumber;
}

const widgetPreset: IPresetTypes = {
    hideLabel: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "boolean",
        name: "hideLabel",
        label: "Hide the Documents label?",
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