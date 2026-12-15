import { describe, expect, it } from "@jest/globals";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { IAppNodeConfiguration, IAppTask } from "herp-types";
import type { IAppFile } from "herp-types/app";
import { parseConfigurations, parseManifest } from "herp-types/app";
import { registerEInvoiceNode } from "./nodes/eInvoiceNode.js";
import type { IEInvoiceHost } from "./nodes/eInvoiceNode.js";
import { registerPaymentQrNode } from "./payment/paymentQrNode.js";
import type { IPdfTemplatesClient } from "./pdfTemplates/createDefaultTemplates.js";
import { registerCreateDefaultTemplatesTask, registerCreateGermanTemplatesTask } from "./pdfTemplates/createDefaultTemplatesTask.js";
import type { ITaskHost } from "./pdfTemplates/createDefaultTemplatesTask.js";

/**
 * @file Specs of the German texts the app ships (config/translation.invoice.de.yml): one translation
 * in the app's bundle, a German text for every text the config, the manifest, the workflow nodes and
 * the tasks show, and no text nothing uses any more. herp translates by the English text, so a label
 * changed without its German one shows up in English, and that fails here.
 */

type Config = Record<string, unknown>;

const APP_ROOT = process.cwd();
const CONFIG_ROOT = join(APP_ROOT, process.env.INVOICE_CONFIG_DIR ?? "config");

/** Names a text key must never have, because they would reach into the object prototype. */
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype", ...Object.getOwnPropertyNames(Object.prototype)]);

/** The keys whose value the screens show and translate. */
const TEXT_KEYS = new Set(["label", "description", "tooltip", "title", "message", "headerTitle", "tabLabel", "defaultReferenceLabel"]);

/** The keys of a task whose value the screens show. The dialog text names the app version, so no fixed text can match it. */
const TASK_TEXT_KEYS = ["title", "confirmDialogTitle", "confirmDialogButtonText"] as const;

function filesBelow(directory: string): Array<IAppFile> {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return filesBelow(path);
        return entry.name.endsWith(".yml") ? [{ name: relative(CONFIG_ROOT, path), content: readFileSync(path, "utf8") }] : [];
    });
}

function isRecord(value: unknown): value is Config {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether a text has words to translate: words outside its `{{…}}` expressions, or a fallback word inside one. */
function hasWords(text: string): boolean {
    return /[A-Za-z]/.test(text.replace(/\{\{[\s\S]*?\}\}/g, "")) || /defaultValue:[A-Za-z]/.test(text);
}

/** Every shown text below a value. A node field's enumeration lists its items as plain texts. */
function textsOf(value: unknown, into: Set<string>): Set<string> {
    if (Array.isArray(value)) {
        value.forEach((item) => textsOf(item, into));
    } else if (isRecord(value)) {
        for (const [key, child] of Object.entries(value)) {
            if (TEXT_KEYS.has(key) && typeof child === "string") {
                if (hasWords(child)) into.add(child);
            } else if (key === "items" && isRecord(child) && Object.values(child).every((item) => typeof item === "string")) {
                Object.values(child).forEach((item) => typeof item === "string" && into.add(item));
            } else {
                textsOf(child, into);
            }
        }
    }
    return into;
}

const configurations: Array<Config> = parseConfigurations(filesBelow(CONFIG_ROOT));
const manifest = parseManifest(readFileSync(join(APP_ROOT, "manifest.yml"), "utf8"), "manifest.yml");

/** The configurations of the workflow nodes the app registers, read from a host that only keeps them. */
function nodeConfigurations(): Array<IAppNodeConfiguration> {
    const registered: Array<IAppNodeConfiguration> = [];
    const host = {
        node(configuration: IAppNodeConfiguration) {
            registered.push(configuration);
            return { onExecute: () => undefined };
        },
        file: async () => { throw new Error("no file while registering"); },
    } as unknown as IEInvoiceHost;
    registerEInvoiceNode(host);
    registerPaymentQrNode(host);
    return registered;
}

/** The configurations of the tasks the app registers. */
function taskConfigurations(): Array<IAppTask> {
    const registered: Array<IAppTask> = [];
    const host = {
        task(configuration: IAppTask) {
            registered.push(configuration);
            return { onStart: () => undefined, onStatus: () => undefined };
        },
    } as unknown as ITaskHost;
    const client = {} as unknown as IPdfTemplatesClient;
    registerCreateDefaultTemplatesTask(host, client, "0.0.0");
    registerCreateGermanTemplatesTask(host, client, "0.0.0");
    return registered;
}

function shownTexts(): Set<string> {
    const texts = textsOf(configurations.filter((configuration) => configuration.type !== "translation"), new Set());
    textsOf(manifest, texts);
    textsOf(nodeConfigurations(), texts);
    for (const task of taskConfigurations()) {
        for (const key of TASK_TEXT_KEYS) {
            const text = task[key];
            if (typeof text === "string") texts.add(text);
        }
    }
    return texts;
}

describe("the German texts of the app", () => {
    const translation = (): Config => {
        const found = configurations.find((configuration) => configuration.type === "translation");
        if (!found) throw new Error("no translation in the config folder");
        return found;
    };
    const strings = (): Config => {
        const found = translation().strings;
        if (!isRecord(found)) throw new Error("the translation has no strings");
        return found;
    };
    const bundle = configurations.find((configuration) => configuration.type === "bundle");

    it("ships one German translation in the app's bundle", () => {
        expect(configurations.filter((configuration) => configuration.type === "translation")).toHaveLength(1);
        expect(translation()).toMatchObject({ language: "de", bundle: bundle?._hid });
        expect(String(translation()._hid)).toMatch(/^Translation\.[0-9a-f]{24}$/);
    });

    it("translates every text the config, the manifest, the workflow nodes and the tasks show", () => {
        const texts = [...shownTexts()];

        expect(texts).toEqual(expect.arrayContaining(["Create invoice documents", "Payment QR code", "Create German PDF template", "Invoices until they are sent"]));
        expect(texts.filter((text) => typeof strings()[text] !== "string" || strings()[text] === "")).toEqual([]);
    });

    it("holds no text that nothing shows", () => {
        const used = shownTexts();

        expect(Object.keys(strings()).filter((text) => !used.has(text))).toEqual([]);
    });

    it("keeps the expressions of a text as they are", () => {
        const expressions = (text: string) => (text.match(/\{\{[\s\S]*?\}\}/g) ?? []).map((expression) => expression.replace(/defaultValue:[^;)]*/g, "defaultValue:"));

        expect(Object.entries(strings()).filter(([english, german]) => JSON.stringify(expressions(english)) !== JSON.stringify(expressions(String(german))))).toEqual([]);
    });

    it("holds no text under a reserved name", () => {
        expect(Object.keys(strings()).filter((key) => RESERVED_NAMES.has(key))).toEqual([]);
    });
});
