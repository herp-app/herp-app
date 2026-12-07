import type { IBlockRegistry, IDocumentTypeEntry, IPropDef, IPropDefs } from "./props.js";
import { hasExpressions } from "herp-expressions";
import { blockRegistry, blockTypeOf } from "./blockTypes/index.js";
import { valueFormat } from "./blockTypes/base.js";

/**
 * @file Checks a block list (runtime JSON) against the registry: known block
 * types, the document type's blocks only, required properties present, values
 * in the shape their kind says. It reports, it does not refuse — the caller
 * decides what an issue costs (the PDF app shows them in the preview and
 * renders anyway; only a block type it cannot draw still fails the render).
 */

export interface IBlockIssue {
    /** `error`: the block cannot render as meant. `warning`: something is ignored. */
    severity: "error" | "warning";
    code: "notABlock" | "unknownType" | "notInDocumentType" | "missing" | "invalid" | "unknownKey" | "ignored" | "unknownStyle";
    /** Where, e.g. `blocks[3].columns[0].cell[1].image`. */
    path: string;
    /** Reads as a sentence after the path: "blocks[0].height is required". */
    message: string;
}

export interface IValidateOptions {
    /** Only this document type's blocks are allowed, its own ones included, and properties its
     *  renderer cannot read are reported. Without one the blocks of this package are checked. */
    documentType?: IDocumentTypeEntry;
    /** The document's style tokens — when given, a style name outside them is reported. */
    styles?: Readonly<Record<string, unknown>>;
}

const FORMATS: Readonly<Record<string, string>> = valueFormat.values;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): boolean {
    return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

class Validator {

    public readonly issues: IBlockIssue[] = [];

    constructor(private readonly _options: IValidateOptions, private readonly _registry: IBlockRegistry) {}

    public blocks(value: unknown, path: string): void {
        if (!Array.isArray(value)) {
            this._report("error", "invalid", path, "is not a list of blocks");
            return;
        }
        value.forEach((block, index) => this._block(block, `${path}[${index}]`));
    }


    private _block(value: unknown, path: string): void {
        if (!isRecord(value)) {
            this._report("error", "notABlock", path, "is not a block");
            return;
        }
        const type = value.type;
        const entry = blockTypeOf(type, this._registry);
        if (!entry) {
            const documentType = this._options.documentType;
            // A block of this package the document type does not list is a known block in the wrong place.
            if (documentType && blockTypeOf(type)) {
                this._report("error", "notInDocumentType", path, `is a "${String(type)}" block, which ${documentType.name} does not render`);
            } else {
                this._report("error", "unknownType", path, `has the unknown block type "${String(type)}"`);
            }
            return;
        }
        this._object(value, entry.props, path, "type");
    }


    private _object(value: Record<string, unknown>, props: IPropDefs, path: string, discriminator?: string): void {
        const documentType = this._options.documentType;
        for (const [key, def] of Object.entries(props)) {
            const entry = value[key];
            const at = `${path}.${key}`;
            if (entry === undefined) {
                if (def.required) this._report("error", "missing", at, "is required");
                continue;
            }
            if (documentType && def.requires !== undefined && !documentType.capabilities.includes(def.requires)) {
                this._report("warning", "ignored", at, `is not read by ${documentType.name}`);
                continue;
            }
            this._value(entry, def, at);
        }
        for (const key of Object.keys(value)) {
            if (key !== discriminator && !Object.hasOwn(props, key)) {
                this._report("warning", "unknownKey", `${path}.${key}`, "is not a known property");
            }
        }
    }


    private _value(value: unknown, def: IPropDef, path: string): void {
        switch (def.kind) {
            case "bound":
                if (typeof value !== "string") {
                    this._report("error", "invalid", path, "is not a text");
                } else if (def.repeat && !hasExpressions(value)) {
                    // A literal is never a list: the table prints its header only, a repeated row vanishes.
                    this._report("error", "invalid", path, "is no expression, so it yields no rows");
                }
                return;
            case "markdown":
            case "asset":
            case "slot":
            case "className":
                if (typeof value !== "string") this._report("error", "invalid", path, "is not a text");
                return;
            case "style":
                if (typeof value !== "string") {
                    this._report("error", "invalid", path, "is not a style name");
                } else if (this._options.styles && !Object.hasOwn(this._options.styles, value)) {
                    this._report("warning", "unknownStyle", path, `names no style of the document ("${value}")`);
                }
                return;
            case "number":
                this._number(value, def, path);
                return;
            case "boolean":
                if (typeof value !== "boolean") this._report("error", "invalid", path, "is not true or false");
                return;
            case "enum":
                if (typeof value !== "string" || !def.values || !Object.hasOwn(def.values, value)) {
                    this._report("error", "invalid", path, `is none of ${Object.keys(def.values ?? {}).join(", ")}`);
                }
                return;
            case "inline":
                this._inline(value, path);
                return;
            case "fallback":
                if (typeof value !== "string" && !isStringList(value)) this._report("error", "invalid", path, "is not a text or a list of texts");
                return;
            case "labels":
                if (!isRecord(value) || !Object.values(value).every((word) => typeof word === "string")) {
                    this._report("error", "invalid", path, "is not a map of words");
                }
                return;
            case "blocks":
                this.blocks(value, path);
                return;
            case "list":
                this._list(value, def, path);
                return;
        }
    }


    private _number(value: unknown, def: IPropDef, path: string): void {
        if (typeof value !== "number" || !Number.isFinite(value)) {
            this._report("error", "invalid", path, "is not a number");
        } else if (def.min !== undefined && value < def.min) {
            this._report("error", "invalid", path, `is below ${def.min}`);
        } else if (def.max !== undefined && value > def.max) {
            this._report("error", "invalid", path, `is above ${def.max}`);
        }
    }


    /** A bound text, or parts `{ text, format? }` joined into one line. */
    private _inline(value: unknown, path: string): void {
        if (typeof value === "string") return;
        if (!Array.isArray(value)) {
            this._report("error", "invalid", path, "is not a text or a list of parts");
            return;
        }
        value.forEach((part, index) => {
            const at = `${path}[${index}]`;
            if (!isRecord(part) || typeof part.text !== "string") {
                this._report("error", "invalid", at, "is not a part with a text");
                return;
            }
            if (part.format !== undefined && (typeof part.format !== "string" || !Object.hasOwn(FORMATS, part.format))) {
                this._report("error", "invalid", `${at}.format`, `is none of ${Object.keys(FORMATS).join(", ")}`);
            }
            for (const key of Object.keys(part)) {
                if (key !== "text" && key !== "format") this._report("warning", "unknownKey", `${at}.${key}`, "is not a known property");
            }
        });
    }


    private _list(value: unknown, def: IPropDef, path: string): void {
        if (!Array.isArray(value)) {
            this._report("error", "invalid", path, "is not a list");
            return;
        }
        value.forEach((item, index) => {
            const at = `${path}[${index}]`;
            if (def.of) {
                this._value(item, def.of, at);
                return;
            }
            if (!isRecord(item)) {
                this._report("error", "invalid", at, "is not an entry");
                return;
            }
            if (def.props) {
                this._object(item, def.props, at);
                return;
            }
            // An untagged union: the variant is the one whose marker key the entry carries.
            const variants = def.variants ?? {};
            const markers = Object.keys(variants).filter((marker) => Object.hasOwn(item, marker));
            const variant = markers.length === 1 ? variants[markers[0]] : undefined;
            if (variant) {
                this._object(item, variant.props, at);
            } else {
                const names = Object.keys(variants).join(", ");
                this._report("error", "invalid", at, markers.length === 0 ? `is none of ${names}` : `is more than one of ${names}`);
            }
        });
    }


    private _report(severity: IBlockIssue["severity"], code: IBlockIssue["code"], path: string, message: string): void {
        this.issues.push({ severity, code, path, message });
    }
}

/** The issues of a block list; empty when it renders as written. */
export function validateBlocks(blocks: unknown, options: IValidateOptions = {}): IBlockIssue[] {
    const validator = new Validator(options, options.documentType?.blocks ?? blockRegistry);
    validator.blocks(blocks, "blocks");
    return validator.issues;
}
