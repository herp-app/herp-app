import { describe, expect, it } from "@jest/globals";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * @file Spec of the config the app ships (config/): a document points only at hids that are
 * documents. herp reads every hid-shaped value outside a `_hid` key as a reference and refuses the
 * delivery when no document carries that hid. What a workflow defines inside itself, the field and
 * the widget of an ask-user form, is no document, so it carries a plain name. A field of masterdata
 * that a form embeds is a document, and the core's one-column layout is known by its hid. The
 * tiers of a price table replace the stored ones on a save.
 */

const CONFIG = "config";
/** The config of masterdata next to this app, whose fields a workflow form may embed. */
const MASTERDATA = "../masterdata/config";

function ymlFiles(directory: string): Array<string> {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return ymlFiles(path);
        return entry.name.endsWith(".yml") ? [path] : [];
    });
}

/** The documents of a file: a field's file can hold more documents after "---". */
function documentsOf(file: string): Array<string> {
    return readFileSync(file, "utf8").split(/^---\s*$/m).filter((document) => /^[A-Za-z_]/m.test(document));
}

/** A hid as herp reads one: a type, a dot and 24 hex digits. */
const HID = /(?<![\w.])[A-Z][A-Za-z_]*\.[a-f0-9]{24}(?![\w.])/g;

describe("config", () => {

    (existsSync(MASTERDATA) ? it : it.skip)("points only at hids that are documents, never at one a document defines inside itself", () => {
        const known = new Set([CONFIG, MASTERDATA].flatMap((directory) => ymlFiles(directory)).flatMap((file) => documentsOf(file))
            .flatMap((document) => /^_hid:\s*(\S+)/m.exec(document)?.[1] ?? []));

        const dangling = ymlFiles(CONFIG).flatMap((file) => documentsOf(file).flatMap((document) => {
            const inner = [...document.matchAll(/^\s+(?:- )?_hid: (\S+)\s*$/gm)].map((match) => match[1] ?? "")
                .filter((id) => /^[A-Z][A-Za-z_]*\.[a-f0-9]{24}$/.test(id) && !id.startsWith("Layout.") && !known.has(id));
            const pointedAt = document.split(/\r?\n/).filter((line) => !/^\s*(?:- )?_hid:/.test(line)).flatMap((line) => line.match(HID) ?? []);
            return [...new Set(inner.filter((id) => pointedAt.includes(id)))].map((id) => `${file} ${id}`);
        }));

        expect(dangling).toEqual([]);
    });

    // The widget sorts the tiers by quantity, so a new tier can land at the index an older one had.
    // Paired by index, the saved tier would keep a key it leaves out (a manual tier would stay linked).
    it("lets a saved price table replace its tiers instead of pairing them by index", () => {
        const tiers = documentsOf(join(CONFIG, "fields", "priceTable.field.yml"))
            .find((document) => /^_hid:\s*Field__multiple\.6a8ff6ec9f11adaea473c891\s*$/m.test(document));

        expect(tiers).toBeDefined();
        expect(tiers).toMatch(/^options:\s*\n(?:\s+.*\n)*?\s+updateItems:\s*replace\s*$/m);
    });
});
