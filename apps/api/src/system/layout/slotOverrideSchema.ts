import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IFieldEnumeration } from "../fields/fields/FieldEnumeration.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import { labelPlacementItems } from "./presentationItems.js";

/**
 * @file Shared factory of the per-placement overrides of a slot mapping: the read widget, the label
 * placement, the visibility condition and the container the placement sits in (`parent`). The `layouts` slots of forms and displays and the layout
 * slots of the document widgets build them here, so all slot mappings keep the same overrides (as
 * `buildSlotElementField` does for the slot element). Each caller passes its own field hids.
 */

/** The field hids of one caller's override fields. */
export interface ISlotOverrideHids {
    displayWidget: string;
    labelPlacement: string;
    condition: string;
    conditionFilter: string;
    conditionSource: string;
    parent: string;
    parentPlacement: string;
    parentSlot: string;
}

/** The override fields of a slot mapping, with the caller's hids. */
export function buildSlotOverrideFields(hids: ISlotOverrideHids): {
    displayWidget: IFieldReference;
    labelPlacement: IFieldEnumeration;
    condition: IFieldDocument;
    parent: IFieldDocument;
} {
    return {
        // Read widget of the placement: display hosts render
        // `displayWidget ?? widget`, form hosts ignore it.
        displayWidget: {
            _hid: hids.displayWidget,
            type: "field",
            fieldType: "reference",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "displayWidget",
            label: "Read widget",
            optional: true,
            reference: {
                type: "FieldWidget"
            }
        } as IFieldReference,
        // Per-placement label-placement proposal — wins over the
        // slot and the host `defaultLabelPlacement`.
        labelPlacement: {
            _hid: hids.labelPlacement,
            type: "field",
            fieldType: "enumeration",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "labelPlacement",
            label: "Label position",
            optional: true,
            items: labelPlacementItems(),
        } as IFieldEnumeration,
        // Per-placement one-off visibility gate (consumer-side).
        // `filter` is a JSON-serialized IFilter; the placement is
        // hidden when it evaluates false. Shared/structural
        // visibility uses the config-level `visibilityGroups`.
        condition: {
            _hid: hids.condition,
            type: "field",
            fieldType: "document",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "condition",
            label: "Visibility condition",
            optional: true,
            fields: {
                filter: {
                    _hid: hids.conditionFilter,
                    type: "field",
                    fieldType: "string",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: "filter",
                    label: "Filter",
                    description: "JSON-serialized IFilter; placement hidden when false.",
                    optional: true,
                } as IFieldString,
                source: {
                    _hid: hids.conditionSource,
                    type: "field",
                    fieldType: "enumeration",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: "source",
                    label: "Source",
                    optional: true,
                    items: { content: "Content", form: "Form", user: "User" },
                                } as IFieldEnumeration,
            },
        } as IFieldDocument,
        // The container placement this placement sits in: the container's `_hid` and one of its
        // inner slots (herp-types `utils/layoutContainers`).
        parent: {
            _hid: hids.parent,
            type: "field",
            fieldType: "document",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "parent",
            label: "Container",
            optional: true,
            fields: {
                placement: {
                    _hid: hids.parentPlacement,
                    type: "field",
                    fieldType: "string",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: "placement",
                    label: "Container placement",
                } as IFieldString,
                slot: {
                    _hid: hids.parentSlot,
                    type: "field",
                    fieldType: "string",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: "slot",
                    label: "Inner slot",
                } as IFieldString,
            },
        } as IFieldDocument,
    };
}
