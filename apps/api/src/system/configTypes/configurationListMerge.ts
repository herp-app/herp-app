import _ from 'lodash';

/**
 * @file The additive merge of the configuration lists inside a configuration document, as a
 * delivery uses it.
 *
 * A configuration list is a part of a document several parties add entries to: the placements of a form or a display
 * (`layouts[].slots`), the items of an enumeration, a list of menu hids, or the lists inside a part
 * of a document that a type describes itself (a list body). A delivery writes its own entries and never takes one out. An entry only the
 * instance or another app has stays behind the entry it stood behind. Removing an entry is an
 * explicit `removeConfigurationListEntry` operation.
 *
 * This file knows no configuration type. Which key of a type holds which list is said by the type
 * in its key rules (`merge`), and a type with lists of its own shape describes them as a list body
 * there: the columns of a view in view.configType, the sources of a timeline in timeline.configType,
 * the search fields of an entity in entity.configType.
 *
 * Two modes. An `owner` delivers the document itself: besides the lists it also writes the plain
 * keys next to them (a layout entry's other keys, the settings of a table view). A `dock` belongs to another
 * party: it only adds its entries and leaves everything else alone.
 *
 * Entries are told apart by what they are, not by their position: a column by its field, an item by
 * its key, a menu by its hid. A slot placement is known by its stable id first (`_hid`, an
 * `Item.<24 hex>` every placement carries once it was saved or delivered with one). A delivered
 * placement no id matches is known by what it shows: the hid of its field, view, display, timeline
 * or embedded layout — so a placement delivered before ids existed, or saved on the instance with
 * an id of its own in between, is still the same placement and takes the delivered id. A placement
 * that shows no such hid (a text, a message) falls back to its kind, slot and position. Delivered
 * with an id it only takes the place of one that has no id yet or holds the same content, so two
 * texts in one slot are two placements; delivered without an id it pairs by position as before ids
 * existed. Pure, no lookups.
 */

/**
 * What tells the entries of a list apart. `'hid'`: the entry is a reference itself (a menu hid).
 * `{ hid }`: a key of the entry holds a reference (the field of a column). `{ text }`: a key of the
 * entry holds a text (the path of a search field). An entry that is no object stands for itself.
 */
export type EntryIdentity = 'hid' | { readonly hid: string } | { readonly text: string };

/**
 * A part of a document that holds lists next to plain keys, as its type describes it: each list key
 * with what tells its entries apart. The lists merge entry by entry; the plain keys are written by
 * an owner and left alone by a dock.
 */
export interface IListBody {
    readonly lists: Readonly<Record<string, EntryIdentity>>;
    /**
     * The body sits one level down, under a key that names its variant (`table` or `kanban` of a
     * view type). An owner replaces a body of another variant, a dock into another variant fails.
     */
    readonly variants?: true;
}

/**
 * The kinds of configuration list a key rule or a field type can name: a list of placements, a map
 * of items by their key, a list of references, or a list body the type describes.
 */
export type ConfigurationListKind = 'slotList' | 'keyedMap' | 'refList' | IListBody;

/** Who delivers: the owner of the document, or a party that only docks entries into it. */
export type DeliveryMode = 'owner' | 'dock';

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
    return _.isPlainObject(value);
}

/** A reference as its hid string: the string itself, or the `_hid` of a populated document. */
function hidOf(value: unknown): string {
    if (isPlain(value) && value._hid !== undefined) {
        return String(value._hid);
    }
    return String(value);
}

/** The function that reads what an entry of a described list is told apart by. */
function identityOf(identity: EntryIdentity): (entry: unknown) => string {
    if (identity === 'hid') {
        return hidOf;
    }
    if ('hid' in identity) {
        return (entry) => hidOf(isPlain(entry) ? entry[identity.hid] : entry);
    }
    return (entry) => String(isPlain(entry) ? entry[identity.text] : entry);
}

/** The list keys of a described body, each with the function that tells its entries apart. */
function listsOf(body: IListBody): Array<[string, (entry: unknown) => string]> {
    return Object.entries(body.lists).map(([key, identity]) => [key, identityOf(identity)]);
}

/** What a slot placement is told apart by: the hid it shows, else `<kind>@<slotId>`. */
function slotIdentity(mapping: unknown): string {
    if (!isPlain(mapping)) {
        return String(mapping);
    }
    const element = isPlain(mapping.element) ? mapping.element : {};
    const kind = Object.keys(element).find((key) => Boolean(element[key])) ?? 'empty';
    const body = element[kind];
    if (isPlain(body)) {
        const referenceKey = Object.keys(body).find((key) => key.endsWith('Reference') && Boolean(body[key]));
        if (referenceKey) {
            return hidOf(body[referenceKey]);
        }
    }
    return `${kind}@${String(mapping.slotId)}`;
}

/** What a slot placement is known by: its stable id, and what it shows or where it sits. */
function slotKeys(mapping: unknown): IEntryKeys {
    const identity = slotIdentity(mapping);
    const id = isPlain(mapping) && typeof mapping._hid === 'string' && mapping._hid ? mapping._hid : undefined;
    const positional = identity.includes('@');
    return { id, identity, positional, ...(positional && isPlain(mapping) ? { content: mapping.element } : {}) };
}

/** Each identity with its occurrence among equal ones, so two entries of one list never share one. */
function numbered(identities: ReadonlyArray<string>): Array<string> {
    const seen = new Map<string, number>();
    return identities.map((identity) => {
        const count = seen.get(identity) ?? 0;
        seen.set(identity, count + 1);
        return `${identity}#${count}`;
    });
}

/** What an entry is known by. */
interface IEntryKeys {
    /** A stable id of the entry itself, when it carries one. */
    id?: string;
    /** What the entry is told apart by without an id: the hid it places, an item key. */
    identity: string;
    /**
     * The identity says where the entry sits, not what it is (a text in a slot). A delivered entry
     * with an id of its own then stands for an entry of the instance only while that one has no id
     * or holds the very same content.
     */
    positional?: boolean;
    /** What a positional entry holds, to tell the same entry under another id from another one. */
    content?: unknown;
}

/**
 * Which entry of the instance each delivered entry stands for, by index; undefined for a new one.
 * First by id, then, for the delivered entries no id matched, the first free entry of the same
 * identity — in order, so equal entries pair up by their occurrence.
 */
function matchEntries(existing: ReadonlyArray<IEntryKeys>, delivered: ReadonlyArray<IEntryKeys>): Array<number | undefined> {
    const taken = new Set<number>();
    const matches: Array<number | undefined> = delivered.map(() => undefined);

    delivered.forEach((keys, index) => {
        if (keys.id === undefined) {
            return;
        }
        const found = existing.findIndex((candidate, candidateIndex) => !taken.has(candidateIndex) && candidate.id === keys.id);
        if (found >= 0) {
            matches[index] = found;
            taken.add(found);
        }
    });

    delivered.forEach((keys, index) => {
        if (matches[index] !== undefined) {
            return;
        }
        // A positional entry delivered with an id is strict: every instance gives its placements
        // ids when it loads them, so the one it stands for either has none yet or is the same
        // content under the id the instance made. Delivered without an id it pairs by position, as
        // before ids existed, or each update would add it once more.
        const strict = keys.positional === true && keys.id !== undefined;
        const found = existing.findIndex((candidate, candidateIndex) =>
            !taken.has(candidateIndex) && candidate.identity === keys.identity
            && (!strict || candidate.id === undefined || _.isEqual(candidate.content, keys.content)));
        if (found >= 0) {
            matches[index] = found;
            taken.add(found);
        }
    });
    return matches;
}

/**
 * The delivered entries in their delivered order, each combined with the entry the instance has for
 * it. An entry only the instance has follows the delivered entry it stood behind, and comes first
 * when it stood before every delivered one.
 */
function mergeEntries<T>(
    existing: ReadonlyArray<T>,
    delivered: ReadonlyArray<T>,
    keysOf: (entry: T) => IEntryKeys,
    combine: (existing: T | undefined, delivered: T) => T,
): Array<T> {
    const matches = matchEntries(existing.map(keysOf), delivered.map(keysOf));
    const deliveredOf = new Map<number, number>();
    matches.forEach((existingIndex, deliveredIndex) => {
        if (existingIndex !== undefined) {
            deliveredOf.set(existingIndex, deliveredIndex);
        }
    });

    const leading: Array<T> = [];
    const behind = new Map<number, Array<T>>();
    let anchor: number | undefined;
    existing.forEach((entry, index) => {
        const deliveredIndex = deliveredOf.get(index);
        if (deliveredIndex !== undefined) {
            anchor = deliveredIndex;
            return;
        }
        if (anchor === undefined) {
            leading.push(entry);
        } else {
            behind.set(anchor, [...(behind.get(anchor) ?? []), entry]);
        }
    });

    const merged: Array<T> = [...leading];
    delivered.forEach((entry, index) => {
        const existingIndex = matches[index];
        merged.push(combine(existingIndex === undefined ? undefined : existing[existingIndex], entry));
        merged.push(...(behind.get(index) ?? []));
    });
    return merged;
}

/** A list merged entry by entry, the delivered entry replacing the one the instance has. */
function mergeList(existing: unknown, delivered: ReadonlyArray<unknown>, identityOf: (entry: unknown) => string): Array<unknown> {
    return mergeEntries(Array.isArray(existing) ? existing : [], delivered, (entry) => ({ identity: identityOf(entry) }), (_existing, entry) => _.cloneDeep(entry));
}

/**
 * The placements of one layout entry merged: known by their stable id, else by what they show. The
 * delivered placement replaces the one of the instance; without an id of its own it keeps the id
 * the instance gave it, so the placement stays the same one.
 */
function mergeSlots(existing: unknown, delivered: ReadonlyArray<unknown>): Array<unknown> {
    return mergeEntries(Array.isArray(existing) ? existing : [], delivered, slotKeys, (existingSlot, deliveredSlot) => {
        const merged: unknown = _.cloneDeep(deliveredSlot);
        const existingId = slotKeys(existingSlot).id;
        if (isPlain(merged) && merged._hid === undefined && existingId !== undefined) {
            return { _hid: existingId, ...merged };
        }
        return merged;
    });
}

function mergeKeyedMap(existing: unknown, delivered: Plain): Plain {
    const entries = mergeEntries<[string, unknown]>(
        isPlain(existing) ? Object.entries(existing) : [],
        Object.entries(delivered),
        ([key]) => ({ identity: key }),
        (_existing, [key, value]) => [key, _.cloneDeep(value)],
    );
    return Object.fromEntries(entries);
}

/** One layout entry of a slot list: its placements and visibility groups merged, the rest by mode. */
function combineLayoutEntry(existing: unknown, delivered: unknown, mode: DeliveryMode): unknown {
    if (!isPlain(delivered)) {
        return _.cloneDeep(delivered);
    }
    if (!isPlain(existing)) {
        return _.cloneDeep(delivered);
    }
    const combined: Plain = mode === 'owner' ? { ...existing, ..._.cloneDeep(delivered) } : { ...existing };
    if (Array.isArray(delivered.slots)) {
        combined.slots = mergeSlots(existing.slots, delivered.slots);
    } else if (existing.slots !== undefined) {
        combined.slots = existing.slots;
    }
    if (Array.isArray(delivered.visibilityGroups)) {
        combined.visibilityGroups = mergeList(existing.visibilityGroups, delivered.visibilityGroups, (group) => String(isPlain(group) ? group.name : group));
    } else if (existing.visibilityGroups !== undefined) {
        combined.visibilityGroups = existing.visibilityGroups;
    }
    return combined;
}

function mergeSlotList(existing: unknown, delivered: ReadonlyArray<unknown>, mode: DeliveryMode): Array<unknown> {
    return mergeEntries(
        Array.isArray(existing) ? existing : [],
        delivered,
        (entry) => ({ identity: hidOf(isPlain(entry) ? entry.layout : entry) }),
        (existingEntry, deliveredEntry) => combineLayoutEntry(existingEntry, deliveredEntry, mode),
    );
}

/** The variant of a body that sits under a variant key (`table`, `kanban`, …), and the body itself. */
function variantOf(value: unknown): [string, Plain] | undefined {
    if (!isPlain(value)) {
        return undefined;
    }
    const variant = Object.keys(value).find((key) => isPlain(value[key]));
    return variant ? [variant, value[variant] as Plain] : undefined;
}

/**
 * The lists of a body merged entry by entry, its plain keys written by an owner and left alone by
 * a dock.
 */
function mergeBodyLists(existing: Plain, delivered: Plain, description: IListBody, mode: DeliveryMode): Plain {
    const lists = new Map(listsOf(description));
    const body: Plain = { ...existing };
    for (const [key, value] of Object.entries(delivered)) {
        const identity = lists.get(key);
        if (identity && Array.isArray(value)) {
            body[key] = mergeList(body[key], value, identity);
        } else if (mode === 'owner') {
            body[key] = _.cloneDeep(value);
        }
    }
    return body;
}

/** A described body merged. Throws for a dock into a body of another variant. */
function mergeListBody(existing: unknown, delivered: Plain, description: IListBody, mode: DeliveryMode): unknown {
    if (!description.variants) {
        // Taken as delivered when the instance has none.
        return isPlain(existing) ? mergeBodyLists(existing, delivered, description, mode) : _.cloneDeep(delivered);
    }
    const deliveredVariant = variantOf(delivered);
    const existingVariant = variantOf(existing);
    if (!deliveredVariant) {
        return mode === 'owner' ? _.cloneDeep(delivered) : existing;
    }
    if (!existingVariant || existingVariant[0] !== deliveredVariant[0]) {
        if (mode === 'dock' && existingVariant) {
            throw new Error(`it is a ${existingVariant[0]}, the dock delivers entries of a ${deliveredVariant[0]}`);
        }
        return _.cloneDeep(delivered);
    }
    const [variant, deliveredBody] = deliveredVariant;
    return { ...(existing as Plain), [variant]: mergeBodyLists(existingVariant[1], deliveredBody, description, mode) };
}

/** The body a description speaks of inside a value: the value itself, or what sits under its variant key. */
function bodyOf(description: IListBody, value: unknown): Plain | undefined {
    if (description.variants) {
        return variantOf(value)?.[1];
    }
    return isPlain(value) ? value : undefined;
}

/** Whether a delivered value has the shape of the list; any other value is no list to merge. */
export function isConfigurationListShaped(kind: ConfigurationListKind, value: unknown): boolean {
    return kind === 'slotList' || kind === 'refList' ? Array.isArray(value) : isPlain(value);
}

/**
 * The list the instance has, with the delivered entries merged in. `delivered` must be list
 * shaped ({@link isConfigurationListShaped}). Throws for a dock into a body of another variant.
 */
export function mergeConfigurationList(kind: ConfigurationListKind, existing: unknown, delivered: unknown, mode: DeliveryMode): unknown {
    if (typeof kind === 'object') {
        return mergeListBody(existing, delivered as Plain, kind, mode);
    }
    switch (kind) {
        case 'refList':
            return mergeList(existing, delivered as ReadonlyArray<unknown>, hidOf);
        case 'keyedMap':
            return mergeKeyedMap(existing, delivered as Plain);
        case 'slotList':
            return mergeSlotList(existing, delivered as ReadonlyArray<unknown>, mode);
    }
}

/** What the entries of a table are told apart by, in their order: hids, item keys, `<kind>@<slotId>`. */
export function configurationListEntryIdentities(kind: ConfigurationListKind, value: unknown): Array<string> {
    if (typeof kind === 'object') {
        const body = bodyOf(kind, value) ?? {};
        return listsOf(kind).flatMap(([key, identity]) => (Array.isArray(body[key]) ? (body[key] as Array<unknown>).map(identity) : []));
    }
    switch (kind) {
        case 'refList':
            return Array.isArray(value) ? value.map(hidOf) : [];
        case 'keyedMap':
            return isPlain(value) ? Object.keys(value) : [];
        case 'slotList':
            return (Array.isArray(value) ? value : [])
                .flatMap((entry) => (isPlain(entry) && Array.isArray(entry.slots) ? entry.slots : []))
                .map(slotIdentity);
    }
}

/** The stable ids two placements of one layout entry share, each named once. */
export function duplicateSlotIds(value: unknown): Array<string> {
    const duplicates = new Set<string>();
    for (const layout of Array.isArray(value) ? value : []) {
        const seen = new Set<string>();
        for (const mapping of isPlain(layout) && Array.isArray(layout.slots) ? layout.slots : []) {
            const { id } = slotKeys(mapping);
            if (id === undefined) {
                continue;
            }
            if (seen.has(id)) {
                duplicates.add(id);
            }
            seen.add(id);
        }
    }
    return [...duplicates];
}

/** How many of the delivered entries the instance does not have yet. */
export function addedConfigurationListEntries(kind: ConfigurationListKind, existing: unknown, delivered: unknown): number {
    const present = new Set(numbered(configurationListEntryIdentities(kind, existing)));
    return numbered(configurationListEntryIdentities(kind, delivered)).filter((identity) => !present.has(identity)).length;
}

/**
 * The list without every entry of the given identity (a hid, an item key, `<kind>@<slotId>`), and
 * how many entries that were. A slot list loses the placement in each of its layout entries; named
 * by the stable id of a placement (`Item.…`) it loses exactly that one.
 */
export function removeConfigurationListEntries(kind: ConfigurationListKind, value: unknown, entry: string): { value: unknown; removed: number } {
    let removed = 0;
    const without = (list: ReadonlyArray<unknown>, identity: (item: unknown) => string): Array<unknown> => {
        const kept = list.filter((item) => identity(item) !== entry);
        removed += list.length - kept.length;
        return kept;
    };

    if (typeof kind === 'object') {
        const found = bodyOf(kind, value);
        if (!found) {
            return { value, removed };
        }
        const body: Plain = { ...found };
        for (const [key, identity] of listsOf(kind)) {
            if (Array.isArray(body[key])) {
                body[key] = without(body[key] as Array<unknown>, identity);
            }
        }
        const variant = kind.variants ? variantOf(value)?.[0] : undefined;
        return { value: variant ? { ...(value as Plain), [variant]: body } : body, removed };
    }

    switch (kind) {
        case 'refList':
            return Array.isArray(value) ? { value: without(value, hidOf), removed } : { value, removed };
        case 'keyedMap': {
            if (!isPlain(value) || !Object.hasOwn(value, entry)) {
                return { value, removed };
            }
            const { [entry]: _dropped, ...rest } = value;
            return { value: rest, removed: 1 };
        }
        case 'slotList': {
            if (!Array.isArray(value)) {
                return { value, removed };
            }
            const layouts = value.map((layout: unknown) =>
                (isPlain(layout) && Array.isArray(layout.slots)
                    ? { ...layout, slots: without(layout.slots, (slot) => (slotKeys(slot).id === entry ? entry : slotIdentity(slot))) }
                    : layout));
            return { value: layouts, removed };
        }
    }
}
