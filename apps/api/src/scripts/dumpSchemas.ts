import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";

import SystemConfigurationService from "../system/configurations/SystemConfigurationService.js";
import FieldService from "../system/fields/FieldService.js";
import { getFieldInstance } from "../system/fields/fields/index.js";

// External system-configuration registrars — these populate fields like `layouts`,
// `disableTenantScope`, `disableVersionSnapshot` that downstream
// schemas reference. Keep this list in sync with the ones called inside
// `apps/api/src/index.ts` (around the bootstrapSystem step).
import contentSystemConfiguration from "../system/content/ContentSystemConfigurations.js";
import layoutSystemConfiguration from "../system/layout/LayoutSystemConfigurations.js";
import userSystemConfiguration from "../system/user/UserSystemConfigurations.js";
import tenantSystemConfiguration from "../system/configurations/TenantSystemConfigurations.js";
import filterSystemConfiguration from "../system/filters/FilterSystemConfigurations.js";
import personaSystemConfiguration from "../system/personas/PersonaSystemConfigurations.js";
import versionSystemConfiguration from "../system/versions/VersionSystemConfigurations.js";
import commentSystemConfiguration from "../system/comments/CommentSystemConfigurations.js";
import notificationSystemConfiguration from "../system/notifications/NotificationSystemConfigurations.js";
import workflowTaskSystemConfiguration from "../system/workflows/tasks/WorkflowTaskSystemConfigurations.js";
import roleSystemConfiguration from "../system/user/RoleSystemConfigurations.js";
import userApiKeysSystemConfiguration from "../system/user/UserApiKeysSystemConfigurations.js";
import userDevicesLoggedInSystemConfiguration from "../system/user/UserDevicesLoggedInSystemConfigurations.js";

import BundleSchema from "../system/bundles/BundleSchema.js";
import EntitySchema from "../system/entities/EntitySchema.js";
import FieldWidgetSchema from "../system/fieldWidgets/FieldWidgetSchema.js";
import FieldWidgetTypeSchema from "../system/fieldWidgets/FieldWidgetTypeSchema.js";
import FormSchema from "../system/forms/FormSchema.js";
import ViewSchema from "../system/views/ViewSchema.js";
import DisplaySchema from "../system/displays/DisplaySchema.js";
import MenuSchema from "../system/menu/MenuSchema.js";
import LayoutSchema from "../system/layout/LayoutSchema.js";
import LayoutEmbeddedSchema from "../system/layout/embedded/LayoutEmbeddedSchema.js";
import PersonaSchema from "../system/personas/PersonaSchema.js";
import AppSchema from "../system/apps/model/AppSchema.js";
import TimelineSchema from "../system/timelines/TimelineSchema.js";
import WorkflowSchema from "../system/workflows/WorkflowSchema.js";
import FilterSchema from "../system/filters/FilterSchema.js";
import DashboardSchema from "../system/dashboards/DashboardSchema.js";

import type { ISchema } from "../system/schemas/ISchema.js";
import type { IField } from "../system/fields/Field.js";
import type { IFields } from "../system/fields/fields/index.js";
import fieldClasses from "../system/fields/fields/index.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file Constructs every known config-level Schema, calls `getDefinition()` to obtain
 * the runtime ISchema, and writes a JSON dump that the vscode-herp extension
 * consumes for autocomplete + diagnostics.
 *
 * Why runtime instead of static AST: the schemas in `apps/api/src/system/*Schema.ts`
 * use a few different construction patterns (`setField`, `this._fields = this.load(...).fields`,
 * imported sub-schemas, FieldBlocks composing other Field types). `getDefinition()`
 * normalises all of them into one ISchema/IField shape, so the dump captures
 * the truth without us reverse-engineering each pattern.
 *
 * A field config has no schema class, so its common keys are written by hand here
 * (`dumpFieldVariants`), the keys `bundle` and `feature` included.
 *
 * Run: pnpm --filter api dump-schemas
 */

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../../");
const OUT_PATH = path.join(REPO_ROOT, "tools/vscode-herp/src/schema/schemas.generated.json");

interface FieldDef {
    key: string;
    optional: boolean;
    fieldType?: string;
    label?: string;
    description?: string;
    references?: string[];
    nested?: FieldDef[];
    isList?: boolean;
}

interface SchemaDef {
    schemaName: string;
    yamlType: string;
    sourceFile: string;
    fields: FieldDef[];
}

/**
 * Bootstraps just enough of FieldService to satisfy schema constructors. The
 * production init() also loads user fields from disk; we only need system fields
 * (hardcoded inside SystemConfigurationService) for the schemas to wire up.
 */
function loadSystemFieldsOnly(): void {
    const fieldService = FieldService.getInstance();
    const fields: unknown = (fieldService as unknown as { fields: unknown[] }).fields;
    if (Array.isArray(fields) && fields.length > 0) { return; } // already loaded

    const sysConf = SystemConfigurationService.getInstance() as unknown as {
        _systemConfigurations: Array<{ configuration: { type: string }; protectedFields: string[] }>;
        _externalConfigurations: Array<{ configuration: { type: string }; protectedFields: string[] }>;
    };

    // Pull fields from BOTH _systemConfigurations and _externalConfigurations.
    // setSystemRelevantConfiguration → _systemConfigurations; setConfiguration → _externalConfigurations.
    const allFieldConfigs = [
        ...sysConf._systemConfigurations.filter((c) => c.configuration.type === "field"),
        ...sysConf._externalConfigurations.filter((c) => c.configuration.type === "field"),
    ];

    for (const config of allFieldConfigs) {
        try {
            const field = getFieldInstance(config.configuration as unknown as IFields);
            for (const protectedPath of config.protectedFields) { field.protect(protectedPath); }
            (fieldService as unknown as { fields: unknown[] }).fields.push(field);
        } catch (e) {
            console.warn(`Skipping system field ${(config.configuration as unknown as { name?: string }).name}: ${(e as Error).message}`);
        }
    }
}

function camelCase(name: string): string {
    return name.charAt(0).toLowerCase() + name.slice(1);
}

const PRIMITIVE_REQUIRED = ["string", "number", "boolean", "date", "serial", "password", "filter", "schema", "hid"];

/**
 * Maps a single IField (the runtime field definition) to my plugin's FieldDef.
 * Recurses into nested `fields:` / `items:` / reference targets.
 */
function fieldFromIField(key: string, field: IField): FieldDef {
    const def: FieldDef = {
        key,
        optional: !!field.optional,
    };
    if (typeof field.fieldType === "string") { def.fieldType = field.fieldType; }
    if (typeof (field as { label?: unknown }).label === "string") { def.label = (field as { label: string }).label; }
    if (typeof field.description === "string") { def.description = field.description; }

    // Single reference: { reference: { type: "X" } }
    const ref = (field as { reference?: { type?: string } }).reference;
    if (ref?.type) { def.references = [ref.type]; }
    // Multi reference: { references: [{ type: "X" }, ...] }
    const refs = (field as { references?: Array<{ type?: string }> }).references;
    if (Array.isArray(refs) && refs.length > 0) {
        const targets = refs.map((r) => r?.type).filter((t): t is string => typeof t === "string");
        if (targets.length) { def.references = targets; }
    }

    // FieldBlock / FieldDocument: nested `fields: ISchema`
    const subFields = (field as { fields?: ISchema }).fields;
    if (subFields && typeof subFields === "object" && !Array.isArray(subFields)) {
        const nested: FieldDef[] = [];
        for (const [childKey, childField] of Object.entries(subFields)) {
            nested.push(fieldFromIField(childKey, childField as IField));
        }
        if (nested.length) { def.nested = nested; }
    }

    // FieldMultiple / FieldKeyValue: items
    const items = (field as { items?: IField | string }).items;
    if (items !== undefined) {
        def.isList = field.fieldType === "multiple"; // keyValue is map-style, not list
        if (typeof items === "string") {
            const m = /^([A-Z][A-Za-z0-9_]*)\./.exec(items);
            if (m) {
                def.nested = [
                    { key: "items", optional: false, references: [m[1]] },
                    ...(def.nested ?? []),
                ];
            }
        } else if (typeof items === "object") {
            def.nested = [
                fieldFromIField("items", items),
                ...(def.nested ?? []),
            ];
        }
    }

    return def;
}

function fieldsFromISchema(schema: ISchema): FieldDef[] {
    const out: FieldDef[] = [];
    for (const [key, field] of Object.entries(schema)) {
        out.push(fieldFromIField(key, field as IField));
    }
    return out;
}

interface SchemaInstance { getDefinition(): ISchema; }
type SchemaCtor = new () => SchemaInstance;

const SCHEMAS: Array<{ ctor: SchemaCtor; yamlType: string; schemaName: string; sourceFile: string; }> = [
    { ctor: BundleSchema as SchemaCtor, yamlType: "bundle", schemaName: "Bundle", sourceFile: "apps/api/src/system/bundles/BundleSchema.ts" },
    { ctor: EntitySchema as SchemaCtor, yamlType: "entity", schemaName: "Entity", sourceFile: "apps/api/src/system/entities/EntitySchema.ts" },
    { ctor: FieldWidgetSchema as SchemaCtor, yamlType: "fieldWidget", schemaName: "FieldWidget", sourceFile: "apps/api/src/system/fieldWidgets/FieldWidgetSchema.ts" },
    { ctor: FieldWidgetTypeSchema as SchemaCtor, yamlType: "fieldWidgetType", schemaName: "FieldWidgetType", sourceFile: "apps/api/src/system/fieldWidgets/FieldWidgetTypeSchema.ts" },
    { ctor: FormSchema as SchemaCtor, yamlType: "form", schemaName: "Form", sourceFile: "apps/api/src/system/forms/FormSchema.ts" },
    { ctor: ViewSchema as SchemaCtor, yamlType: "view", schemaName: "View", sourceFile: "apps/api/src/system/views/ViewSchema.ts" },
    { ctor: DisplaySchema as SchemaCtor, yamlType: "display", schemaName: "Display", sourceFile: "apps/api/src/system/displays/DisplaySchema.ts" },
    { ctor: MenuSchema as SchemaCtor, yamlType: "menu", schemaName: "Menu", sourceFile: "apps/api/src/system/menu/MenuSchema.ts" },
    { ctor: LayoutSchema as SchemaCtor, yamlType: "layout", schemaName: "Layout", sourceFile: "apps/api/src/system/layout/LayoutSchema.ts" },
    { ctor: LayoutEmbeddedSchema as SchemaCtor, yamlType: "layoutEmbedded", schemaName: "LayoutEmbedded", sourceFile: "apps/api/src/system/layout/embedded/LayoutEmbeddedSchema.ts" },
    { ctor: PersonaSchema as SchemaCtor, yamlType: "persona", schemaName: "Persona", sourceFile: "apps/api/src/system/personas/PersonaSchema.ts" },
    { ctor: AppSchema as SchemaCtor, yamlType: "app", schemaName: "App", sourceFile: "apps/api/src/system/apps/AppSchema.ts" },
    { ctor: TimelineSchema as SchemaCtor, yamlType: "timeline", schemaName: "Timeline", sourceFile: "apps/api/src/system/timelines/TimelineSchema.ts" },
    { ctor: WorkflowSchema as SchemaCtor, yamlType: "workflow", schemaName: "Workflow", sourceFile: "apps/api/src/system/workflows/WorkflowSchema.ts" },
    { ctor: FilterSchema as unknown as SchemaCtor, yamlType: "filter", schemaName: "Filter", sourceFile: "apps/api/src/system/filters/FilterSchema.ts" },
    { ctor: DashboardSchema as SchemaCtor, yamlType: "dashboard", schemaName: "Dashboard", sourceFile: "apps/api/src/system/dashboards/DashboardSchema.ts" },
];

function dumpFieldVariants(): SchemaDef {
    // For type=field configs: dump the union of every FieldX class's static schema.
    // Each FieldX has `static schema = new SchemaStarter("Field__<sub>", joiRaw)` — we
    // can't easily introspect Joi, but the per-fieldType extras are well-known and
    // captured by the fallback table on the plugin side. Here we emit the common
    // base by extracting from FieldString (the plainest member), which carries the
    // shared parent-class fields.
    void PRIMITIVE_REQUIRED;
    const definition: ISchema = {
        type: { type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "type", label: "Type" },
        fieldType: { type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "fieldType", label: "Field type" },
        bundle: { type: "field", fieldType: "reference", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "bundle", label: "Bundle", reference: { type: "Bundle" } },
        // Label and description of the system field `feature`, which the schema classes attach.
        feature: {
            type: "field", fieldType: "reference", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: FEATURE_KEY, label: "Feature",
            description: "The feature of its bundle the document belongs to. Without it the document is part of the core of the bundle.",
            optional: true, reference: { type: "Feature" },
        },
        name: { type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "name", label: "Name" },
        label: { type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "label", label: "Label" },
        description: { type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "description", label: "Description", optional: true },
        optional: { type: "field", fieldType: "boolean", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "optional", label: "Optional", optional: true },
        protected: { type: "field", fieldType: "boolean", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "protected", label: "Protected", optional: true },
        forbidden: { type: "field", fieldType: "boolean", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "forbidden", label: "Forbidden", optional: true },
        defaultValue: { type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "defaultValue", label: "Default value", optional: true },
        options: { type: "field", fieldType: "block", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "options", label: "Options", optional: true, fields: {} },
        defaultInputWidget: { type: "field", fieldType: "reference", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "defaultInputWidget", label: "Input widget", optional: true, reference: { type: "FieldWidget" } },
        defaultDisplayWidget: { type: "field", fieldType: "reference", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "defaultDisplayWidget", label: "Display widget", optional: true, reference: { type: "FieldWidget" } },
        expressions: { type: "field", fieldType: "keyValue", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "expressions", label: "Expressions", optional: true, items: {} as IField },
    };
    void fieldClasses;
    return {
        schemaName: "Field",
        yamlType: "field",
        sourceFile: "apps/api/src/system/fields/Field.ts (composed from FieldX subclasses)",
        fields: fieldsFromISchema(definition),
    };
}

async function main() {
    SystemConfigurationService.getInstance(); // triggers hardcoded config load
    // Run external registrars (mirrors the order in apps/api/src/index.ts).
    for (const register of [
        contentSystemConfiguration,
        layoutSystemConfiguration,
        userSystemConfiguration,
        tenantSystemConfiguration,
        filterSystemConfiguration,
        personaSystemConfiguration,
        versionSystemConfiguration,
        commentSystemConfiguration,
        notificationSystemConfiguration,
        workflowTaskSystemConfiguration,
        roleSystemConfiguration,
        userApiKeysSystemConfiguration,
        userDevicesLoggedInSystemConfiguration,
    ]) {
        try { register(); } catch (e) {
            console.warn(`Skipping ${register.name}: ${(e as Error).message}`);
        }
    }
    loadSystemFieldsOnly();

    const out: Record<string, SchemaDef> = {};

    for (const meta of SCHEMAS) {
        try {
            const instance = new meta.ctor();
            const definition = instance.getDefinition();
            out[meta.yamlType] = {
                schemaName: meta.schemaName,
                yamlType: meta.yamlType,
                sourceFile: meta.sourceFile,
                fields: fieldsFromISchema(definition),
            };
        } catch (e) {
            console.warn(`Skipping ${meta.schemaName}: ${(e as Error).message}`);
        }
    }

    out["field"] = dumpFieldVariants();

    fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n", "utf8");
    console.log(`Wrote ${Object.keys(out).length} schemas → ${path.relative(REPO_ROOT, OUT_PATH)}`);
    for (const [type, def] of Object.entries(out)) {
        const refKeys = def.fields.filter((f) => f.references).length;
        const nestedKeys = def.fields.filter((f) => f.nested).length;
        console.log(`  ${type.padEnd(18)} ${def.fields.length} fields (${refKeys} refs, ${nestedKeys} nested)`);
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
