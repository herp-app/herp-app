import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ITimeline } from "./Timeline.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Schema from "../schemas/Schema.js";
import Timeline from "./Timeline.js";
import FieldService from "../fields/FieldService.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldDocument from "../fields/fields/FieldDocument.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import { getFieldInstance } from "../fields/fields/index.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file The schema of a timeline configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the timeline belongs to, and a document of the core holds no such key. A load keeps the key, and
 * an update never changes a stored value.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * Schema for timeline configuration documents (`*.timeline.yml`).
 */
export default class TimelineSchema extends Schema {

    constructor() {
        super("Timeline");

        const sysConf = SystemConfigurationService.getInstance();
        this.setField("type", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", FEATURE_KEY)));
        const nameDef = FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "timeline" } }));
        this.setField("label", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "description")));

        // How many entries the feed returns per page (client pages older with a cursor).
        this.setField("pageSize", getFieldInstance({
            type: "field", bundle: BUNDLE, fieldType: "number", name: "pageSize", label: "Page size",
            description: "Entries per page", optional: true, defaultValue: 50,
        }));

        // Min consecutive same-source run length before it collapses into "N more".
        this.setField("collapseThreshold", getFieldInstance({
            type: "field", bundle: BUNDLE, fieldType: "number", name: "collapseThreshold", label: "Collapse threshold",
            description: "Collapse a run of a collapsible source from this length", optional: true, defaultValue: 4,
        }));
        // How many entries stay visible at each end of a collapsed run.
        this.setField("collapseVisibleBefore", getFieldInstance({
            type: "field", bundle: BUNDLE, fieldType: "number", name: "collapseVisibleBefore", label: "Visible before",
            description: "Newer entries kept visible before the cut (lower, near the comment input)", optional: true, defaultValue: 1,
        }));
        this.setField("collapseVisibleAfter", getFieldInstance({
            type: "field", bundle: BUNDLE, fieldType: "number", name: "collapseVisibleAfter", label: "Visible after",
            description: "Older entries kept visible after the cut (higher up in the list)", optional: true, defaultValue: 1,
        }));

        // The content type this timeline serves.
        this.setField("target", new FieldReference({
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "target",
            label: "Target",
            description: "The content type this timeline serves",
            reference: { type: "Entity" },
        }));

        // Which sources flow into the timeline.
        this.setField("sources", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "sources",
            label: "Sources",
            optional: true,
            fields: {
                versions: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "versions", label: "Versions", optional: true },
                comments: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "comments", label: "Comments", optional: true },
                plugins: {
                    type: "field", bundle: BUNDLE, fieldType: "multiple", name: "plugins", label: "Plug-in sources", optional: true,
                    items: {
                        type: "field", bundle: BUNDLE, fieldType: "document", name: "items", label: "Source",
                        fields: {
                            entity: { type: "field", bundle: BUNDLE, fieldType: "reference", name: "entity", label: "Entity", reference: { type: "Entity" } },
                            // Field-selector widget (system-only): pick a field of the chosen entity (sibling `entity`).
                            parentReferenceField: {
                                type: "field", bundle: BUNDLE, fieldType: "string", name: "parentReferenceField", label: "Parent reference field",
                                defaultInputWidget: "FieldWidget.6a27e00200000000000000d2",
                            },
                            datetimeField: {
                                type: "field", bundle: BUNDLE, fieldType: "string", name: "datetimeField", label: "Datetime field",
                                defaultInputWidget: "FieldWidget.6a27e00200000000000000d2",
                            },
                            display: { type: "field", bundle: BUNDLE, fieldType: "reference", name: "display", label: "Display", optional: true, reference: { type: "Display" } },
                            label: { type: "field", bundle: BUNDLE, fieldType: "string", name: "label", label: "Label", optional: true },
                            // Reuse the system icon chooser widget (Material icon picker).
                            icon: {
                                type: "field", bundle: BUNDLE, fieldType: "string", name: "icon", label: "Icon", optional: true,
                                defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e020",
                                defaultDisplayWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e021",
                            },
                            // Optional per-source cap on contributed records.
                            limit: { type: "field", bundle: BUNDLE, fieldType: "number", name: "limit", label: "Limit", optional: true },
                            // Optional per-source filter. A `filter`-type field auto-renders
                            // FieldFilterChips; `filterSchema` is a herp-expression resolved
                            // against formValues, binding it to the sibling `entity` of this
                            // plug-in source (relative to the field's position).
                            filter: { type: "field", bundle: BUNDLE, fieldType: "filter", name: "filter", label: "Filter", optional: true, filterSchema: "{{context(formValues:./entity)}}", allowDataInput: true },
                            // Collapse a consecutive run of this source into a "N more" group.
                            collapsible: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "collapsible", label: "Collapsible", optional: true },
                            // Per-source collapse overrides (fall back to the timeline defaults).
                            collapseThreshold: { type: "field", bundle: BUNDLE, fieldType: "number", name: "collapseThreshold", label: "Collapse threshold", description: "Overrides the timeline default for this source", optional: true },
                            collapseVisibleBefore: { type: "field", bundle: BUNDLE, fieldType: "number", name: "collapseVisibleBefore", label: "Visible before", description: "Newer entries kept visible before the cut (lower, near the comment input)", optional: true },
                            collapseVisibleAfter: { type: "field", bundle: BUNDLE, fieldType: "number", name: "collapseVisibleAfter", label: "Visible after", description: "Older entries kept visible after the cut (higher up in the list)", optional: true },
                        },
                    },
                },
            },
        }));

        // Menu actions rendered above the comment input.
        this.setField("actions", new FieldMultiple({
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            optional: true,
            items: {
                type: "field",
                bundle: BUNDLE,
                fieldType: "reference",
                name: "items",
                label: "Action",
                reference: { type: "Menu" },
            },
        }));
    }

    build(data: ITimeline, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Timeline {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Timeline(fieldsValues.values as ITimeline, this);
    }
}
