import * as fs from "fs";
import * as yaml from "js-yaml";
import type { ConfigIndex, IndexedConfig } from "./ConfigIndex";
import { findHids } from "./HidParser";

/**
 * @file Orphan finder of the config index: lists the configs that no root reaches through `_hid`
 * references. The command "Herp: List orphaned configs" shows its result. A feature is always a
 * root, also when the user's list of root types lacks it.
 */

/**
 * Types treated as roots in the reachability graph: even when no other config
 * references their `_hid`, they shouldn't be flagged as orphans because they're
 * entry-points or live outside the _hid routing.
 *
 *  - bundle, persona, microservice — top-level entry points
 *  - feature                       — installed by selection, like a bundle; a
 *                                    feature that no config names yet is live too
 *  - menu                          — UI entry; menus are roots even when not
 *                                    targeted by parent / primaryMenu / action.link
 *                                    (any broken parent is caught by the dangling-ref
 *                                    diagnostic separately)
 *  - entity                        — first-class data definition; referenced by
 *                                    field-typed references using only the type
 *                                    name (no _hid in the config), so reachability
 *                                    can't see those links. Treat entities as live
 *                                    by default. The fields they own get pulled
 *                                    into the live set through entity.fields hid refs.
 *  - translation, untranslated     — routed by locale, never by _hid reference
 *  - migration                     — applied by sequence id
 */
export const DEFAULT_ENTRY_POINT_TYPES = [
    "bundle",
    "feature",
    "persona",
    "microservice",
    "menu",
    "entity",
    "translation",
    "untranslated",
    "migration",
] as const;

/**
 * Types that are roots whatever the user's `herp.orphans.excludedTypes` says. A feature is installed
 * by selection: deleting a feature yml that no config names uninstalls the feature. A list the user
 * set before feature joined the defaults lacks it, so it is added to every list.
 */
export const ALWAYS_ROOT_TYPES = ["feature"] as const;

export interface OrphanScanOptions {
    /** The root types; `ALWAYS_ROOT_TYPES` are added. Default: `DEFAULT_ENTRY_POINT_TYPES`. */
    excludeTypes?: ReadonlySet<string>;
}

/** What the orphan finder reads from the config index. */
export type OrphanIndex = Pick<ConfigIndex, "paths" | "forPathAll" | "get">;

/**
 * Reachability-from-roots orphan detector. The naive "any inbound reference =
 * live" rule produces false negatives — a fieldWidget referenced only by an
 * orphan field is itself orphan, but a flat scan would consider it referenced
 * and mark it live. This implementation does proper BFS through per-config
 * outgoing reference edges:
 *
 *   1. For each config, compute its outgoing references — every `_hid` that
 *      appears inside its YAML doc range, excluding the declaration line itself.
 *   2. Roots = configs of entry-point types.
 *   3. BFS forward: a config is live iff transitively reachable from any root.
 *   4. Orphans = configs that are neither roots nor reachable from one.
 */
export function findOrphans(index: OrphanIndex, options: OrphanScanOptions = {}): IndexedConfig[] {
    const excludeTypes = new Set<string>([...(options.excludeTypes ?? DEFAULT_ENTRY_POINT_TYPES), ...ALWAYS_ROOT_TYPES]);

    const outgoing = buildOutgoingMap(index);

    const live = new Set<string>();
    const queue: string[] = [];
    // Seed with roots.
    for (const filePath of index.paths()) {
        for (const entry of index.forPathAll(filePath)) {
            if (excludeTypes.has(entry.type)) {
                live.add(entry.hid);
                queue.push(entry.hid);
            }
        }
    }

    while (queue.length) {
        const next = queue.shift()!;
        const refs = outgoing.get(next);
        if (!refs) continue;
        for (const ref of refs) {
            if (live.has(ref)) continue;
            // Only follow refs that resolve to a config we know about.
            if (!index.get(ref)) continue;
            live.add(ref);
            queue.push(ref);
        }
    }

    const orphans: IndexedConfig[] = [];
    for (const filePath of index.paths()) {
        for (const entry of index.forPathAll(filePath)) {
            if (excludeTypes.has(entry.type)) continue;
            if (live.has(entry.hid)) continue;
            orphans.push(entry);
        }
    }

    orphans.sort((a, b) => {
        if (a.type !== b.type) return a.type.localeCompare(b.type);
        const ab = a.bundleHid ?? "";
        const bb = b.bundleHid ?? "";
        if (ab !== bb) return ab.localeCompare(bb);
        return (a.name ?? "").localeCompare(b.name ?? "");
    });

    return orphans;
}

/**
 * For each indexed config, collects the set of other `_hid`s that appear inside
 * its own YAML doc range (excluding the `_hid:` declaration line itself).
 *
 * Multi-document files are split on `^---$`; references are attributed to the
 * doc whose range contains them. That way a fieldWidget declared in a `.field.yml`
 * file alongside the field it serves only attributes its outgoing references
 * to itself, not to the sibling field.
 */
function buildOutgoingMap(index: OrphanIndex): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>();

    for (const filePath of index.paths()) {
        let text: string;
        try {
            text = fs.readFileSync(filePath, "utf8");
        } catch {
            continue;
        }
        const lines = text.split(/\r?\n/);

        // Compute doc ranges (start line, end line) by splitting on `^---$`.
        let docs: unknown[];
        try {
            docs = yaml.loadAll(text);
        } catch {
            docs = [];
        }
        const ranges = computeDocRanges(lines, docs);

        // Map line → owning hid based on which doc range it falls in.
        const lineToHid: Array<string | undefined> = new Array(lines.length).fill(undefined);
        for (const range of ranges) {
            const hid = range.hid;
            if (!hid) continue;
            for (let i = range.startLine; i <= range.endLine && i < lines.length; i++) {
                lineToHid[i] = hid;
            }
        }

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (/^\s*_hid\s*:/.test(line)) continue; // declarations don't count
            const ownerHid = lineToHid[i];
            if (!ownerHid) continue;
            for (const m of findHids(line)) {
                if (m.hid.raw === ownerHid) continue;
                let refs = out.get(ownerHid);
                if (!refs) {
                    refs = new Set();
                    out.set(ownerHid, refs);
                }
                refs.add(m.hid.raw);
            }
        }
    }
    return out;
}

interface DocRange { hid: string | undefined; startLine: number; endLine: number; }

/**
 * Splits the YAML text into content segments between `---` document separators.
 * Crucially, the `---` line itself belongs to no segment — including it would
 * shift attribution when a file starts with a leading `---` marker (common in
 * multi-document `.field.yml` / `.block.yml` files).
 */
function computeDocRanges(lines: string[], docs: unknown[]): DocRange[] {
    const segments: Array<{ start: number; end: number }> = [];
    let cursor = 0;
    for (let i = 0; i < lines.length; i++) {
        if (/^---\s*$/.test(lines[i])) {
            if (i > cursor) segments.push({ start: cursor, end: i - 1 });
            cursor = i + 1;
        }
    }
    if (cursor < lines.length) segments.push({ start: cursor, end: lines.length - 1 });

    const nonEmpty = segments.filter((s) => {
        const text = lines.slice(s.start, s.end + 1).join("\n").trim();
        return text.length > 0;
    });

    const ranges: DocRange[] = [];
    const count = Math.min(nonEmpty.length, docs.length);
    for (let i = 0; i < count; i++) {
        const doc = docs[i];
        let hid: string | undefined;
        if (doc && typeof doc === "object" && !Array.isArray(doc)) {
            const h = (doc as Record<string, unknown>)["_hid"];
            if (typeof h === "string") hid = h;
        }
        ranges.push({ hid, startLine: nonEmpty[i].start, endLine: nonEmpty[i].end });
    }
    return ranges;
}
