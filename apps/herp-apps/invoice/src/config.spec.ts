import { describe, expect, it } from "@jest/globals";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * @file Specs of the config the app ships (config/): every hid in it, its own and the ones it links
 * to, is a type and a 24 digit hex hash (herp refuses the whole install for one broken hid), and no
 * file names a top-level key twice (a yml reader keeps one of them, or refuses the file). In a
 * workflow every node id is used once, every edge names nodes of that workflow, and a node output
 * a text reads (`nodes:/<id>/…` or `nodes.<id>.…`) is one of a node of that workflow.
 *
 * Three rules of herp's install check are kept here, because each refused a delivery once: a
 * placement id is used once per form or display, a document points only at hids that are documents
 * (what a workflow defines inside itself, the fields of an ask-user form, carries plain names), and
 * a dock names its object as the app that owns it does (read from the sibling apps' sources), and a
 * dock places only fields the app delivers itself.
 */

const CONFIG = process.env.INVOICE_CONFIG_DIR ?? "config";

function ymlFiles(directory: string): Array<string> {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return ymlFiles(path);
        return entry.name.endsWith(".yml") ? [path] : [];
    });
}

/** The types of config documents a hid can name, next to `Field__type` and `Content__bundle__entity`. */
const TYPES = ["App", "AssetType", "Bundle", "Counter", "Display", "Entity", "Feature", "FieldWidget", "FieldWidgetType", "Form", "Item", "Layout", "Menu", "Timeline", "Translation", "View", "Workflow"];

/** A hid: one of the types, a dot and what should be the hash (empty when it is missing). */
const HID = new RegExp(`(?<![\\w.])((?:${TYPES.join("|")})|(?:Field|Content)__[A-Za-z0-9_]+)\\.([A-Za-z0-9]*)(?![\\w.])`, "g");

/** The fixed ids the form of an ask-user node carries: the core knows them by name, they are no hids. */
const USER_FORM_IDS = ["Form.workflowUserForm", "Entity.workflowUserForm"];

/** The node ids of a workflow file, in the order of the file (a node is an item of the top-level `nodes`). */
function nodeIds(text: string): Array<string> {
    return [...text.matchAll(/^ {2}- id: (\S+)\s*$/gm)].map((match) => match[1] ?? "");
}

/** The documents of a file: a field's file can hold its input widget as a second document after "---". */
function documentsOf(file: string): Array<string> {
    return readFileSync(file, "utf8").split(/^---\s*$/m).filter((document) => /^[A-Za-z_]/m.test(document));
}

/** The value of a top-level scalar key of a yml document. */
function scalar(document: string, key: string): string | undefined {
    return new RegExp(`^${key}:\\s*(\\S.*?)\\s*$`, "m").exec(document)?.[1];
}

/** A hid as herp reads one: a type, a dot and 24 hex digits. */
const WELL_FORMED = /(?<![\w.])[A-Z][A-Za-z_]*\.[a-f0-9]{24}(?![\w.])/g;

/** The config folders of the apps next to this one, whose objects this app docks into. */
const SIBLING_CONFIGS = ["../ordermanagement/config", "../masterdata/config"].filter((directory) => existsSync(directory));

/** The core's sources that seed the system's entities, and the hid of the system bundle they name as SYSTEM_BUNDLE. */
const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const SYSTEM_SOURCES = ["../../api/src/system/configurations/TenantSystemConfigurations.ts"].filter((file) => existsSync(file));

describe("config", () => {

    it("has only well-formed hids", () => {
        const broken = ymlFiles(CONFIG).flatMap((file) => readFileSync(file, "utf8").split(/\r?\n/).flatMap((line, index) => {
            if (/^\s*#/.test(line)) return [];
            return [...line.matchAll(HID)]
                .filter((match) => !/^[a-f0-9]{24}$/.test(match[2] ?? "") && !USER_FORM_IDS.includes(match[0]))
                .map((match) => `${file}:${index + 1} ${match[0]}`);
        }));
        expect(broken).toEqual([]);
    });

    it("has no key twice at the top level of a file", () => {
        // A file may hold several documents, separated by "---" (a field and its input widget).
        const doubled = ymlFiles(CONFIG).flatMap((file) => readFileSync(file, "utf8").split(/^---\s*$/m).flatMap((document) => {
            const keys = document.split(/\r?\n/).flatMap((line) => /^([A-Za-z_$][\w$]*):/.exec(line)?.[1] ?? []);
            return keys.filter((key, index) => keys.indexOf(key) !== index).map((key) => `${file} ${key}`);
        }));
        expect(doubled).toEqual([]);
    });

    it("uses a placement id once per form and display", () => {
        const doubled = ymlFiles(CONFIG).flatMap((file) => {
            const ids = [...readFileSync(file, "utf8").matchAll(/^\s+_hid: (Item\.[a-f0-9]{24})\s*$/gm)].map((match) => match[1] ?? "");
            return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map((id) => `${file} ${id}`);
        });
        expect(doubled).toEqual([]);
    });

    it("points only at hids that are documents, never at one a document defines inside itself", () => {
        // herp knows the hid of a document (its top-level `_hid`). A hid a workflow gives a field of
        // an ask-user form is none, so naming it elsewhere in the workflow is a dangling reference.
        const dangling = ymlFiles(CONFIG).flatMap((file) => documentsOf(file).flatMap((document) => {
            // The layout an ask-user form embeds is the core's own one-column layout, which herp knows by its hid.
            const inner = [...document.matchAll(/^\s+(?:- )?_hid: (\S+)\s*$/gm)].map((match) => match[1] ?? "")
                .filter((id) => /^[A-Z][A-Za-z_]*\.[a-f0-9]{24}$/.test(id) && !id.startsWith("Layout."));
            const pointedAt = document.split(/\r?\n/).filter((line) => !/^\s*(?:- )?_hid:/.test(line)).flatMap((line) => line.match(WELL_FORMED) ?? []);
            return [...new Set(inner.filter((id) => pointedAt.includes(id)))].map((id) => `${file} ${id}`);
        }));
        expect(dangling).toEqual([]);
    });

    it("keeps what an invoice states in one document, and only identity, inputs and its course outside", () => {
        const entity = readFileSync(`${CONFIG}/entities/invoice.entity.yml`, "utf8");
        const keys = /^fields:\n((?: {2}\S.*\n)+)/m.exec(entity)?.[1]?.split("\n").filter(Boolean).map((line) => line.trim().split(":")[0]) ?? [];
        expect(keys.filter((key) => !["createdBy", "createdAt", "updatedBy", "updatedAt", "deleted"].includes(key))).toEqual([
            "invoiceNumber", "invoiceType", "invoiceStatus", "invoiceSource", "externalId", "invoiceDate", "invoiceCustomer", "invoiceBillingAddress",
            "invoicePaymentCondition", "internalNote", "document", "invoicePdf", "eInvoiceXml", "sentAt", "sentTo", "paidAt",
            "openAmount", "invoiceChecks", "accountingExportedAt", "accountingExportRef",
        ]);
        const document = readFileSync(`${CONFIG}/fields/invoice/document.field.yml`, "utf8");
        const parts = /^fields:\n((?: {2}\S.*\n)+)/m.exec(document)?.[1]?.split("\n").filter(Boolean).map((line) => line.trim().split(":")[0]) ?? [];
        expect(parts).toEqual(expect.arrayContaining(["seller", "buyer", "paymentTerms", "lines", "charges", "taxBreakdown", "totals", "dueDate"]));
        // The invoice is the only entity: lines and charges are lists of the document.
        expect(readdirSync(`${CONFIG}/entities`)).toEqual(["invoice.entity.yml"]);
    });

    it("docks the seller into the tenants of the system", () => {
        const dock = readFileSync(`${CONFIG}/docks/system/tenants.entity.yml`, "utf8");
        const field = readFileSync(`${CONFIG}/fields/seller/seller.field.yml`, "utf8");

        expect(scalar(dock, "bundle")).toBe(SYSTEM_BUNDLE);
        expect(scalar(dock, "name")).toBe("tenants");
        // Under the key of the field's name, and nothing else of the entity.
        expect(dock.split(/\r?\n/).filter((line) => /^\S/.test(line) && !line.startsWith("#")).map((line) => line.split(":")[0])).toEqual(["_hid", "type", "bundle", "name", "fields"]);
        expect(/^ {2}seller: (\S+)$/m.exec(dock)?.[1]).toBe(scalar(field, "_hid"));
        expect(scalar(field, "fieldType")).toBe("document");
        // The seller is no entity of the app any more.
        expect(existsSync(`${CONFIG}/entities/seller.entity.yml`)).toBe(false);
    });

    (SIBLING_CONFIGS.length > 0 && SYSTEM_SOURCES.length > 0 ? it : it.skip)("names the object of a dock as the app that owns it does", () => {
        const owners = new Map<string, { type?: string; name?: string; bundle?: string }>();
        for (const file of SIBLING_CONFIGS.flatMap((directory) => ymlFiles(directory)).filter((path) => !path.includes("/docks/"))) {
            for (const document of documentsOf(file)) {
                const hid = scalar(document, "_hid");
                if (hid) owners.set(hid, { type: scalar(document, "type"), name: scalar(document, "name"), bundle: scalar(document, "bundle") });
            }
        }
        // The entities the core provides in code, which an app docks into as well (the tenants).
        for (const file of SYSTEM_SOURCES) {
            for (const match of readFileSync(file, "utf8").matchAll(/_hid: "(Entity\.[a-f0-9]{24})",\s*type: "entity",\s*bundle: SYSTEM_BUNDLE,\s*name: "(\w+)"/g)) {
                owners.set(match[1] ?? "", { type: "entity", name: match[2], bundle: SYSTEM_BUNDLE });
            }
        }
        const docks = ymlFiles(`${CONFIG}/docks`);
        expect(docks.length).toBeGreaterThan(0);
        const wrong = docks.flatMap((file) => documentsOf(file).flatMap((document) => {
            const hid = scalar(document, "_hid") ?? "";
            const owner = owners.get(hid);
            if (!owner) return [`${file}: no app next to this one delivers ${hid}`];
            return (["type", "name", "bundle"] as const)
                .filter((key) => scalar(document, key) !== owner[key])
                .map((key) => `${file}: ${key} is "${scalar(document, key)}", the owner says "${owner[key]}"`);
        }));
        expect(wrong).toEqual([]);
    });

    it("places in a dock only fields the app delivers itself", () => {
        const delivered = new Set(ymlFiles(`${CONFIG}/fields`).flatMap((file) => documentsOf(file).flatMap((document) => scalar(document, "_hid") ?? [])));
        const foreign = ymlFiles(`${CONFIG}/docks`).flatMap((file) => [...readFileSync(file, "utf8").matchAll(/(?<![\w.])Field__\w+\.[a-f0-9]{24}(?![\w.])/g)]
            .map((match) => match[0])
            .filter((hid) => !delivered.has(hid))
            .map((hid) => `${file} ${hid}`));
        expect(foreign).toEqual([]);
    });

    it("shows the document on the invoice page in parts, each through a widget of the app", () => {
        // Without a widget a document lists all its sub-fields one below the other, the seller's
        // fifteen included: the page places it in four parts instead.
        const document = scalar(readFileSync(`${CONFIG}/fields/invoice/document.field.yml`, "utf8"), "_hid") ?? "";
        const display = readFileSync(`${CONFIG}/displays/invoiceDisplay.display.yml`, "utf8");
        const widgets = new Set(ymlFiles(CONFIG).flatMap((file) => documentsOf(file))
            .filter((text) => scalar(text, "type") === "fieldWidget").flatMap((text) => scalar(text, "_hid") ?? []));
        const placements = display.split(/^ {6}- slotId: /m).slice(1).filter((placement) => placement.includes(`fieldReference: ${document}`));

        expect(placements.map((placement) => placement.split(/\s/)[0]).sort()).toEqual(["customer", "notes", "positions", "totals"]);
        expect(placements.filter((placement) => !widgets.has(/displayWidget: (\S+)/.exec(placement)?.[1] ?? ""))).toEqual([]);
    });

    it("places in a document's display widget only the document's own sub-fields, into slots its layout has", () => {
        // A placement of a field the document does not hold directly renders nothing, and so does
        // one in a slot the layout lacks: both without any error.
        const documents = new Map(ymlFiles(CONFIG).flatMap((file) => documentsOf(file)).flatMap((text) => {
            const hid = scalar(text, "_hid");
            return hid ? [[hid, text] as const] : [];
        }));
        // The core's one-column layout has the one slot `main`.
        const slotsOf = (layout: string): Array<string> => layout === "Layout.70866b7a6a08f4edbfecbce8"
            ? ["main"] : [...(documents.get(layout) ?? "").matchAll(/^\s+- slot:\s*\n\s+id: (\S+)/gm)].map((match) => match[1] ?? "");
        const subFields = (field: string): Array<string> => [...(/^fields:\n((?: {2}\S.*\n)+)/m.exec(documents.get(field) ?? "")?.[1] ?? "")
            .matchAll(/: (Field__\S+)/g)].map((match) => match[1] ?? "");
        const subfieldsInADisplay = [...documents.values()].filter((text) => scalar(text, "widgetType") === "FieldWidgetType.627ccec6bfd48e67365264fe");

        expect(subfieldsInADisplay.length).toBeGreaterThan(0);
        const wrong = subfieldsInADisplay.flatMap((text) => {
            const name = scalar(text, "name");
            const forField = scalar(text, "forField");
            if (!forField) return [`${name}: no forField`];
            const layout = /^ {2}layout:\n {4}layout: (\S+)/m.exec(text)?.[1] ?? "";
            const slots = slotsOf(layout);
            if (slots.length === 0) return [`${name}: layout ${layout} has no slots`];
            return text.split(/^ {6}- slotId: /m).slice(1).flatMap((placement) => {
                const slot = placement.split(/\s/)[0] ?? "";
                const field = /fieldReference: (\S+)/.exec(placement)?.[1] ?? "";
                const widget = /displayWidget: (\S+)/.exec(placement)?.[1];
                return [
                    ...(slots.includes(slot) ? [] : [`${name}: no slot "${slot}" in ${layout}`]),
                    ...(subFields(forField).includes(field) ? [] : [`${name}: ${field} is no sub-field of ${forField}`]),
                    ...(widget === undefined || documents.has(widget) ? [] : [`${name}: widget ${widget} is not delivered`]),
                ];
            });
        });
        expect(wrong).toEqual([]);
    });

    it("lets the users change or delete an invoice only until it is sent, with allow entries only", () => {
        // herp takes no disallow from an app, so the lock is an allow with a record filter.
        const manifest = readFileSync("manifest.yml", "utf8");
        const section = /^userRolePermissions:\n((?: .*\n|#.*\n|\n)+)/m.exec(manifest)?.[1] ?? "";
        const entries = section.split(/^ {2}- /m).slice(1).map((entry) => ({
            type: /type: (\S+)/.exec(entry)?.[1],
            schema: /schema: (\S+)/.exec(entry)?.[1],
            actions: (/actions: \[(.*)\]/.exec(entry)?.[1] ?? "").split(",").map((action) => action.trim()),
            filter: /filter: '(.*)'/.exec(entry)?.[1],
        }));

        expect(entries.length).toBeGreaterThan(1);
        expect(entries.every((entry) => entry.type === "allow" && entry.schema?.startsWith("Content__invoice"))).toBe(true);
        // The invoice itself is changed and deleted through one entry, and that one carries the lock.
        const writes = entries.filter((entry) => entry.actions.some((action) => ["update", "delete", "all"].includes(action))
            && (entry.schema === "Content__invoice" || entry.schema === "Content__invoice__invoice"));
        expect(writes.map((entry) => entry.schema)).toEqual(["Content__invoice__invoice"]);
        expect(JSON.parse(writes[0]?.filter ?? "null")).toEqual({ invoiceStatus: { $nin: ["sent", "paid", "cancelled"] } });
        // Reading and creating stay open. Lines and charges are part of the invoice, so the lock holds
        // them too, and the seller data is part of the tenant, which only administrators change.
        expect(entries.find((entry) => entry.schema === "Content__invoice")?.actions).toEqual(["read", "create"]);
        expect(entries.filter((entry) => entry.filter === undefined && entry.actions.includes("update"))).toEqual([]);
    });

    it("wires every workflow to its own nodes", () => {
        const workflows = ymlFiles(CONFIG).filter((file) => file.endsWith(".workflow.yml"));
        expect(workflows.length).toBeGreaterThan(0);
        const problems = workflows.flatMap((file) => {
            const text = readFileSync(file, "utf8");
            const ids = nodeIds(text);
            const doubled = ids.filter((id, index) => ids.indexOf(id) !== index).map((id) => `${file} node "${id}" twice`);
            const ends = [...text.matchAll(/^ {2,4}(?:- )?(?:from|to): (\S+)\s*$/gm)].map((match) => match[1] ?? "");
            const loose = ends.filter((id) => !ids.includes(id)).map((id) => `${file} edge to unknown node "${id}"`);
            const read = [...text.matchAll(/nodes[:.]\/?([A-Za-z0-9_]+)[/.]/g)].map((match) => match[1] ?? "");
            const unread = [...new Set(read)].filter((id) => !ids.includes(id)).map((id) => `${file} reads unknown node "${id}"`);
            return [...doubled, ...loose, ...unread];
        });
        expect(problems).toEqual([]);
    });
});
