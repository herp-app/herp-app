import type { IMountChild, IMountConfig } from "../types.js";

/**
 * @file The folder tree as the app settings hold it: the setting `mounts` is the JSON text of the
 * mount list (the same shape config.json carried). This module reads that text, checks every
 * node and writes the tree back, for the app and for the editor widget alike, so both judge a tree
 * the same way. Pure: no service, no DOM, no node module.
 *
 * A problem is an `error` when the node is malformed (not an object, an unknown key, a value of the
 * wrong type, two kinds at once): the editor refuses to take such a text. It is a `warning` when
 * the node is incomplete or sits where the resolver cannot use it. The app drops every node with a
 * problem, together with what is below it, and serves the rest. Messages are English text ids with
 * literal `{…}` replacements, so the widget translates them and the app writes them to its log.
 */

/** What a node is, told by the key that is set (`list` makes a loop, no kind key a plain folder). */
export type MountNodeKind = "static" | "entity" | "reference" | "items" | "asset" | "dynamicAssets" | "loop";

/** A position in the tree: the index of the mount, then the index among the children of each level. */
export type MountPath = ReadonlyArray<number>;

/** A message as a text id with its literal replacements. */
export interface IMountMessage {
    message: string;
    replace?: Record<string, string>;
}

/** What is wrong with one node. */
export interface IMountProblem extends IMountMessage {
    path: Array<number>;
    severity: "error" | "warning";
}

/** The setting read: the mount list as written, and what is wrong with it. */
export interface IParsedMounts {
    mounts: Array<IMountConfig>;
    problems: Array<IMountProblem>;
    /** Set when the text is no JSON list of folders: then nothing of it is used. */
    syntaxError?: IMountMessage;
}

/** The keys that make a node's kind, in the order the resolver asks them. */
const KIND_KEYS = ["asset", "dynamicAssets", "reference", "items", "entity", "list"] as const;

const KIND_BY_KEY: Record<(typeof KIND_KEYS)[number], MountNodeKind> = {
    asset: "asset",
    dynamicAssets: "dynamicAssets",
    reference: "reference",
    items: "items",
    entity: "entity",
    list: "loop",
};

/** Keys whose value is a text. */
const TEXT_KEYS = ["name", "label", "recordLabel", "reference", "items", "asset", "assetType", "dynamicAssets"] as const;

/** Keys whose value is true or false. */
const BOOLEAN_KEYS = ["tenantScope", "multiple"] as const;

/** Every key a node may carry. */
const NODE_KEYS = new Set<string>([...TEXT_KEYS, ...BOOLEAN_KEYS, "entity", "filter", "sort", "listLimit", "list", "schemaSource", "children"]);

/** The kinds that read a field of the record above them. */
const RECORD_KINDS = new Set<MountNodeKind>(["reference", "items", "asset", "dynamicAssets"]);

/**
 * Where a node sits: at the top, outside a record (in a plain folder), below a record, or below an
 * asset folder (which holds files only).
 */
export type MountPlace = "top" | "outside" | "record" | "files";
type Place = MountPlace;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const hasKey = (node: object, key: string): boolean => Object.prototype.hasOwnProperty.call(node, key);

/** The kind of a node, by the key that is set — also while its value is still empty. */
export function mountNodeKindOf(node: IMountChild): MountNodeKind {
    const key = KIND_KEYS.find((candidate) => hasKey(node, candidate));
    return key ? KIND_BY_KEY[key] : "static";
}

/** The mount list in parsed JSON: a list, an object that holds it as `mounts`, or one folder. */
function listOf(parsed: unknown): Array<unknown> | undefined {
    if (Array.isArray(parsed)) return parsed;
    if (!isPlainObject(parsed)) return undefined;
    return Array.isArray(parsed.mounts) ? parsed.mounts : [parsed];
}

/**
 * Reads the setting. An empty text is no folders. What is pasted may also be the object that holds
 * the list as `mounts` (the old `app` block of config.json), or a single folder.
 */
export function parseMountsText(text: string | null | undefined): IParsedMounts {
    if (typeof text !== "string" || text.trim() === "") {
        return { mounts: [], problems: [] };
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { mounts: [], problems: [], syntaxError: { message: "The text is no valid JSON: {error}", replace: { "{error}": detail } } };
    }
    const list = listOf(parsed);
    if (!list) {
        return { mounts: [], problems: [], syntaxError: { message: "The folders must be a JSON list" } };
    }
    return { mounts: list as Array<IMountConfig>, problems: validateMounts(list) };
}

/** The malformed parts of one node: everything a resolver could misread. */
function errorsOf(node: Record<string, unknown>): Array<IMountMessage> {
    const errors: Array<IMountMessage> = [];
    for (const key of Object.keys(node)) {
        if (!NODE_KEYS.has(key)) {
            errors.push({ message: "\"{key}\" is not a setting of a folder", replace: { "{key}": key } });
        }
    }
    for (const key of TEXT_KEYS) {
        if (hasKey(node, key) && typeof node[key] !== "string") {
            errors.push({ message: "\"{key}\" must be a text", replace: { "{key}": key } });
        }
    }
    const entity = node.entity;
    if (hasKey(node, "entity") && typeof entity !== "string"
        && !(isPlainObject(entity) && typeof entity.bundle === "string" && typeof entity.entity === "string")) {
        errors.push({ message: "\"entity\" must be a text like bundle__entity" });
    }
    if (hasKey(node, "filter") && !isPlainObject(node.filter)) {
        errors.push({ message: "\"filter\" must be a JSON object" });
    }
    // An empty sort is refused, not read as none: herp would take it as "oldest first".
    const sort = node.sort;
    if (hasKey(node, "sort") && !(isPlainObject(sort) && Object.keys(sort).length > 0 && Object.values(sort).every((direction) => direction === 1 || direction === -1))) {
        errors.push({ message: "\"sort\" must name at least one field, each with 1 (ascending) or -1 (descending)" });
    }
    if (hasKey(node, "listLimit") && !(Number.isInteger(node.listLimit) && Number(node.listLimit) > 0)) {
        errors.push({ message: "\"listLimit\" must be a whole number above 0" });
    }
    for (const key of BOOLEAN_KEYS) {
        if (hasKey(node, key) && typeof node[key] !== "boolean") {
            errors.push({ message: "\"{key}\" must be true or false", replace: { "{key}": key } });
        }
    }
    if (hasKey(node, "list") && !(Array.isArray(node.list) && node.list.every((item) => typeof item === "string" || isPlainObject(item)))) {
        errors.push({ message: "\"list\" must be a list of texts or objects" });
    }
    const source = node.schemaSource;
    if (hasKey(node, "schemaSource") && !(isPlainObject(source) && typeof source.referenceField === "string" && typeof source.schemaField === "string")) {
        errors.push({ message: "\"schemaSource\" needs referenceField and schemaField as texts" });
    }
    if (hasKey(node, "children") && !Array.isArray(node.children)) {
        errors.push({ message: "\"children\" must be a list of folders" });
    }
    const kinds = KIND_KEYS.filter((key) => hasKey(node, key));
    if (kinds.length > 1) {
        errors.push({ message: "A folder can only be of one kind, not {kinds}", replace: { "{kinds}": kinds.join(", ") } });
    }
    return errors;
}

/** What makes a well-formed node unusable where it sits. */
function warningsOf(node: IMountChild, place: Place): Array<IMountMessage> {
    const kind = mountNodeKindOf(node);
    const named = !!(node.label || node.name);
    const warnings: Array<IMountMessage> = [];

    if (place === "files") {
        return [{ message: "An asset folder holds files, not folders" }];
    }
    if (RECORD_KINDS.has(kind) && place !== "record") {
        warnings.push({ message: "This folder needs a record above it" });
    }
    if (kind === "loop" && place === "top") {
        warnings.push({ message: "A loop cannot be a folder at the top" });
    }
    if (place === "top" && kind !== "loop") {
        if (!node.name) {
            warnings.push({ message: "A folder at the top needs a name" });
        } else if (kind === "static" && !(node.children ?? []).length) {
            warnings.push({ message: "A folder at the top needs subfolders or an entity" });
        }
    }
    if (place !== "top" && (kind === "static" || kind === "entity") && !named) {
        warnings.push({ message: "A folder needs a name or a label" });
    }
    if (kind === "entity") {
        if (node.entity === "") {
            warnings.push({ message: "Choose an entity" });
        } else if (typeof node.entity === "string" && !/^\S+__\S+$/.test(node.entity)) {
            warnings.push({ message: "\"entity\" must be a text like bundle__entity" });
        }
    }
    if (RECORD_KINDS.has(kind) && node[kind as "reference" | "items" | "asset" | "dynamicAssets"] === "") {
        warnings.push({ message: "Choose a field" });
    }
    if (kind === "dynamicAssets" && !node.schemaSource) {
        warnings.push({ message: "Name the schema source of the dynamic assets" });
    }
    return warnings;
}

/** Where the children of a node sit. */
function placeOfChildren(node: IMountChild, place: Place): Place {
    switch (mountNodeKindOf(node)) {
        case "static":
            return "outside";
        case "loop":
            // A loop makes no folder: its templates take its own place (a loop at the top is refused anyway).
            return place === "top" ? "outside" : place;
        case "asset":
        case "dynamicAssets":
            return "files";
        default:
            return "record";
    }
}

/** Where the children of the node at a path sit; the empty path is the top. */
export function mountChildPlaceOf(mounts: ReadonlyArray<IMountChild>, path: MountPath): MountPlace {
    let place: Place = "top";
    for (let depth = 1; depth <= path.length; depth += 1) {
        const node = mountNodeAt(mounts, path.slice(0, depth));
        if (!node) {
            return place;
        }
        place = placeOfChildren(node, place);
    }
    return place;
}

/** Every problem of the tree, node by node, a node before what is below it. */
export function validateMounts(mounts: ReadonlyArray<unknown>): Array<IMountProblem> {
    const problems: Array<IMountProblem> = [];
    const visit = (nodes: ReadonlyArray<unknown>, place: Place, parentPath: Array<number>): void => {
        nodes.forEach((node, index) => {
            const path = [...parentPath, index];
            if (!isPlainObject(node)) {
                problems.push({ path, severity: "error", message: "A folder must be a JSON object" });
                return;
            }
            const errors = errorsOf(node);
            const messages = errors.length ? errors : warningsOf(node as IMountChild, place);
            const severity = errors.length ? "error" : "warning";
            problems.push(...messages.map((message) => ({ path, severity, ...message } as IMountProblem)));
            if (Array.isArray(node.children)) {
                visit(node.children, placeOfChildren(node as IMountChild, place), path);
            }
        });
    };
    visit(mounts, "top", []);
    return problems;
}

/** The tree without every node that has a problem and without what is below such a node. A copy. */
export function usableMounts(mounts: ReadonlyArray<IMountConfig>, problems: ReadonlyArray<IMountProblem>): Array<IMountConfig> {
    const broken = new Set(problems.map((problem) => problem.path.join(".")));
    const keep = (nodes: ReadonlyArray<IMountChild>, parentPath: Array<number>): Array<IMountChild> =>
        nodes.flatMap((node, index) => {
            const path = [...parentPath, index];
            if (broken.has(path.join("."))) {
                return [];
            }
            return [node.children ? { ...node, children: keep(node.children, path) } : { ...node }];
        });
    return keep(mounts, []) as Array<IMountConfig>;
}

/** The setting's text for a tree: indented JSON, or no value for no folders. */
export function mountsToText(mounts: ReadonlyArray<IMountChild>): string | null {
    return mounts.length ? JSON.stringify(mounts, null, 2) : null;
}

/** The node at a path, if there is one. */
export function mountNodeAt(mounts: ReadonlyArray<IMountChild>, path: MountPath): IMountChild | undefined {
    let nodes: ReadonlyArray<IMountChild> | undefined = mounts;
    let node: IMountChild | undefined;
    for (const index of path) {
        node = nodes?.[index];
        if (!isPlainObject(node)) {
            return undefined;
        }
        nodes = Array.isArray(node.children) ? node.children : undefined;
    }
    return node;
}

/** How a node without a label, name or field is called: by its kind. The widget translates it. */
export type UnnamedTitle = (kind: MountNodeKind) => string;

const ENGLISH_UNNAMED: UnnamedTitle = (kind) => (kind === "loop" ? "Loop" : "Folder");

/** How a node is called in a list: its label, its name, the field it reads, or its kind. */
export function mountNodeTitle(node: IMountChild, unnamed: UnnamedTitle = ENGLISH_UNNAMED): string {
    if (node.label) return node.label;
    if (node.name) return node.name;
    const kind = mountNodeKindOf(node);
    const field = kind === "reference" || kind === "items" || kind === "asset" || kind === "dynamicAssets" ? node[kind] : undefined;
    if (field) return field;
    if (kind === "entity" && typeof node.entity === "string" && node.entity) return node.entity;
    return unnamed(kind);
}

/** The titles of the folders down to a node, as one line. */
export function describeMountPath(mounts: ReadonlyArray<IMountChild>, path: MountPath, unnamed: UnnamedTitle = ENGLISH_UNNAMED): string {
    const titles: Array<string> = [];
    for (let depth = 1; depth <= path.length; depth += 1) {
        const node = mountNodeAt(mounts, path.slice(0, depth));
        titles.push(node ? mountNodeTitle(node, unnamed) : `#${path[depth - 1] + 1}`);
    }
    return titles.join(" › ");
}

/** A message with its replacements filled in, untranslated. */
export function fillMountMessage(message: IMountMessage): string {
    return Object.entries(message.replace ?? {}).reduce((text, [token, value]) => text.split(token).join(value), message.message);
}

/** A problem as one line for the app's log: where, then what. */
export function formatMountProblem(mounts: ReadonlyArray<IMountChild>, problem: IMountProblem): string {
    const text = fillMountMessage(problem);
    return problem.path.length ? `${describeMountPath(mounts, problem.path)}: ${text}` : text;
}
