/**
 * Single source of truth for the system-defined FieldWidget instances that
 * back the `bundle` and `name` schema fields of every IField. Both
 * `Field.ts` (for inline `meta.defaultInputWidget` embedding on the Joi
 * schema — see the comment near `BUNDLE_STICKY_WIDGET` in that file for
 * why) and `SystemConfigurationService` (for normal system-config
 * registration) consume the same objects from here so the two paths
 * cannot drift.
 *
 * Treat the values as frozen contracts: their `_hid`s are referenced by
 * persisted Field documents and by the `bundle` / `name` system Field
 * definitions in SystemConfigurationService. Changing a hid is a
 * breaking change.
 */

export const BUNDLE_STICKY_INPUT_WIDGET = {
    _hid: "FieldWidget.67ce1a01b3f4e7a1c0d5f010",
    type: "fieldWidget",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "bundleStickyInputWidget",
    label: "Bundle Sticky Input Widget",
    forField: "Field__reference.611cd68087bf126856c05a5d",
    widgetType: "FieldWidgetType.67ce1a01b3f4e7a1c0d5f001",
    configuration: { storageKey: "bundle" },
} as const;

export const MACHINE_NAME_INPUT_WIDGET = {
    _hid: "FieldWidget.67ce1a01b3f4e7a1c0d5e060",
    type: "fieldWidget",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "machineNameInputWidget",
    label: "Machine Name Input Widget",
    forField: "Field__string.611cd68ff5e47a6879d9070e",
    widgetType: "FieldWidgetType.67ce1a01b3f4e7a1c0d5e005",
    configuration: {},
} as const;
