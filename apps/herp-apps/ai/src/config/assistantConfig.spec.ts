import { describe, expect, it } from "@jest/globals";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { HOME_MENU_HID, SETUP_MENU_HID } from "herp-types";
import type { IAppFile } from "herp-types/app";
import { parseConfigurations, parseManifest, parseMigrations } from "herp-types/app";
import { ASSISTANT_PALETTE_ENTRY } from "../palette/assistantPalette.js";

/**
 * @file Specs of the configuration the AI app ships: every hid it points to exists, the provider's
 * assistant flag and its API key in a secret field, the manifest permission, and the German texts (also of the palette entry). Stored conversations are gone: no
 * conversation entity, no Assistant menu in Home and no chat widget type. The specs read the ymls as
 * an install would, so a wrong hid or a missing part fails here and not in the install review.
 */

type Config = Record<string, unknown>;

/** jest runs in the app folder, where the manifest and the config folder live. */
const APP_ROOT = process.cwd();
const CONFIG_ROOT = join(APP_ROOT, "config");

/** A hid as the config writes it: a type, a dot and 24 hex digits. */
const HID = /^[A-Za-z][A-Za-z0-9_]*\.[0-9a-f]{24}$/;

/** The hids of the core the config may point to: the Setup menu, two layouts, the system fields and the markdown editor. */
const CORE_HIDS = [
    SETUP_MENU_HID,
    "Layout.69bbb7886e7748fad098bdf1",
    "Field__reference.6075957b7867c07d94d7c841",
    "Field__date.6075958f7f15687dd627c75e",
    "Field__reference.607599f7fab2fd835017bd59",
    "Field__date.60759a42b274fe83b67b6671",
    "Field__boolean.60758af6c22ee9738dd0898f",
    "FieldWidgetType.61e53d8783cb2a7fa58547c1",
];

/** Names a field key must never have, because they would reach into the object prototype. */
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype", ...Object.getOwnPropertyNames(Object.prototype)]);

/** Every yml file below a folder, with its name relative to the config root. */
function filesBelow(directory: string): Array<IAppFile> {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
            return filesBelow(path);
        }
        return entry.name.endsWith(".yml") ? [{ name: relative(CONFIG_ROOT, path), content: readFileSync(path, "utf8") }] : [];
    });
}

const configurations: Array<Config> = parseConfigurations(filesBelow(CONFIG_ROOT));
const manifest = parseManifest(readFileSync(join(APP_ROOT, "manifest.yml"), "utf8"), "manifest.yml");

function isRecord(value: unknown): value is Config {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A part of a configuration that must be a mapping. */
function record(value: unknown, what: string): Config {
    if (!isRecord(value)) {
        throw new Error(`${what} is missing or not a mapping`);
    }
    return value;
}

/** The configuration of a type with a name. */
function byName(type: string, name: string): Config {
    const found = configurations.find((configuration) => configuration.type === type && configuration.name === name);
    if (!found) {
        throw new Error(`no ${type} named "${name}" in the config folder`);
    }
    return found;
}

/** The configuration with a hid. */
function byHid(hid: unknown): Config {
    const found = configurations.find((configuration) => configuration._hid === hid);
    if (!found) {
        throw new Error(`no configuration with the hid "${String(hid)}" in the config folder`);
    }
    return found;
}

/** The field a key of an entity or of a document field points to. */
function fieldOf(owner: Config, key: string): Config {
    return byHid(record(owner.fields, "fields")[key]);
}

/** The field hids a form or display shows, in slot order. */
function shownFields(layoutOwner: Config): Array<unknown> {
    const layouts = Array.isArray(layoutOwner.layouts) ? layoutOwner.layouts : [];
    return layouts.flatMap((layout) => {
        const slots = isRecord(layout) && Array.isArray(layout.slots) ? layout.slots : [];
        return slots.flatMap((slot) => {
            const element = isRecord(slot) && isRecord(slot.element) ? slot.element : {};
            return isRecord(element.field) ? [element.field.fieldReference] : [];
        });
    });
}

/** Every hid below a value: the ones it defines (`_hid`) and the ones it points to. */
function hidsOf(value: unknown, into: { defined: Set<string>; used: Set<string> }, key?: string): void {
    if (Array.isArray(value)) {
        value.forEach((item) => hidsOf(item, into));
    } else if (isRecord(value)) {
        Object.entries(value).forEach(([childKey, child]) => hidsOf(child, into, childKey));
    } else if (typeof value === "string" && HID.test(value)) {
        (key === "_hid" ? into.defined : into.used).add(value);
    }
}

describe("the configuration as a whole", () => {

    it("gives every configuration its own hid", () => {
        const hids = configurations.map((configuration) => configuration._hid);

        expect(new Set(hids).size).toBe(hids.length);
    });

    it("carries no key the core removed", () => {
        // The field design is gone from displays, forms and views; values are never boxed.
        const carrying = configurations.filter((configuration) => "defaultFieldDesign" in configuration).map((configuration) => configuration.name);
        expect(carrying).toEqual([]);
    });

    it("points only to hids it defines, to the app itself or to the core", () => {
        const hids = { defined: new Set<string>(), used: new Set<string>() };
        hidsOf(configurations, hids);
        const known = new Set([...hids.defined, manifest.hid, ...CORE_HIDS]);

        expect([...hids.used].filter((hid) => !known.has(hid))).toEqual([]);
    });

    it("uses no reserved name as a field key", () => {
        const keys = configurations.flatMap((configuration) => (isRecord(configuration.fields) ? Object.keys(configuration.fields) : []));

        expect(keys.filter((key) => RESERVED_NAMES.has(key))).toEqual([]);
    });
});

describe("the manifest", () => {

    it("lets the app's own key read the providers only", () => {
        expect(manifest.permissions).toEqual([
            { label: "AI providers", type: "allow", schema: "Content__ai__aiProvider", actions: ["read"] },
        ]);
    });
});

describe("the provider", () => {

    it("has the flag that offers it to the assistant, and its form shows it", () => {
        const flag = fieldOf(byName("entity", "aiProvider"), "providerAssistant");

        expect(flag).toMatchObject({ fieldType: "boolean", name: "providerAssistant", optional: true, defaultValue: false, label: "Use for the assistant" });
        expect(String(flag.description)).not.toMatch(/conversation/i);
        expect(shownFields(byName("form", "aiProviderForm"))).toContain(flag._hid);
    });

    it("keeps its API key in a secret field under the same key, and its form shows it", () => {
        const key = fieldOf(byName("entity", "aiProvider"), "providerApiKey");

        expect(key).toMatchObject({ type: "field", fieldType: "secret", name: "providerApiKey", optional: true });
        expect(String(key._hid)).toMatch(/^Field__secret\.[0-9a-f]{24}$/);
        expect(shownFields(byName("form", "aiProviderForm"))).toContain(key._hid);
    });

    it("has no plain text API key field any more, and no note that the key is plain text", () => {
        expect(configurations.filter((configuration) => configuration._hid === "Field__string.6ae1ccbb858a8b1435b58f94")).toEqual([]);
        expect(configurations.filter((configuration) => /plain text/i.test(`${String(configuration.label)} ${String(configuration.description)}`)).map((configuration) => configuration.name)).toEqual([]);
    });
});

describe("the provider in one set per installation", () => {

    it("is no tenant's: the entity opts out of the tenant scope", () => {
        expect(byName("entity", "aiProvider").disableTenantScope).toBe(true);
    });
});

describe("the migration of 0.3.0", () => {

    const migrations = () => parseMigrations(readdirSync(join(APP_ROOT, "migrations"))
        .filter((name) => name.endsWith(".migration.yml"))
        .map((name) => ({ name, content: readFileSync(join(APP_ROOT, "migrations", name), "utf8") })));

    // The migration stays at 0.3.0, the version whose change it carries, while the manifest moves
    // on with every later release: the core applies what lies above the installed version up to
    // the new one, so an installation of 0.2.x still runs it on its way to any 0.3.x.
    it("stays at the version whose change it carries, at or below the one the manifest raises to", () => {
        expect(migrations().map((migration) => [migration.bundle, migration.version])).toEqual([["ai", "0.3.0"]]);
        // Not the number itself: the manifest moves on with every release, the migration does not.
        const order = (version: string): number => version.split(".")
            .reduce((sum, part) => sum * 1000 + Number(part), 0);
        expect(order(manifest.version)).toBeGreaterThanOrEqual(order("0.3.0"));
    });

    it("renames the plain text key out of the way before it removes it, so the secret field can take its name", () => {
        expect(migrations()[0].operations).toEqual([
            { action: "renameField", params: { entity: "aiProvider", bundle: "ai", from: "providerApiKey", to: "providerApiKeyPlain" } },
            { action: "removeField", params: { entity: "aiProvider", bundle: "ai", name: "providerApiKeyPlain" } },
            { action: "removeField", params: { entity: "aiProvider", bundle: "ai", name: "tenant" } },
        ]);
    });
});

describe("stored conversations", () => {

    it("are gone: no conversation entity, fields, form, view or display", () => {
        const left = configurations.filter((configuration) => /conversation/i.test(`${String(configuration.name)} ${String(configuration.label)}`));

        expect(left.map((configuration) => `${String(configuration.type)} ${String(configuration.name)}`)).toEqual([]);
    });

    it("have no Assistant menu in Home any more", () => {
        const docked = configurations.filter((configuration) => configuration.type === "menu" && configuration.parent === HOME_MENU_HID);

        expect(docked).toEqual([]);
        expect(configurations.filter((configuration) => configuration.type === "menu" && configuration.name === "assistant")).toEqual([]);
    });

    it("have no chat widget: the app ships no widget type", () => {
        expect(configurations.filter((configuration) => configuration.type === "fieldWidgetType")).toEqual([]);
        expect(configurations.filter((configuration) => configuration.type === "fieldWidget").map((widget) => widget.name)).toEqual(["aiPromptText"]);
    });

    it("leave the menus of the providers in Setup", () => {
        expect(byName("menu", "ai")).toMatchObject({ parent: SETUP_MENU_HID });
        expect(byName("menu", "aiProviders")).toMatchObject({ parent: byName("menu", "ai")._hid });
    });
});

describe("the German texts", () => {

    const WIDGET_ROOT = join(APP_ROOT, "src", "widgets", "chat");

    /** Every text a user reads in a configuration: labels, descriptions, tooltips and the labels of enumeration items. */
    function textsOf(value: unknown, into: Set<string>): Set<string> {
        if (Array.isArray(value)) {
            value.forEach((item) => textsOf(item, into));
        } else if (isRecord(value)) {
            for (const [key, child] of Object.entries(value)) {
                if ((key === "label" || key === "description" || key === "tooltip") && typeof child === "string") {
                    into.add(child);
                } else if (key === "items" && value.fieldType === "enumeration" && isRecord(child)) {
                    Object.values(child).forEach((label) => typeof label === "string" && into.add(label));
                } else {
                    textsOf(child, into);
                }
            }
        }
        return into;
    }

    /** Every text id the chat widget hands to `t(...)`. */
    function widgetTexts(): Array<string> {
        return readdirSync(WIDGET_ROOT)
            .filter((name) => name.endsWith(".tsx"))
            .flatMap((name) => [...readFileSync(join(WIDGET_ROOT, name), "utf8").matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map((match) => match[1]));
    }

    const translation = () => {
        const found = configurations.find((configuration) => configuration.type === "translation");
        if (!found) {
            throw new Error("no translation in the config folder");
        }
        return found;
    };
    const strings = () => record(translation().strings, "the translation's strings");

    it("ships one German translation in the app's bundle", () => {
        expect(configurations.filter((configuration) => configuration.type === "translation")).toHaveLength(1);
        expect(translation()).toMatchObject({ language: "de", bundle: byName("bundle", "ai")._hid });
        expect(String(translation()._hid)).toMatch(/^Translation\.[0-9a-f]{24}$/);
    });

    it("translates every label, description and tooltip of the configuration", () => {
        const texts = [...textsOf(configurations.filter((configuration) => configuration.type !== "translation"), new Set())];

        expect(texts.length).toBeGreaterThan(20);
        expect(texts.filter((text) => typeof strings()[text] !== "string" || strings()[text] === "")).toEqual([]);
    });

    it("translates every text of the palette panel", () => {
        const texts = widgetTexts();

        expect(texts).toContain("Message the assistant");
        expect(texts.length).toBeGreaterThanOrEqual(10);
        expect(texts.filter((text) => typeof strings()[text] !== "string" || strings()[text] === "")).toEqual([]);
    });

    /** The label and description of the app's entry in the search palette, which the web translates. */
    const paletteTexts = (): Array<string> => [ASSISTANT_PALETTE_ENTRY.label, ...(ASSISTANT_PALETTE_ENTRY.description ? [ASSISTANT_PALETTE_ENTRY.description] : [])];

    it("translates the label and the description of the palette entry", () => {
        expect(paletteTexts()).toContain("Ask the assistant");
        expect(paletteTexts().filter((text) => typeof strings()[text] !== "string" || strings()[text] === "")).toEqual([]);
    });

    it("holds no text that neither the configuration nor the chat's parts use", () => {
        const used = new Set([...textsOf(configurations.filter((configuration) => configuration.type !== "translation"), new Set()), ...widgetTexts(), ...paletteTexts()]);

        expect(Object.keys(strings()).filter((text) => !used.has(text))).toEqual([]);
    });

    it("holds no text under a reserved name", () => {
        expect(Object.keys(strings()).filter((key) => RESERVED_NAMES.has(key))).toEqual([]);
    });
});
