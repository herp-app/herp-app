import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type HerpConnect from "herp-connect";
import { errorResult } from "herp-mcp";
import { CONFIG_CATALOG, isHidOfEntry, type IConfigCatalogEntry } from "./configCatalog.js";
import { answer, bundleHidOf, documentPathOf, entryOf, recordOf, rowsOf, typeParameter } from "./introspectionTools.js";

/**
 * @file The write tools of the admin server: create, update and delete of config documents. Every
 * call runs on the caller's connector, so the role of the caller's api key decides per type in
 * herp. The tools add guards herp does not have on these routes. An update that needs one reads the
 * stored document first, once and past the connector's cache:
 * - an entity update that sends `fields` must send the full map: every stored key with its hid. A
 *   stored key that is left out, sent as null or sent with another field is refused, so no field
 *   can leave the entity and lose its stored values in every record. The field diff of herp's
 *   EntityService works on the map it gets, so the tools do not rely on a merge before it;
 * - a field that is new in an entity must sit under a key equal to its own name. herp links a new field under the entity key, and when the key is not the field's name it
 *   writes a second, incomplete field file with the same hid under the key's name. The tools read
 *   each new field past the cache to check its name. A stored link under another key stays allowed;
 * - an entity is created without fields (system field keys aside): herp writes a new entity's file
 *   with an empty fields map, so fields sent on create are gone after a restart;
 * - a field update that changes `fieldType` is refused;
 * - an update that changes `name` or `bundle` is refused: herp has no rename on these routes, so the
 *   running system and the yml files would hold different names, or two files one hid;
 * - `__migration`, the channel for decisions about stored values, is never sent.
 * A bundle is deleted only when no document of any type in the catalog and no installed app names
 * it: herp would unlink the bundle and leave them pointing at nothing. The lists are read as the
 * caller, so the check sees what the caller's key may read.
 * A name must be a config name and a reserved key is refused, both before any call. When a stored
 * document or a list cannot be read or checked, nothing is written. The answer of a write is the
 * saved document reduced to `_hid`, name and label. The update description tells how herp merges,
 * that a field document takes a sent list whole (SchemaStarter replaces lists there), and that an
 * entity takes the full fields map with a new field under its own name.
 */

/** Adds a document, changes nothing that exists. */
const ADDS_ONLY = { readOnlyHint: false, destructiveHint: false };
/** Changes the sent keys of one document; the same call twice gives the same document. */
const CHANGES_KEYS = { readOnlyHint: false, idempotentHint: true };
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true };

/** The system fields every entity has. herp never takes them out, and never links them as new fields. */
const SYSTEM_FIELD_KEYS: ReadonlySet<string> = new Set(["createdAt", "createdBy", "updatedAt", "updatedBy", "deleted"]);

/** The rule herp has for a name that becomes part of a config file path. */
const CONFIG_NAME = /^[a-zA-Z0-9_-]+$/;

/** The side channel of herp's update routes for decisions about stored values. */
const MIGRATION_KEY = "__migration";

/** The list of the installed apps. No tool serves the type; the bundle guard only reads which bundle an app uses. */
const APPS_PATH = "/apps";

/** How many documents of one type a refusal names before it cuts the list. */
const NAMED_PER_TYPE = 3;

type Values = Record<string, unknown>;

const valuesParameter = (what: string) => z.record(z.unknown()).describe(what);

/** A name like "constructor" or "toString": every object has it, so it can never be a key of ours. */
function isReservedName(key: string): boolean {
    return key === "prototype" || key in Object.prototype;
}

/** The catalog row of a type that can be written; throws the refusal for a read-only one. */
function writableEntryOf(type: string): IConfigCatalogEntry {
    const entry = entryOf(type);
    if (!entry.write) throw new Error(`The type ${entry.type} can only be read.`);
    return entry;
}

/** Refuses what must never go to herp, whatever the type: a decision, a reserved key, a bad name. */
function checkValues(entry: IConfigCatalogEntry, values: Values): void {
    for (const key of Object.keys(values)) {
        if (key === MIGRATION_KEY) {
            throw new Error(`"${MIGRATION_KEY}" cannot be sent: these tools never decide what happens to stored values.`);
        }
        if (isReservedName(key)) throw new Error(`The key ${JSON.stringify(key)} is a reserved name and cannot be sent.`);
    }
    if (Object.hasOwn(values, "name")) {
        const name = values.name;
        if (typeof name !== "string" || !CONFIG_NAME.test(name)) {
            throw new Error(`The name ${JSON.stringify(name)} is no config name: it may hold letters, digits, "_" and "-" only.`);
        }
    }
    if (entry.type === "entity" && Object.hasOwn(values, "fields")) checkFieldKeys(values.fields);
}

/** The `fields` of an entity as sent: a map of field key to field. A key names the field in the entity from then on. */
function checkFieldKeys(fields: unknown): Values {
    const map = recordOf(fields);
    if (!map) throw new Error("fields must be a map of field key to field hid. To leave the fields as they are, do not send the key.");
    for (const key of Object.keys(map)) {
        if (!CONFIG_NAME.test(key) || isReservedName(key)) {
            throw new Error(`The field key ${JSON.stringify(key)} cannot be used: a key may hold letters, digits, "_" and "-" only and no reserved name.`);
        }
    }
    return map;
}

/** The hid of a field in an entity's map: stored as a hid, or given as the field itself. */
function fieldHidOf(value: unknown): string | undefined {
    if (typeof value === "string") return value;
    const hid = recordOf(value)?._hid;
    return typeof hid === "string" ? hid : undefined;
}

/**
 * The stored document, read past the connector's cache, because a guard must see what herp has now.
 *
 * @throws Error when herp answers no document.
 */
async function readStored(connector: HerpConnect, path: string): Promise<Values> {
    const stored = recordOf((await connector.rest.get<unknown>(path, undefined, { cache: false })).data);
    if (!stored) throw new Error("The stored document could not be checked, so nothing was changed.");
    return stored;
}

/**
 * Refuses an update that gives the document another name or another bundle. herp has no rename on
 * its update routes: it finds a config file by name and bundle, so a new name leaves the running
 * system and the yml apart (entity, field) or writes a second file with the same hid (bundle, menu
 * and the other types). The unchanged value passes.
 */
function checkIdentity(entry: IConfigCatalogEntry, stored: Values, sent: Values): void {
    if (Object.hasOwn(sent, "name")) {
        if (typeof stored.name !== "string") throw new Error("The name of the stored document could not be checked, so nothing was changed.");
        if (sent.name !== stored.name) {
            throw new Error(
                `This update would rename the ${entry.type} from ${JSON.stringify(stored.name)} to ${JSON.stringify(sent.name)}. `
                + "herp has no rename on this path: the running system and the config files would hold different names. "
                + "Leave name out. If the document has to be renamed, tell the admin, a rename is theirs to do in herp.",
            );
        }
    }
    // A bundle is in no bundle; herp drops the key there.
    if (entry.type !== "bundle" && Object.hasOwn(sent, "bundle")) {
        const storedBundle = bundleHidOf(stored.bundle);
        if (storedBundle === undefined) throw new Error("The bundle of the stored document could not be checked, so nothing was changed.");
        const sentBundle = bundleHidOf(sent.bundle);
        if (sentBundle !== storedBundle) {
            throw new Error(
                `This update would move the ${entry.type} from the bundle ${storedBundle} to ${JSON.stringify(sentBundle ?? sent.bundle)}. `
                + "herp cannot move a document to another bundle on this path: its config file stays in the old one. "
                + "Leave bundle out. If the document has to move, tell the admin.",
            );
        }
    }
}

/** How an entity's `fields` is sent, as the refusals say it. */
const FULL_MAP_RULE = "Send the full fields map, every stored key with its hid, and add new fields to it.";

/**
 * Refuses an entity update whose `fields` is not the full map. Every stored key must be sent with
 * its own field: a key sent as null or with another field takes the stored field out, and herp then
 * deletes its values in every record (it still answers the field as kept). A key that is left out
 * would do the same wherever the map reaches herp's field diff unmerged, so it is refused too. A stored field under a second key is refused too: its values stay under the first key, and
 * the config file never gets the second. The system fields may be left out, herp keeps them.
 *
 * @returns the hids of the stored fields, so the caller can tell which sent fields are new.
 */
function checkEntityFields(stored: Values, sent: Values): Set<string> {
    // A real entity always has its system fields, so no map means the read was reduced or broken.
    const storedFields = recordOf(stored.fields);
    if (!storedFields) throw new Error("The fields of the stored entity could not be checked, so nothing was changed.");

    const lost: string[] = [];
    const missing: string[] = [];
    const keyOfHid = new Map<string, string>();
    for (const [key, value] of Object.entries(storedFields)) {
        const hid = fieldHidOf(value);
        if (hid === undefined) throw new Error(`The field ${JSON.stringify(key)} of the stored entity could not be checked, so nothing was changed.`);
        keyOfHid.set(hid, key);
        if (!Object.hasOwn(sent, key)) {
            if (!SYSTEM_FIELD_KEYS.has(key)) missing.push(`${key} (${hid})`);
        } else if (fieldHidOf(sent[key]) !== hid) {
            lost.push(`${key} (${hid})`);
        }
    }
    if (lost.length > 0) {
        throw new Error(
            `This update would take ${lost.length === 1 ? "the field" : "the fields"} ${lost.join(", ")} out of the entity: `
            + "a field key sent as null, or with another field, removes the stored field. "
            + "herp then deletes the stored values of a removed field in every record, so these tools refuse it. "
            + `${FULL_MAP_RULE} If a field really has to go, tell the admin to remove it in herp.`,
        );
    }
    for (const [key, value] of Object.entries(sent)) {
        const hid = fieldHidOf(value);
        const storedKey = hid === undefined ? undefined : keyOfHid.get(hid);
        if (storedKey !== undefined && storedKey !== key) {
            throw new Error(
                `The field ${hid} is already in the entity under the key ${JSON.stringify(storedKey)}, so it cannot be added as ${JSON.stringify(key)}. `
                + "The stored values of a field stay under its key. If the key has to change, tell the admin to rename the field in herp.",
            );
        }
    }
    if (missing.length > 0) {
        throw new Error(
            `This update leaves ${missing.length === 1 ? "the stored field" : "the stored fields"} ${missing.join(", ")} out of fields. `
            + "A field that is not sent can leave the entity, and herp then deletes its stored values in every record, so these tools refuse it. "
            + `${FULL_MAP_RULE} To take a field out, tell the admin to do it in herp.`,
        );
    }
    return new Set(keyOfHid.keys());
}

/**
 * Refuses a field that is new in the entity under a key that is not the field's own name. herp
 * links a new field under the key, and for a key that is not the field's name it writes a second
 * field file under the key's name, with the same hid but without the rest of the field (items,
 * assetType and the others); that copy can win on the next start and break the entity. Each new
 * field is read past the cache, all at once. A system field key is skipped, herp never links it.
 *
 * @param storedHids the hids the entity holds already; their links are not new, under any key.
 * @throws Error when a new field is given by no field hid, cannot be read or has no name.
 */
async function checkNewFieldKeys(connector: HerpConnect, sent: Values, storedHids: ReadonlySet<string>): Promise<void> {
    const fieldEntry = entryOf("field");
    const added: Array<[string, string, string]> = [];
    for (const [key, value] of Object.entries(sent)) {
        if (SYSTEM_FIELD_KEYS.has(key)) continue;
        const hid = fieldHidOf(value);
        if (hid !== undefined && storedHids.has(hid)) continue;
        if (hid === undefined || !isHidOfEntry(fieldEntry, hid)) {
            throw new Error(`The field key ${JSON.stringify(key)} must name a field by its hid (Field__<fieldType>.<id>), so nothing was changed.`);
        }
        added.push([key, hid, documentPathOf(fieldEntry, hid)]);
    }
    await Promise.all(added.map(async ([key, hid, path]) => {
        let field: Values;
        try {
            field = await readStored(connector, path);
        } catch (error) {
            throw new Error(`The new field ${hid} under the key ${JSON.stringify(key)} could not be read, so nothing was changed (${reasonOf(error)}).`);
        }
        if (typeof field.name !== "string") {
            throw new Error(`The name of the new field ${hid} under the key ${JSON.stringify(key)} could not be checked, so nothing was changed.`);
        }
        if (field.name !== key) {
            throw new Error(
                `The field ${hid} is new in the entity and is named ${JSON.stringify(field.name)}, so link it under the key ${JSON.stringify(field.name)}, not ${JSON.stringify(key)}. `
                + "herp links a new field under its key, and under another key it writes a second, incomplete file of the same field that breaks the entity.",
            );
        }
    }));
}

/**
 * Refuses a new entity with fields other than the system fields. herp writes a new entity's config
 * file with an empty fields map and links none of the sent fields, while the running system holds
 * them. A later update then sees them as stored and never links them either, so after a restart
 * they are gone. Added by an update, a field is linked.
 */
function checkNoFieldsOnCreate(sent: Values): void {
    const keys = Object.keys(sent).filter((key) => !SYSTEM_FIELD_KEYS.has(key));
    if (keys.length > 0) {
        throw new Error(
            `This new entity sends the ${keys.length === 1 ? "field" : "fields"} ${keys.map((key) => JSON.stringify(key)).join(", ")}. `
            + "herp does not write the fields of a new entity into its config file, so they would be gone after a restart. "
            + "Create the entity without fields, then add them with update_config: send the full map, each new field under its own name.",
        );
    }
}

/** Refuses a field update that changes the field type: without a decision herp converts the stored values blind. */
function checkFieldType(stored: Values, sent: unknown): void {
    const storedType = stored.fieldType;
    if (typeof storedType !== "string") throw new Error("The field type of the stored field could not be checked, so nothing was changed.");
    if (sent !== storedType) {
        throw new Error(
            `This update would change the field type from ${storedType} to ${JSON.stringify(sent)}. `
            + "A type change touches the stored values of the field in every record, so these tools refuse it. "
            + "Leave fieldType out, or tell the admin to change the type in herp.",
        );
    }
}

/** The text of an error as a tool error shows it: herp's own reason for a failed call, never the call itself. */
function reasonOf(error: unknown): string {
    return errorResult(error).content[0].text.replace(/^Error: /, "");
}

/**
 * The rows of one list that name the bundle, read past the cache.
 *
 * @throws Error when the list cannot be read or is no list: an unchecked bundle is not deleted.
 */
async function rowsOfBundle(connector: HerpConnect, what: string, path: string, bundleHid: string): Promise<Values[]> {
    let rows: unknown[] | undefined;
    try {
        rows = rowsOf((await connector.rest.get<unknown>(path, undefined, { cache: false })).data);
    } catch (error) {
        throw new Error(`The bundle could not be checked, so nothing was deleted: the list of ${what} could not be read (${reasonOf(error)}).`);
    }
    if (!rows) throw new Error(`The bundle could not be checked, so nothing was deleted: herp answered no list of ${what}.`);
    return rows.map(recordOf).filter((row) => row !== undefined).filter((row) => bundleHidOf(row.bundle) === bundleHid);
}

/** What a refusal calls a document: its name, or its hid when it has none. */
function nameOf(document: Values): string {
    return typeof document.name === "string" ? document.name : String(document._hid);
}

/**
 * Refuses the delete of a bundle that a document or an installed app still names. herp refuses only
 * its system bundle: it unlinks the bundle file and leaves the documents pointing at a bundle that
 * is gone, so they can no longer be updated and their records are not loaded after a restart.
 */
async function checkBundleUnused(connector: HerpConnect, bundleHid: string): Promise<void> {
    const types = CONFIG_CATALOG.filter((entry) => entry.type !== "bundle");
    const [held, apps] = await Promise.all([
        Promise.all(types.map((entry) => rowsOfBundle(connector, entry.type, entry.path, bundleHid))),
        rowsOfBundle(connector, "installed apps", APPS_PATH, bundleHid),
    ]);

    const inUse = types.flatMap((entry, index) => {
        const rows = held[index];
        if (rows.length === 0) return [];
        const names = rows.slice(0, NAMED_PER_TYPE).map(nameOf);
        return [`${rows.length} ${entry.type} (${names.join(", ")}${rows.length > NAMED_PER_TYPE ? ", …" : ""})`];
    });
    if (apps.length > 0) {
        throw new Error(
            `This bundle is the bundle of ${apps.length === 1 ? "the installed app" : "the installed apps"} ${apps.map(nameOf).join(", ")}, so these tools do not delete it. `
            + "An installed app is removed by the admin in herp.",
        );
    }
    if (inUse.length > 0) {
        throw new Error(
            `This bundle still holds documents: ${inUse.join(", ")}. `
            + "herp would delete the bundle and leave them without one: they could no longer be updated, and the records of its entities would not be loaded after a restart. "
            + "So these tools refuse it. Delete its documents first where these tools can, or tell the admin.",
        );
    }
}

/** What a write answers: enough to go on with the saved document, not the document. */
function savedRow(answerOfHerp: unknown, hid?: string) {
    const document = recordOf(answerOfHerp) ?? {};
    const savedHid = document._hid ?? hid;
    return {
        ...(savedHid !== undefined ? { _hid: savedHid } : {}),
        ...(document.name !== undefined ? { name: document.name } : {}),
        ...(document.label !== undefined ? { label: document.label } : {}),
    };
}

async function createConfig(connector: HerpConnect, type: string, values: Values) {
    const entry = writableEntryOf(type);
    checkValues(entry, values);
    if (Object.hasOwn(values, "_hid")) throw new Error("Never send a _hid on create, herp makes it.");
    if (entry.type === "entity" && Object.hasOwn(values, "fields")) checkNoFieldsOnCreate(checkFieldKeys(values.fields));
    return savedRow((await connector.rest.post<unknown>(entry.path, values)).data);
}

async function updateConfig(connector: HerpConnect, type: string, hid: string, values: Values) {
    const entry = writableEntryOf(type);
    const path = documentPathOf(entry, hid);
    checkValues(entry, values);
    if (Object.hasOwn(values, "_hid") && values._hid !== hid) throw new Error("The _hid in values is not the hid of the document. A hid cannot be changed.");
    if (Object.keys(values).length === 0) throw new Error("This update sets nothing. Send at least one key in values.");

    const sendsFields = entry.type === "entity" && Object.hasOwn(values, "fields");
    const sendsFieldType = entry.type === "field" && Object.hasOwn(values, "fieldType");
    if (Object.hasOwn(values, "name") || Object.hasOwn(values, "bundle") || sendsFields || sendsFieldType) {
        const stored = await readStored(connector, path);
        checkIdentity(entry, stored, values);
        if (sendsFields) {
            const sentFields = checkFieldKeys(values.fields);
            await checkNewFieldKeys(connector, sentFields, checkEntityFields(stored, sentFields));
        }
        if (sendsFieldType) checkFieldType(stored, values.fieldType);
    }

    return savedRow((await connector.rest.put<unknown>(path, values)).data, hid);
}

async function deleteConfig(connector: HerpConnect, type: string, hid: string) {
    const entry = writableEntryOf(type);
    if (!entry.remove) throw new Error(`The type ${entry.type} cannot be deleted through these tools, herp has no delete for it.`);
    const path = documentPathOf(entry, hid);
    if (entry.type === "bundle") await checkBundleUnused(connector, hid);
    await connector.rest.delete<unknown>(path);
    return { deleted: hid };
}

/** Puts the write tools on the server. They run on the given connector, as its caller. */
export function registerWriteTools(server: McpServer, connector: HerpConnect): void {
    server.registerTool(
        "create_config",
        {
            title: "Create a config document",
            description: "Creates one config document of a type. Read the type's schema first (get_config_schema, for a field list_field_types). "
                + "Never send a _hid, herp makes it. The name may hold letters, digits, _ and - only. "
                + "Create an entity without fields, then add them with update_config (the full map, each new field under its own name); fields on create are refused. "
                + "Answers the _hid, name and label of the new document.",
            annotations: ADDS_ONLY,
            inputSchema: {
                type: typeParameter,
                values: valuesParameter("The document to create, with the keys of the type's schema"),
            },
        },
        ({ type, values }) => answer(() => createConfig(connector, type, values)),
    );

    server.registerTool(
        "update_config",
        {
            title: "Update a config document",
            description: "Changes one config document. Send only what changes: a top-level key that is left out keeps its value. "
                + "Below a sent key herp merges with the stored value: an entry of a map or a document that is left out stays, an item of a list is matched with the stored item at its position, "
                + "and an entry is removed by sending it as null. In a field document a sent list replaces the stored list whole. null on a top-level key clears it only where the type takes that (never on a field). "
                + "An entity's fields is sent as the full map: every stored key with its _hid, and a new field under a key equal to its own name. "
                + "After an update that removes or clears something, read the document back (get_config) to see that it is gone. "
                + "Refused: an entity update whose fields leaves a stored key out, sends one as null or with another field, or puts a new field under a key that is not its name; "
                + "a changed fieldType, it would touch stored values; a changed name or bundle, herp has no rename here.",
            annotations: CHANGES_KEYS,
            inputSchema: {
                type: typeParameter,
                hid: z.string().describe("The _hid of the document, e.g. Entity.<id> or Field__string.<id>"),
                values: valuesParameter("The keys to change. A key that is left out keeps its value"),
            },
        },
        ({ type, hid, values }) => answer(() => updateConfig(connector, type, hid, values)),
    );

    server.registerTool(
        "delete_config",
        {
            title: "Delete a config document",
            description: "Deletes one config document. Only for the types list_config_types marks with delete: true. It cannot be undone from here. "
                + "A bundle is deleted only when no document and no installed app names it.",
            annotations: DESTRUCTIVE,
            inputSchema: {
                type: typeParameter,
                hid: z.string().describe("The _hid of the document to delete"),
            },
        },
        ({ type, hid }) => answer(() => deleteConfig(connector, type, hid)),
    );
}
