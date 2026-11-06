import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IView } from "./View.js";
import _ from 'lodash';
import Schema from "../schemas/Schema.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldBlock from "../fields/fields/FieldBlock.js";
import { tableSchema } from "./types/ViewTable.js";
import View from "./View.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldNumber from "../fields/fields/FieldNumber.js";
import FieldEnumeration from "../fields/fields/FieldEnumeration.js";
import { kanbanSchema } from "./types/ViewKanban.js";
import { cardListSchema } from "./types/ViewCardList.js";
import { listDetailSchema } from "./types/ViewListDetail.js";
import { getFieldInstance } from "../fields/fields/index.js";

/**
 * @file The schema of a view configuration: the view type block (table, kanban, card list, list +
 * detail), entity, actions, default filter / sort / limit, predefined filters and field design.
 * Its build passes the validation options on (e.g. a build without defaults for a configuration's
 * save-back).
 */

/**
 * A Schema that handles Views
 *
 * @export
 * @class FormSchema
 * @extends {Schema}
 */
export default class ViewSchema extends Schema {

    constructor() {
        super("View");

        // FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle"))
        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "view" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField("viewType", new FieldBlock({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "block",
            name: "viewType",
            label: "View Type",
            // The designer creates a view first and only picks the
            // viewType (table / kanban) afterwards via the tile chooser,
            // so a freshly created view rides with an empty `{}` until
            // the user makes a pick. Marking the block optional lets
            // that empty shape round-trip through the schema validator.
            optional: true,
            fields: {
                table: tableSchema,
                kanban: kanbanSchema,
                cardList: cardListSchema,
                listDetail: listDetailSchema,
            }
        }));

        this.setField("entity", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "entity",
            label: "Entity",
            reference: {
                type: "Entity",
            }
        }));

        this.setField("actions", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Add actions to the view. Actions will appear in the section header.",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "reference",
                name: "action",
                label: "Action",
                reference: {
                    type: "Menu",
                }
            }
        }));

        // Always-appended base filter (JSON-serialized IFilter, values may carry
        // herp-expressions resolved against context at runtime). ANDed with the
        // user's live filter; not shown in the filter bar.
        this.setField("defaultFilter", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "defaultFilter",
            label: "Default filter",
            description: "Always-appended base filter for this view (serialized).",
            optional: true,
        }));

        // Default sort (JSON-serialized IListSort, e.g. {"createdAt":-1}). Seeds
        // the initial query; enforced as the fixed sort when column sorting is
        // disabled.
        this.setField("defaultSort", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "defaultSort",
            label: "Default sort",
            description: "Default sort for this view (serialized IListSort).",
            optional: true,
        }));

        // Default page size / load count. Seeds the initial query; used as the
        // load limit when pagination is disabled.
        this.setField("defaultLimit", new FieldNumber({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "defaultLimit",
            label: "Default limit",
            description: "Default number of records to load for this view.",
            optional: true,
        }));

        // View-level default field-design (box) for every rendered field (table
        // cells, kanban cards). A per-slot `fieldDesign` overrides it.
        this.setField("defaultFieldDesign", new FieldEnumeration({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "defaultFieldDesign",
            label: "Field design",
            description: "Default framing for every field in this view. A per-field override in the layout wins.",
            items: {
                boxWhenLabeled: "Box when labelled (default)",
                box: "Always show in a box",
                none: "No box (plain value)",
            },
            optional: true,
        }));

        // Author-defined reusable filters offered in the filter bar's saved-filter
        // menu (not user-deletable). Each carries a label + a JSON-serialized
        // IFilter whose values may hold herp-expressions, resolved at fetch time.
        this.setField("predefinedFilters", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "predefinedFilters",
            label: "Predefined filters",
            description: "Reusable, author-defined filters shown in the filter bar.",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                // `document` = a fixed object with ALL its sub-fields together
                // ({label, filter}). NOT `block` — a block is a discriminated
                // union whose value carries exactly one variant key.
                fieldType: "document",
                name: "predefinedFilter",
                label: "Predefined filter",
                optional: true,
                fields: {
                    label: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "label",
                        label: "Label",
                    },
                    filter: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "filter",
                        label: "Filter",
                        optional: true,
                    },
                },
            },
        }));
    }

    /**
     *  Builds a View instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {View}
     * @memberof ViewSchema
     */
    build(data: IView, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): View {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new View(fieldsValues.values as IView, this);
    }
}