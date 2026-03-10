import type { IFieldString } from "../fields/fields/FieldString.js";
import type { IFieldNumber } from "../fields/fields/FieldNumber.js";
import type { ILayout } from "./Layout.js";
import type { FieldPath } from "../schemas/ISchema.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IFieldEnumeration } from "../fields/fields/FieldEnumeration.js";
import type { IFieldBlock } from "../fields/fields/FieldBlock.js";
import Schema from "../schemas/Schema.js";
import _ from 'lodash';
import Layout from "./Layout.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { getFieldInstance } from "../fields/fields/index.js";

interface ILayoutCssStyle {
    marginTop: IFieldString;
    marginBottom: IFieldString;
}

// also add the fields to layoutCss const below
const layoutCssBase: {
    margin: IFieldString;
    justifyContent: IFieldEnumeration;
    flexBasis: IFieldString;
    flexGrow: IFieldNumber;
} = {
    margin: {
        type: "field",
        fieldType: "string",
        bundle: "layout",
        name: "margin",
        label: "Margin",
        optional: true,
    },
    justifyContent: {
        type: "field",
        fieldType: "enumeration",
        bundle: "layout",
        name: "justifyContent",
        label: "justifyContent",
        optional: true,
        items: {
            "flex-start": "Flex Start",
            "flex-end": "Flex End",
            "center": "center",
            "space-between": "Space Between",
        }
    },
    flexBasis: {
        type: "field",
        fieldType: "string",
        bundle: "layout",
        name: "flexBasis",
        label: "Flex Basis",
        optional: true,
    },
    flexGrow: {
        type: "field",
        fieldType: "number",
        bundle: "layout",
        name: "flexGrow",
        label: "Flex Grow",
        optional: true,
    },
};

const layoutCss = {
    type: "field",
    fieldType: "document",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "sx",
    label: "Styles",
    optional: true,
    fields: {
        marginTop: layoutCssBase.margin,
        marginBottom: layoutCssBase.margin,
        justifyContent: layoutCssBase.justifyContent,
        flexBasis: layoutCssBase.flexBasis,
        flexGrow: layoutCssBase.flexGrow,
    },
};

const rowsDefinition: () => IFieldMultiple = () => ({
    _hid: new HerpId("Field__Multiple").toString(),
    type: "field",
    fieldType: "multiple",
    name: "rows",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    label: "Rows",
    items: {
        type: "field",
        fieldType: "document",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "row",
        label: "Row",
        fields: {
            style: layoutCss,
            component: {
                type: "field",
                fieldType: "block",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "rowComponent",
                label: "Row Component",
                optional: true,
                fields: {
                    tabs: {
                        type: "field",
                        fieldType: "document",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: "componentTab",
                        label: "Tab Component",
                        optional: true,
                        fields: {
                            label: {
                                type: "field",
                                fieldType: "string",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "tabsLabel",
                                label: "The content of the tabs described in this label",
                            },
                            tabItems: {
                                type: "field",
                                fieldType: "multiple",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "tabItems",
                                label: "Available Tabs",
                                items: {
                                    type: "field",
                                    fieldType: "string",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "tabLabel",
                                    label: "The label of the tab",
                                }
                            },
                        },
                    }
                }
            } as IFieldBlock,
            columns: {
                type: "field",
                fieldType: "multiple",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "columns",
                label: "Columns",
                items: {
                    type: "field",
                    fieldType: "document",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: "column",
                    label: "Column",
                    fields: {
                        style: layoutCss,
                        size: {
                            type: "field",
                            fieldType: "number",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: "size",
                            label: "Size",
                            optional: true,
                            options: {
                                min: 1,
                                max: 12,
                            }
                        } as IFieldNumber,
                        component: {
                            type: "field",
                            fieldType: "block",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: "component",
                            label: "Component",
                            optional: true,
                            fields: {
                                fieldset: {
                                    type: "field",
                                    fieldType: "document",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "componentFieldset",
                                    label: "Fieldset Component",
                                    optional: true,
                                    fields: {
                                        label: {
                                            type: "field",
                                            fieldType: "string",
                                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                            name: "fieldsetLabel",
                                            label: "Label of the Fieldset",
                                        },
                                        collapsed: {
                                            type: "field",
                                            fieldType: "boolean",
                                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                            name: "fieldsetCollapsed",
                                            label: "Fieldset collapsed by default",
                                            optional: true,
                                        }
                                    },
                                },
                                fixToTop: {
                                    type: "field",
                                    fieldType: "document",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "componentFixToTop",
                                    label: "Fix To Top Component",
                                    optional: true,
                                    fields: {
                                        enable: {
                                            type: "field",
                                            fieldType: "boolean",
                                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                            name: "fixToTopEnable",
                                            label: "Enable FixToTop",
                                        },
                                    },
                                },
                            }
                        } as IFieldBlock,
                        content: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: "column",
                            fieldType: "block",
                            label: "Column",
                            fields: {
                                region: {
                                    type: "field",
                                    fieldType: "document",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "region",
                                    label: "Region",
                                    fields: {
                                        style: layoutCss,
                                        name: {
                                            type: "field",
                                            fieldType: "string",
                                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                            name: "name",
                                            label: "Region Name",
                                        }
                                    }
                                    // rows: virtual field here. Will be set on each data build by LayoutSchema depending on the data rows depth.
                                },
                            }
                        }
                    }
                }
            }
        }
    }  
});


/**
 * A Schema that handles translations
 *
 * @export
 * @class LayoutSchema
 * @extends {Schema}
 */
export default class LayoutSchema extends Schema {

    private _rowDeepness = 0;

    constructor() {
        super("Layout");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "layout" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));
    }

    /**
     * Finds columns containing rows to extend the schema to the same deepness as the data layer.
     *
     * @private
     * @param {IFieldMultiple} newRowSchema
     * @param {FieldPath} path
     * @param {ILayout["rows"]} rows
     * @memberof LayoutSchema
     */
    private _extendSchemaByRow(newRowSchema: IFieldMultiple, path: FieldPath, rows: ILayout["rows"], deepness: number = 0) {
        deepness++;
        if (!rows) {
            return;
        }
        
        for (const row of rows) {
            for (const column of row.columns) {
                if (column.content.rows) {
                    if (!_.has(newRowSchema, [...path, "fields", "columns", "items", "fields", "content", "fields", "rows"])) {
                        _.set(newRowSchema, [...path, "fields", "columns", "items", "fields", "content", "fields", "rows"], _.cloneDeep(rowsDefinition()));
                    }
                   deepness = this._extendSchemaByRow(newRowSchema, [...path, "fields", "columns", "items", "fields", "content", "fields", "rows", "items"], column.content.rows, deepness);
                   
                }
            }
        }
        return deepness;
    }

    /**
     *  Builds an Layout instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Layout}
     * @memberof LayoutSchema
     */
    build(data: ILayout, dataBeforeUpdate?: ILayout): Layout {
        // If rows field does not exist it has to be generated here. This happens based on the nested layout here to fit the deepness and to validate correctly.
        const newRowSchema = _.cloneDeep(rowsDefinition());
            
        let deepnessData = this._extendSchemaByRow(newRowSchema, ["items"], data.rows);
        let deepnessDataBefore = 0;
        if (dataBeforeUpdate) {
            deepnessDataBefore = this._extendSchemaByRow(newRowSchema, ["items"], dataBeforeUpdate.rows);
        }

        let deepness = _.max([deepnessData, deepnessDataBefore]);
        if (deepness > this._rowDeepness || !this._fields.rows) {
            this._rowDeepness = deepness;

            const newSchema = this.clone();
            
            newSchema.load({
                rows: newRowSchema,
            });

            return  newSchema.build(data, dataBeforeUpdate);
        }

        // Field .rows does exist so build the data regular. (This part called via newSchema.build())
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Layout(fieldsValues.values as ILayout, this);
    }
}