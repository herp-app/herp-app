import { CONFIG_TYPES, type ConfigTypeName } from "herp-types";

/**
 * @file The config types the admin tools know, as a local allow-list. The path and the hid prefix
 * of a type come from the core's type table (CONFIG_TYPES). What can be done with a type is stated
 * here, per route file of the core: whether it has a schema route, whether it has create and update
 * routes, and whether it has a delete route. A type that is not listed here is never called. Left
 * out on purpose: app, appInstance, appSettings, list, counter and translation.
 */

/** What the admin tools may do with one config type. */
export interface IConfigCatalogEntry {
    /** The yml type, as the tools take it. */
    type: string;
    /** The prefix of the type's hids. A field hid carries its field type too: Field__<fieldType>.<id>. */
    prefix: string;
    /** The list path below /api. One document is at `${path}/${hid}`. */
    path: string;
    /** The path of the type's schema, when it has a schema route. */
    schemaPath?: string;
    /** The core has create and update routes for the type. */
    write: boolean;
    /** The core has a delete route for the type. */
    remove: boolean;
}

/** The capabilities of a type, without the parts the core's table gives. */
interface ICapabilities {
    schema: boolean;
    write: boolean;
    remove: boolean;
}

const FULL: ICapabilities = { schema: true, write: true, remove: true };
const NO_DELETE: ICapabilities = { schema: true, write: true, remove: false };
const READ_ONLY: ICapabilities = { schema: false, write: false, remove: false };

/** The allow-list. A Map, so an inherited name like "constructor" is no type. */
const CAPABILITIES = new Map<ConfigTypeName, ICapabilities>([
    ["bundle", FULL],
    ["menu", FULL],
    ["persona", FULL],
    ["assetType", FULL],
    ["timeline", FULL],
    ["workflow", FULL],
    ["entity", NO_DELETE],
    ["form", NO_DELETE],
    ["view", NO_DELETE],
    ["display", NO_DELETE],
    ["dashboard", NO_DELETE],
    ["layout", NO_DELETE],
    // The schema of a field comes with its field type (/fields/types).
    ["field", { schema: false, write: true, remove: false }],
    // The configuration schema of a widget comes with its widget type (/fieldWidgets/types).
    ["fieldWidget", { schema: false, write: true, remove: true }],
    ["fieldWidgetType", READ_ONLY],
    ["layoutEmbedded", READ_ONLY],
]);

function buildCatalog(): IConfigCatalogEntry[] {
    const entries: IConfigCatalogEntry[] = [];
    for (const info of CONFIG_TYPES) {
        const capabilities = CAPABILITIES.get(info.type);
        // A type without a path cannot be read by hid, so it cannot be in the catalog.
        if (!capabilities || !("restPath" in info)) continue;
        entries.push({
            type: info.type,
            prefix: info.prefix,
            path: info.restPath,
            ...(capabilities.schema ? { schemaPath: `${info.restPath}/schema` } : {}),
            write: capabilities.write,
            remove: capabilities.remove,
        });
    }
    return entries;
}

/** Every config type the admin tools know. */
export const CONFIG_CATALOG: ReadonlyArray<IConfigCatalogEntry> = buildCatalog();

const BY_TYPE = new Map<string, IConfigCatalogEntry>(CONFIG_CATALOG.map((entry) => [entry.type, entry]));

/** The catalog row of a type, or nothing for a type the admin tools do not know. */
export function catalogEntryOf(type: unknown): IConfigCatalogEntry | undefined {
    return typeof type === "string" ? BY_TYPE.get(type) : undefined;
}

/** A hid with one type part and one id part, both of characters that cannot change a URL path. */
const PATH_SAFE_HID = /^([\w-]+)\.[\w-]+$/;

/** The separator between the family and the member of a hid type, as in Field__string. */
const TYPE_SEPARATOR = "__";

/**
 * Whether the hid belongs to the type of the row. The hid goes into a URL path as it is, so a
 * suffix like "x/schema" or "x?populateLevel=5" would leave the type's own route. A field hid
 * carries its field type (Field__string.<id>), every other hid is the bare prefix and the id.
 */
export function isHidOfEntry(entry: IConfigCatalogEntry, hid: unknown): hid is string {
    if (typeof hid !== "string") return false;
    const hidType = PATH_SAFE_HID.exec(hid)?.[1];
    if (hidType === undefined) return false;
    if (entry.type !== "field") return hidType === entry.prefix;
    const family = `${entry.prefix}${TYPE_SEPARATOR}`;
    return hidType.startsWith(family) && hidType.length > family.length;
}

/** How a hid of the type looks, for a refusal text. */
export function hidShapeOf(entry: IConfigCatalogEntry): string {
    return entry.type === "field" ? `${entry.prefix}__<fieldType>.<id>` : `${entry.prefix}.<id>`;
}
