import type { ILayout } from "./Layout.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IFieldBlock } from "../fields/fields/FieldBlock.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import type { IFieldNumber } from "../fields/fields/FieldNumber.js";
import type { ILayoutRegion, ILayoutElement } from "herp-types";
import type { ISchema, ISchemaValidationOptions } from "../schemas/ISchema.js";
import Schema from "../schemas/Schema.js";
import SchemaCache from "../schemas/SchemaCache.js";
import Layout from "./Layout.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { getFieldInstance } from "../fields/fields/index.js";
import _ from 'lodash';
import HerpId from "../utils/idProvider/IdProvider.js";

/**
 * @file The schema of a layout configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back). An update takes the sent elements and tabs as
 * they are, so a deleted or moved slot never leaves its settings on its neighbour. A tab can carry
 * an icon name, picked with the icon widget.
 */

const B = "Bundle.60225c7f7b6d3248e45a5f00";
/** FieldWidget instance for the icon-name picker (InputStringIcon). */
const ICON_INPUT_WIDGET = "FieldWidget.67ce1a01b3f4e7a1c0d5e020";

// ── Atomic field definitions ──────────────────────────────────────────

const idField: IFieldString = {
    type: "field", fieldType: "string", bundle: B, name: "id", label: "ID",
};

const layoutModeField = {
    type: "field" as const, fieldType: "enumeration" as const, bundle: B, name: "layout", label: "Layout Mode",
    items: { stack: "Stack", grid: "Grid" },
};

const gapField = {
    type: "field" as const, fieldType: "enumeration" as const, bundle: B, name: "gap", label: "Gap", optional: true,
    items: { none: "None", xs: "XS", sm: "SM", md: "MD", lg: "LG", xl: "XL" },
};

const alignField = {
    type: "field" as const, fieldType: "enumeration" as const, bundle: B, name: "align", label: "Align", optional: true,
    items: { left: "Left", center: "Center", right: "Right" },
};

const columnsField: IFieldMultiple = {
    _hid: new HerpId("Field__Multiple").toString(),
    type: "field", fieldType: "multiple", bundle: B, name: "columns", label: "Columns", optional: true,
    items: {
        type: "field", fieldType: "document", bundle: B, name: "column", label: "Column",
        fields: {
            span: {
                type: "field", fieldType: "number", bundle: B, name: "span", label: "Span",
                options: { min: 1, max: 12 },
            } as IFieldNumber,
        },
    } as IFieldDocument,
};

// ── Region base fields ────────────────────────────────────────────────

function regionSchemaFields(): Record<string, any> {
    return {
        id: idField,
        layout: layoutModeField,
        columns: _.cloneDeep(columnsField),
        gap: gapField,
    };
}

// ── Elements field (leaf — no child regions) ─────────────────────────

function leafElementsField(): IFieldMultiple {
    return {
        _hid: new HerpId("Field__Multiple").toString(),
        type: "field", fieldType: "multiple", bundle: B, name: "elements", label: "Elements",
        // The designer sends the whole list. Pairing items by index would give a slot the settings
        // (align, gap, layout) of the slot that was at its place before a delete or a move. Layout
        // items hold nothing a client cannot see, so the sent list wins as it is.
        options: { updateItems: "replace" },
        items: {
            type: "field", fieldType: "block", bundle: B, name: "element", label: "Element",
            fields: {
                slot: {
                    type: "field", fieldType: "document", bundle: B, name: "slotElement", label: "Slot Element", optional: true,
                    fields: {
                        id: idField,
                        layout: { ...layoutModeField, optional: true },
                        columns: _.cloneDeep(columnsField),
                        gap: { ...gapField },
                        align: { ...alignField },
                    },
                } as IFieldDocument,
                heading: {
                    type: "field", fieldType: "document", bundle: B, name: "headingElement", label: "Heading Element", optional: true,
                    fields: {
                        id: idField,
                        props: {
                            type: "field", fieldType: "document", bundle: B, name: "props", label: "Props",
                            fields: {
                                text: { type: "field", fieldType: "string", bundle: B, name: "text", label: "Text" } as IFieldString,
                                level: { type: "field", fieldType: "number", bundle: B, name: "level", label: "Level" } as IFieldNumber,
                            },
                        } as IFieldDocument,
                    },
                } as IFieldDocument,
            },
        } as IFieldBlock,
    };
}

function rootRegionField(): IFieldDocument {
    return {
        type: "field", fieldType: "document", bundle: B, name: "region", label: "Region",
        fields: {
            ...regionSchemaFields(),
            elements: leafElementsField(),
        },
    };
}

// ── Helpers ───────────────────────────────────────────────────────────

function getElementKey(element: ILayoutElement): string | undefined {
    return Object.keys(element).find(k => k !== '_hid');
}

function getElementValue(element: ILayoutElement): any {
    const key = getElementKey(element);
    return key ? (element as any)[key] : undefined;
}

// ── Block type schema factories ──────────────────────────────────────

function tabsBlockSchema(): IFieldDocument {
    return {
        type: "field", fieldType: "document", bundle: B, name: "tabsElement", label: "Tabs Element", optional: true,
        fields: {
            id: idField,
            props: {
                type: "field", fieldType: "document", bundle: B, name: "props", label: "Props",
                fields: {
                    defaultTab: { type: "field", fieldType: "string", bundle: B, name: "defaultTab", label: "Default Tab", optional: true } as IFieldString,
                    tabs: {
                        _hid: new HerpId("Field__Multiple").toString(),
                        type: "field", fieldType: "multiple", bundle: B, name: "tabs", label: "Tabs",
                        // The sent tabs win as they are, for the same reason as the elements.
                        options: { updateItems: "replace" },
                        items: {
                            type: "field", fieldType: "document", bundle: B, name: "tab", label: "Tab",
                            fields: {
                                id: idField,
                                label: { type: "field", fieldType: "string", bundle: B, name: "label", label: "Label" } as IFieldString,
                                icon: { _hid: "Field__string.6af986f1329dcd067188a7bf", type: "field", fieldType: "string", bundle: B, name: "icon", label: "Icon", optional: true, defaultInputWidget: ICON_INPUT_WIDGET } as IFieldString,
                                region: _.cloneDeep(rootRegionField()),
                            },
                        } as IFieldDocument,
                    } as IFieldMultiple,
                },
            } as IFieldDocument,
        },
    } as IFieldDocument;
}

function collapseBlockSchema(): IFieldDocument {
    return {
        type: "field", fieldType: "document", bundle: B, name: "collapseElement", label: "Collapse Element", optional: true,
        fields: {
            id: idField,
            props: {
                type: "field", fieldType: "document", bundle: B, name: "props", label: "Props",
                fields: {
                    title: { type: "field", fieldType: "string", bundle: B, name: "title", label: "Title" } as IFieldString,
                    defaultOpen: { type: "field", fieldType: "boolean", bundle: B, name: "defaultOpen", label: "Default Open", optional: true },
                    region: _.cloneDeep(rootRegionField()),
                },
            } as IFieldDocument,
        },
    } as IFieldDocument;
}

/**
 * Editable props of a fieldset element — everything except the nested `region`.
 * Shared by the layout schema (below) and the designer settings endpoint
 * (`/layouts/element-schemas`) so the settings <Form> builds itself from the
 * same definition. Stable `_hid`s so re-runs stay deterministic; the icon
 * fields point at the icon-picker widget so the Form renders the real picker.
 */
export function fieldsetPropFields(): ISchema {
    return {
        label: { _hid: "Field__string.6512f5e700000000000f5e01", type: "field", fieldType: "string", bundle: B, name: "label", label: "Label" } as IFieldString,
        variant: {
            _hid: "Field__enumeration.6512f5e700000000000f5e02",
            type: "field", fieldType: "enumeration", bundle: B, name: "variant", label: "Variant", optional: true,
            items: { section: "Section", bordered: "Bordered", card: "Card" },
        },
        labelVariant: {
            _hid: "Field__enumeration.6512f5e700000000000f5e03",
            type: "field", fieldType: "enumeration", bundle: B, name: "labelVariant", label: "Label Variant", optional: true,
            items: { h4: "H4", h5: "H5", h6: "H6", subtitle1: "Subtitle 1", subtitle2: "Subtitle 2" },
        },
        collapsible: { _hid: "Field__boolean.6512f5e700000000000f5e04", type: "field", fieldType: "boolean", bundle: B, name: "collapsible", label: "Collapsible", optional: true },
        defaultOpen: { _hid: "Field__boolean.6512f5e700000000000f5e05", type: "field", fieldType: "boolean", bundle: B, name: "defaultOpen", label: "Default Open", optional: true },
        iconExpanded: { _hid: "Field__string.6512f5e700000000000f5e06", type: "field", fieldType: "string", bundle: B, name: "iconExpanded", label: "Icon (open)", optional: true, defaultInputWidget: ICON_INPUT_WIDGET } as IFieldString,
        iconCollapsed: { _hid: "Field__string.6512f5e700000000000f5e07", type: "field", fieldType: "string", bundle: B, name: "iconCollapsed", label: "Icon (closed)", optional: true, defaultInputWidget: ICON_INPUT_WIDGET } as IFieldString,
        hideToggleIcon: { _hid: "Field__boolean.6512f5e700000000000f5e08", type: "field", fieldType: "boolean", bundle: B, name: "hideToggleIcon", label: "Hide Toggle Icon", optional: true },
    };
}

/** Schema for the fieldset designer settings <Form> (props minus region). */
export function fieldsetSettingsSchema(): ISchema {
    return fieldsetPropFields();
}

function fieldsetBlockSchema(): IFieldDocument {
    return {
        type: "field", fieldType: "document", bundle: B, name: "fieldsetElement", label: "Fieldset Element", optional: true,
        fields: {
            id: idField,
            props: {
                type: "field", fieldType: "document", bundle: B, name: "props", label: "Props",
                fields: {
                    ..._.cloneDeep(fieldsetPropFields()),
                    region: _.cloneDeep(rootRegionField()),
                },
            } as IFieldDocument,
        },
    } as IFieldDocument;
}

function fixToTopBlockSchema(): IFieldDocument {
    return {
        type: "field", fieldType: "document", bundle: B, name: "fixToTopElement", label: "FixToTop Element", optional: true,
        fields: {
            id: idField,
            props: {
                type: "field", fieldType: "document", bundle: B, name: "props", label: "Props",
                fields: {
                    region: _.cloneDeep(rootRegionField()),
                },
            } as IFieldDocument,
        },
    } as IFieldDocument;
}

/** Editable props of a wrapper element (everything except the nested `region`).
 *  Shared by the layout schema and the designer settings endpoint. */
export function wrapperPropFields(): ISchema {
    return {
        variant: {
            _hid: "Field__enumeration.6512f5e700000000000f5e11",
            type: "field", fieldType: "enumeration", bundle: B, name: "variant", label: "Variant", optional: true,
            items: { card: "Card", paper: "Paper", outlined: "Outlined", plain: "Plain" },
        },
    };
}

/** Schema for the wrapper designer settings <Form> (props minus region). */
export function wrapperSettingsSchema(): ISchema {
    return wrapperPropFields();
}

function wrapperBlockSchema(): IFieldDocument {
    return {
        type: "field", fieldType: "document", bundle: B, name: "wrapperElement", label: "Wrapper Element", optional: true,
        fields: {
            id: idField,
            props: {
                type: "field", fieldType: "document", bundle: B, name: "props", label: "Props",
                fields: {
                    ..._.cloneDeep(wrapperPropFields()),
                    region: _.cloneDeep(rootRegionField()),
                },
            } as IFieldDocument,
        },
    } as IFieldDocument;
}

// ── Schema extension by data ─────────────────────────────────────────

/** Region path suffixes for each block type that contains a child region */
const BLOCK_REGION_PATHS: Record<string, string[]> = {
    region: [],
    tabs: ["fields", "props", "fields", "tabs", "items", "fields", "region"],
    collapse: ["fields", "props", "fields", "region"],
    fieldset: ["fields", "props", "fields", "region"],
    wrapper: ["fields", "props", "fields", "region"],
    fixToTop: ["fields", "props", "fields", "region"],
};

const BLOCK_FACTORIES: Record<string, () => IFieldDocument> = {
    region: () => _.cloneDeep(rootRegionField()),
    tabs: tabsBlockSchema,
    collapse: collapseBlockSchema,
    fieldset: fieldsetBlockSchema,
    wrapper: wrapperBlockSchema,
    fixToTop: fixToTopBlockSchema,
};

function getChildRegions(key: string, value: any): ILayoutRegion[] {
    if (key === "region") { return [value as ILayoutRegion]; }
    if (key === "tabs" && value?.props?.tabs) { return value.props.tabs.map((t: any) => t.region).filter(Boolean); }
    if ((key === "collapse" || key === "fieldset" || key === "wrapper" || key === "fixToTop") && value?.props?.region) { return [value.props.region]; }
    return [];
}

/**
 * Walk the data tree and extend the schema definition at every path where
 * the data contains nested regions. Returns true if any new paths were added.
 */
function extendSchemaByData(
    rootSchema: IFieldDocument,
    schemaPath: string[],
    region: ILayoutRegion | undefined,
): boolean {
    if (!region?.elements) { return false; }

    let expanded = false;

    for (const element of region.elements) {
        const key = getElementKey(element);
        if (!key || !BLOCK_FACTORIES[key]) { continue; }
        const value = getElementValue(element);
        if (!value) { continue; }

        const blockPath = [...schemaPath, "fields", "elements", "items", "fields"];

        if (!_.has(rootSchema, [...blockPath, key])) {
            _.set(rootSchema, [...blockPath, key], BLOCK_FACTORIES[key]());
            expanded = true;
        }

        const regionSuffix = BLOCK_REGION_PATHS[key];
        const childRegionPath = regionSuffix.length > 0
            ? [...blockPath, key, ...regionSuffix]
            : [...blockPath, key];

        for (const childRegion of getChildRegions(key, value)) {
            if (extendSchemaByData(rootSchema, childRegionPath, childRegion)) {
                expanded = true;
            }
        }
    }

    return expanded;
}


/**
 * Schema for the layout tree structure (Region → Element → Region)
 *
 * @export
 * @class LayoutSchema
 * @extends {Schema}
 */
export default class LayoutSchema extends Schema {

    /** Cached root schema definition — grows additively as new data shapes are seen */
    private _cachedRootSchema: IFieldDocument | null = null;
    /** Reusable schema cache — avoids re-creating nested field schemas on every build */
    private _schemaCache = new SchemaCache();

    constructor() {
        super("Layout");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "layout" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("template", getFieldInstance({
            type: "field", fieldType: "boolean", bundle: B, name: "template", label: "Template", optional: true,
        }));
    }

    /**
     * Builds a Layout instance. Uses a cached root schema definition that
     * grows additively as new data shapes are seen. Only re-loads field
     * instances when the schema actually expanded — same caching pattern
     * as the old LayoutSchema._rowDeepness.
     */
    build(data: ILayout, dataBeforeUpdate?: ILayout, options?: ISchemaValidationOptions): Layout {
        if (!this._cachedRootSchema) {
            this._cachedRootSchema = _.cloneDeep(rootRegionField());
        }

        let expanded = extendSchemaByData(this._cachedRootSchema, [], data.root);
        if (dataBeforeUpdate?.root) {
            if (extendSchemaByData(this._cachedRootSchema, [], dataBeforeUpdate.root)) {
                expanded = true;
            }
        }

        if (expanded || !this._fields.root) {
            // Schema shape changed — reload the root field and reset cache
            this.load({ root: _.cloneDeep(this._cachedRootSchema) });
            this._schemaCache = new SchemaCache();
        }

        // Build with schema cache so nested field schemas are reused across layouts
        const fieldsValues = super.build(data, dataBeforeUpdate, { ...options, schemaCache: this._schemaCache });
        return new Layout((fieldsValues.values as unknown) as ILayout, this);
    }
}
