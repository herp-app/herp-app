import type { IAppBlocks, IBlockTypeEntry, IDocumentTypeEntry, IDocumentTypeRecord } from "./props.js";
import { blockTypeOf } from "./blockTypes/index.js";
import { BLOCK_TYPE_HID, DOCUMENT_TYPE_HID, appOfDocumentType, isOwnBlockOf } from "./names.js";

/**
 * @file An app's block registration: what an app tells the core about the
 * documents it renders. The app packs its document types with every block
 * type once (`appBlocksOf`), the core checks what arrived (`appBlocksIssues`)
 * and puts the document types together again (`documentTypesOf`).
 *
 * The descriptors of the package's own blocks travel too. An app can be built
 * with a newer herp-blocks than the core runs, and what the app sends is what
 * its renderer knows. For the same reason the check is about shape and names
 * only: a property kind or a key the core does not know yet is taken as it is.
 */

/** Far above what an app needs. The registration of an app that is not installed takes no login. */
const MAX_DOCUMENT_TYPES = 100;
const MAX_BLOCK_TYPES = 500;
const MAX_DEPTH = 12;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
    return typeof value === "string" && value.length > 0;
}

function isTextList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

/** A copy without the keys that hold nothing, so it is the same before and after the way as JSON. */
function withoutUndefined<T extends object>(value: T): T {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/**
 * Packs the document types of one app for its registration: every block type
 * once, the document types name their blocks. Throws when the document types
 * are of different apps, or when one name stands for two different blocks.
 */
export function appBlocksOf(documentTypes: readonly IDocumentTypeEntry[]): IAppBlocks {
    const types = new Map<string, IBlockTypeEntry>();
    const records: IDocumentTypeRecord[] = [];
    let app: string | undefined;
    for (const documentType of documentTypes) {
        const own = appOfDocumentType(documentType.name);
        if (app !== undefined && own !== app) {
            throw new Error(`The document types of a registration belong to one app, "${documentType.name}" is not of ${app}.`);
        }
        app = own;
        const names: string[] = [];
        for (const [type, entry] of Object.entries(documentType.blocks)) {
            if (!entry) continue;
            const known = types.get(type);
            if (known && known._hid !== entry._hid) {
                throw new Error(`Block type "${type}" stands for two different blocks in the document types of ${String(app)}. One name means one block.`);
            }
            if (!known) types.set(type, entry);
            names.push(type);
        }
        records.push(withoutUndefined({ ...documentType, capabilities: [...documentType.capabilities], blocks: names }));
    }
    return { types: Object.fromEntries(types), documentTypes: records };
}

/**
 * The document types of a registration with the descriptors of their blocks
 * put back in. A block name without a descriptor is left out, `appBlocksIssues`
 * reports it.
 */
export function documentTypesOf(blocks: IAppBlocks): IDocumentTypeEntry[] {
    return blocks.documentTypes.map((record) => ({
        ...record,
        blocks: Object.fromEntries(record.blocks
            .filter((type) => Object.hasOwn(blocks.types, type))
            .map((type) => [type, blocks.types[type]])),
    }));
}

class Check {

    public readonly issues: string[] = [];

    constructor(private readonly _app: string) {}

    public blockType(type: string, entry: unknown, hids: Set<string>): void {
        const path = `types.${type}`;
        const own = blockTypeOf(type);
        if (own) {
            if (!isRecord(entry) || entry._hid !== own._hid) this.issues.push(`${path} is a block of herp-blocks. An own block needs an own name.`);
        } else if (!isOwnBlockOf(type, this._app)) {
            this.issues.push(`${path} does not belong to ${this._app}. An own block is named ${this._app}/<name>.`);
        }
        if (!isRecord(entry)) {
            this.issues.push(`${path} is not a block type`);
            return;
        }
        this._hid(entry._hid, BLOCK_TYPE_HID, `${path}._hid`, "block type", hids);
        this._text(entry.label, `${path}.label`);
        this._optionalText(entry, ["description", "icon"], path);
        this._props(entry.props, `${path}.props`, 0);
    }

    public documentType(value: unknown, path: string, types: Record<string, unknown>, hids: Set<string>, names: Set<string>): void {
        if (!isRecord(value)) {
            this.issues.push(`${path} is not a document type`);
            return;
        }
        this._hid(value._hid, DOCUMENT_TYPE_HID, `${path}._hid`, "document type", hids);
        const name = value.name;
        const app = appOfDocumentType(name);
        if (typeof name !== "string" || app === undefined) {
            this.issues.push(`${path}.name "${String(name)}" is no document type name. It has the form <app name>/<name>.`);
        } else if (app !== this._app) {
            this.issues.push(`${path}.name "${name}" does not belong to ${this._app}`);
        } else if (names.has(name)) {
            this.issues.push(`${path}.name "${name}" is used twice`);
        } else {
            names.add(name);
        }
        this._text(value.label, `${path}.label`);
        this._optionalText(value, ["description"], path);
        if (!isTextList(value.capabilities)) this.issues.push(`${path}.capabilities is not a list of texts`);
        if (!isTextList(value.blocks)) {
            this.issues.push(`${path}.blocks is not a list of block names`);
            return;
        }
        for (const type of value.blocks) {
            if (!Object.hasOwn(types, type)) this.issues.push(`${path}.blocks names "${type}", which the registration does not describe`);
        }
    }

    private _hid(value: unknown, form: RegExp, path: string, what: string, seen: Set<string>): void {
        if (typeof value !== "string" || !form.test(value)) {
            this.issues.push(`${path} is no ${what} hid`);
        } else if (seen.has(value)) {
            this.issues.push(`${path} is used twice`);
        } else {
            seen.add(value);
        }
    }

    private _text(value: unknown, path: string): void {
        if (!isText(value)) this.issues.push(`${path} is not a text`);
    }

    private _optionalText(value: Record<string, unknown>, keys: string[], path: string): void {
        for (const key of keys) {
            if (value[key] !== undefined && typeof value[key] !== "string") this.issues.push(`${path}.${key} is not a text`);
        }
    }

    private _props(value: unknown, path: string, depth: number): void {
        if (!isRecord(value)) {
            this.issues.push(`${path} is not a map of properties`);
            return;
        }
        for (const [key, def] of Object.entries(value)) this._prop(def, `${path}.${key}`, depth);
    }

    /** A property descriptor: a kind and a label, and the parts every kind may carry in their shape. */
    private _prop(value: unknown, path: string, depth: number): void {
        if (!isRecord(value)) {
            this.issues.push(`${path} is not a property`);
            return;
        }
        if (depth > MAX_DEPTH) {
            this.issues.push(`${path} is nested too deep`);
            return;
        }
        this._text(value.kind, `${path}.kind`);
        this._text(value.label, `${path}.label`);
        this._optionalText(value, ["description", "requires", "itemLabel"], path);
        if (value.values !== undefined && !(isRecord(value.values) && Object.values(value.values).every((label) => typeof label === "string"))) {
            this.issues.push(`${path}.values is not a map of labels`);
        }
        if (value.of !== undefined) this._prop(value.of, `${path}.of`, depth + 1);
        if (value.props !== undefined) this._props(value.props, `${path}.props`, depth + 1);
        if (value.variants !== undefined) {
            if (!isRecord(value.variants)) {
                this.issues.push(`${path}.variants is not a map of variants`);
                return;
            }
            for (const [marker, variant] of Object.entries(value.variants)) {
                const at = `${path}.variants.${marker}`;
                if (!isRecord(variant)) {
                    this.issues.push(`${at} is not a variant`);
                    continue;
                }
                this._text(variant.label, `${at}.label`);
                this._props(variant.props, `${at}.props`, depth + 1);
            }
        }
    }
}

/**
 * What is wrong with the block registration of the app `appName` as it arrived
 * (plain JSON), one sentence per issue. Empty when it can be taken.
 */
export function appBlocksIssues(value: unknown, appName: string): string[] {
    if (!isRecord(value)) return ["is no block registration"];
    const { types, documentTypes } = value;
    if (!isRecord(types)) return ["types is not a map of block types"];
    if (!Array.isArray(documentTypes)) return ["documentTypes is not a list"];
    if (Object.keys(types).length > MAX_BLOCK_TYPES) return [`has more than ${MAX_BLOCK_TYPES} block types`];
    if (documentTypes.length > MAX_DOCUMENT_TYPES) return [`has more than ${MAX_DOCUMENT_TYPES} document types`];

    const check = new Check(appName);
    const blockHids = new Set<string>();
    for (const [type, entry] of Object.entries(types)) check.blockType(type, entry, blockHids);
    const hids = new Set<string>();
    const names = new Set<string>();
    documentTypes.forEach((documentType, index) => check.documentType(documentType, `documentTypes[${index}]`, types, hids, names));
    return check.issues;
}
