/**
 * Skeleton templates for new configurations of each type. Used by the snippet
 * completion provider and the "Create new config" command.
 *
 * Tabstops:
 *  $1 = primary fill (name or first interesting field)
 *  $2 = label
 *  $3+ = downstream fields
 *  ${HID:Type.<placeholder>} markers are post-processed to insert a real ObjectId.
 */

export interface Scaffold {
    type: string;
    description: string;
    snippet: string;            // VSCode snippet syntax
    folder: string;             // pluralized folder name (no leading bundle)
    fileSuffix: string;         // e.g. ".form.yml"
}

export const SCAFFOLDS: Scaffold[] = [
    {
        type: "bundle",
        description: "A new top-level bundle config",
        folder: "",
        fileSuffix: ".bundle.yml",
        snippet: [
            "_hid: \${HID:Bundle}",
            "type: bundle",
            "name: \${1:bundleName}",
            "label: \${2:Label}",
            "icon: \${3:list}",
            "",
        ].join("\n"),
    },
    {
        type: "entity",
        description: "A new entity config",
        folder: "entities",
        fileSuffix: ".entity.yml",
        snippet: [
            "_hid: \${HID:Entity}",
            "type: entity",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:entityName}",
            "label: \${3:Label}",
            "fields:",
            "  \${4:fieldName}: \${5:Field__string.<hid>}",
            "",
        ].join("\n"),
    },
    {
        type: "field",
        description: "A new field config",
        folder: "fields",
        fileSuffix: ".field.yml",
        snippet: [
            "_hid: \${HID:Field__$1}",
            "type: field",
            "fieldType: \${1|string,number,date,boolean,reference,referenceMultiple,multiple,block,document,enumeration,keyValue,serial,password,filter|}",
            "bundle: \${2:Bundle.<bundleHid>}",
            "name: \${3:fieldName}",
            "label: \${4:Label}",
            "optional: \${5|true,false|}",
            "options: {}",
            "",
        ].join("\n"),
    },
    {
        type: "fieldWidget",
        description: "A new field widget config",
        folder: "fieldWidgets",
        fileSuffix: ".fieldWidget.yml",
        snippet: [
            "_hid: \${HID:FieldWidget}",
            "type: fieldWidget",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:widgetName}",
            "label: \${3:Label}",
            "widgetType: \${4:FieldWidgetType.<hid>}",
            "forField: \${5:Field__string.<hid>}",
            "configuration: {}",
            "",
        ].join("\n"),
    },
    {
        type: "form",
        description: "A new form config",
        folder: "forms",
        fileSuffix: ".form.yml",
        snippet: [
            "_hid: \${HID:Form}",
            "type: form",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:formName}",
            "label: \${3:Label}",
            "entity: \${4:Entity.<hid>}",
            "layouts: []",
            "actions: []",
            "actionLayout: []",
            "",
        ].join("\n"),
    },
    {
        type: "view",
        description: "A new view config",
        folder: "views",
        fileSuffix: ".view.yml",
        snippet: [
            "_hid: \${HID:View}",
            "type: view",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:viewName}",
            "label: \${3:Label}",
            "entity: \${4:Entity.<hid>}",
            "viewType:",
            "  table:",
            "    columns: []",
            "actions: []",
            "",
        ].join("\n"),
    },
    {
        type: "display",
        description: "A new display config",
        folder: "displays",
        fileSuffix: ".display.yml",
        snippet: [
            "_hid: \${HID:Display}",
            "type: display",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:displayName}",
            "label: \${3:Label}",
            "entity: \${4:Entity.<hid>}",
            "layouts: []",
            "actions: []",
            "",
        ].join("\n"),
    },
    {
        type: "menu",
        description: "A new menu entry",
        folder: "menus",
        fileSuffix: ".menu.yml",
        snippet: [
            "_hid: \${HID:Menu}",
            "type: menu",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:menuName}",
            "label: \${3:Label}",
            "icon: \${4:list}",
            "action:",
            "  link: \${5:Form.<hid>}",
            "",
        ].join("\n"),
    },
    {
        type: "layout",
        description: "A new layout config",
        folder: "layouts",
        fileSuffix: ".layout.yml",
        snippet: [
            "_hid: \${HID:Layout}",
            "type: layout",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:layoutName}",
            "label: \${3:Label}",
            "root:",
            "  layoutEngine: \${4:row}",
            "  regions: []",
            "",
        ].join("\n"),
    },
    {
        type: "persona",
        description: "A new persona config",
        folder: "personas",
        fileSuffix: ".persona.yml",
        snippet: [
            "_hid: \${HID:Persona}",
            "type: persona",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:personaName}",
            "label: \${3:Label}",
            "icon: \${4:user}",
            "color: \${5:blue}",
            "primaryMenu: \${6:Menu.<hid>}",
            "",
        ].join("\n"),
    },
    {
        type: "timeline",
        description: "A new timeline config",
        folder: "timelines",
        fileSuffix: ".timeline.yml",
        snippet: [
            "_hid: \${HID:Timeline}",
            "type: timeline",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:timelineName}",
            "label: \${3:Label}",
            "target: \${4:Entity.<hid>}",
            "sources:",
            "  versions: \${5|true,false|}",
            "  comments: \${6|true,false|}",
            "",
        ].join("\n"),
    },
    {
        type: "dashboard",
        description: "A new dashboard config",
        folder: "dashboards",
        fileSuffix: ".dashboard.yml",
        snippet: [
            "_hid: \${HID:Dashboard}",
            "type: dashboard",
            "bundle: \${1:Bundle.<bundleHid>}",
            "name: \${2:dashboardName}",
            "label: \${3:Label}",
            "layouts: []",
            "",
        ].join("\n"),
    },
];

export function findScaffold(type: string): Scaffold | undefined {
    return SCAFFOLDS.find((s) => s.type === type);
}
