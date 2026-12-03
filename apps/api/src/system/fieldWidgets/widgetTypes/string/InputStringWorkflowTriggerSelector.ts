import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file Input widget that lets an admin pick the key of a trigger of a workflow instead of typing
 * it. The workflow comes from a reference field of the same form: a sibling in the same document
 * by default, or any field from the form root (`/workflow`, `/a.b`), the same rule as the field
 * selector's `entityField`. The list holds the triggers of one source (manual, menu or mobile) that
 * carry a key; the stored value is the key.
 * System only: the designer does not offer it, and an app wires it in the configuration it ships.
 */
const InputStringWorkflowTriggerSelector: IFieldWidgetType = {
    _hid: "FieldWidgetType.6b0854b8f25980e1e2bb0c0a",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    systemOnly: true,
    name: "stringWorkflowTriggerSelector",
    label: "Workflow trigger selector",
    description: "Pick the key of a trigger of a workflow that a reference field of the same form names",
    configurationSchema: {
        workflowField: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            optional: true,
            name: "workflowField",
            label: "Workflow reference field",
            description: "The field that holds the workflow reference: a sibling's name (default: workflow), or a path from the form root starting with / (e.g. /workflow)",
        },
        source: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            optional: true,
            name: "source",
            label: "Trigger source",
            description: "Which triggers of the workflow are offered",
            items: { manual: "Manual", menu: "Menu", mobile: "Mobile" },
            defaultValue: "manual",
        },
    },
    exampleConfiguration: { workflowField: "workflow", source: "manual" },
};

export default InputStringWorkflowTriggerSelector;
