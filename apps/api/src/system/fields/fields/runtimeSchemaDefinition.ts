import type { ISchema as ISchemaBase } from "herp-types";
import { sortedSchemaEntries } from "herp-core";
import type { ISchema as ISchemaInternal } from "../../schemas/ISchema.js";
import Schema from "../../schemas/Schema.js";
import { extractEmbeddedWidgets, reattachEmbeddedWidgets } from "./dynamicDocumentEmbeddedWidgets.js";

/**
 * @file Serializes an effective runtime schema for the client, every entry through its field class.
 */

/**
 * The effective runtime schema as the CLIENT needs it: every entry is run
 * through its field class and serialized with `getDefinition()`, exactly like
 * statically configured entity fields — composites gain their component
 * fields (a measure its `fields.unit` enumeration with items and symbols),
 * enumerations their resolved `items`. The stored entries are bare
 * definitions; a widget fed with them has no unit list to offer, and a
 * measure typed without a unit then fails the pair rule on save.
 *
 * Per entry and tolerant: an entry the field constructor rejects (e.g. a
 * `normalizeTo` outside its units) is passed through unchanged — the write
 * path reports that configuration error with its proper message, this read
 * path must never blank the whole schema for one bad entry. Embedded widget
 * objects are a rendering concern the constructors reject, so they are
 * detached first and reattached to the hydrated entry.
 *
 * The returned map is in the EFFECTIVE order (see `sortedSchemaEntries`): a
 * client that renders it by key order shows the authored order, and each
 * entry keeps its explicit `order` — the field classes know no such key and
 * would drop it, so it is carried across the hydration.
 */
export function toRuntimeSchemaDefinition(schema: ISchemaBase, name: string): ISchemaBase {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of sortedSchemaEntries(schema as Record<string, unknown>)) {
        out[key] = hydrateEntry(key, entry, name);
    }
    return out as ISchemaBase;
}

function hydrateEntry(key: string, entry: unknown, name: string): unknown {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) { return entry; }
    const { order, ...entryWithoutOrder } = entry as Record<string, unknown>;
    const { stripped, widgets } = extractEmbeddedWidgets(entryWithoutOrder);
    try {
        const definition = new Schema(`${name}__${key}`, { generateHid: false })
            .load({ [key]: stripped } as unknown as ISchemaInternal)
            .getDefinition()[key] as unknown as Record<string, unknown>;
        const hydrated = reattachEmbeddedWidgets(definition, widgets);
        return order !== undefined ? { ...hydrated, order } : hydrated;
    } catch {
        return entry;
    }
}
