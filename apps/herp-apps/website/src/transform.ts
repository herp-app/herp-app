import type { BlockInstance } from "herp-website-blocks";
import type {
    HerpNavGroup,
    HerpNavItem,
    HerpNavigation,
    HerpPage,
    ProxyNavPayload,
    ProxyPagePayload,
} from "./types.js";

const SLUG_SEGMENT_RE = /^[a-z0-9-]*$/;

/**
 * Build the full URL slug for a page by walking the parentPage chain.
 *
 *   page with slug=""    + no parent       → ""           (home)
 *   page with slug="x"   + no parent       → "x"
 *   page with slug="y"   + parent slug="x" → "x/y"
 *
 * Empty slug segments are skipped, which lets a "container" page sit in the
 * tree without contributing to URLs. Invalid characters (anything outside
 * [a-z0-9-]) cause the segment to be dropped and a warning logged - this
 * keeps a malformed slug from breaking unrelated pages.
 */
/**
 * Split a slug string into validated, normalized URL segments.
 * "/produkte/schilder" → ["produkte", "schilder"]
 * "About-Us/"          → ["about-us"]
 * "team"               → ["team"]
 * Invalid segments are dropped with a warning.
 */
function slugToSegments(raw: string | undefined, pageHid: string): string[] {
    if (!raw) return [];
    const out: string[] = [];
    for (const part of raw.split("/")) {
        const seg = part.trim().toLowerCase();
        if (seg === "") continue;
        if (!SLUG_SEGMENT_RE.test(seg)) {
            console.warn(
                `[transform] invalid slug segment "${part}" on ${pageHid}, dropping`,
            );
            continue;
        }
        out.push(seg);
    }
    return out;
}

/**
 * Build the full URL slug for a page.
 *
 * Two patterns are supported:
 *
 * 1. **Absolute slug** ("/produkte/schilder"): treated as the complete URL
 *    path. Inner slashes split into segments. parentPage chain stops here.
 *    This is the natural pattern when users type full paths in the hERP UI.
 *
 * 2. **Relative slug** ("schilder") or empty slug: combined with the
 *    parentPage chain. Walks upward, each level contributes its segments.
 *    A parent with an absolute slug also stops the walk and provides the
 *    prefix.
 *
 * Examples:
 *   page.slug="/produkte/schilder", no parent      → "produkte/schilder"
 *   page.slug="schilder", parent.slug="/produkte"  → "produkte/schilder"
 *   page.slug="" (Home), no parent                  → ""
 */
export function buildFullSlug(
    page: HerpPage,
    byHid: Map<string, HerpPage>,
): string {
    const segments: string[] = [];
    const visited = new Set<string>();
    let current: HerpPage | undefined = page;
    while (current) {
        if (visited.has(current._hid)) {
            console.warn(
                `[transform] cycle detected in parentPage chain at ${current._hid}`,
            );
            break;
        }
        visited.add(current._hid);
        const raw = (current.slug ?? "").trim();
        const segs = slugToSegments(raw, current._hid);
        if (segs.length > 0) segments.unshift(...segs);
        // Absolute slug terminates the walk - the rest of the parent chain
        // is logical hierarchy only, not URL.
        if (raw.startsWith("/")) break;
        current = current.parentPage ? byHid.get(current.parentPage) : undefined;
    }
    return segments.join("/");
}

const KNOWN_BLOCK_TYPES = new Set<string>(["contentBlock"]);

function parseBlocks(raw: unknown): BlockInstance[] {
    if (!Array.isArray(raw)) return [];
    const blocks: BlockInstance[] = [];
    for (const candidate of raw) {
        if (typeof candidate !== "object" || candidate === null) continue;
        const c = candidate as { text?: { contentBlockText?: unknown } };
        const body = c.text?.contentBlockText;
        if (typeof body !== "string") continue;
        blocks.push({ type: "contentBlock", props: { body } });
    }
    // KNOWN_BLOCK_TYPES is referenced here to flag the place that needs editing
    // when additional Field__block types are added in hERP.
    void KNOWN_BLOCK_TYPES;
    return blocks;
}

export function transformPage(
    page: HerpPage,
    byHid: Map<string, HerpPage>,
): ProxyPagePayload {
    return {
        pageId: page._hid,
        slug: buildFullSlug(page, byHid),
        meta: {
            title: page.metaTitle ?? page.pageTitle,
            description: page.metaDesctiption ?? page.pageDescription,
        },
        blocks: parseBlocks(page.contentBlocks),
    };
}

type ResolvedItem =
    | { label: string; href: string }
    | { label: string; children: ResolvedItem[]; href?: string };

/**
 * Resolve a navGroup's optional click target. navPageRef wins over navUrlTarget
 * if both happen to be set.
 */
function resolveGroupTarget(
    group: HerpNavGroup,
    pagesByHid: Map<string, HerpPage>,
): string | undefined {
    if (group.navPageRef) {
        const page = pagesByHid.get(group.navPageRef);
        if (!page) {
            console.warn(
                `[transform] navGroup ${group._hid} target page ${group.navPageRef} not found`,
            );
        } else {
            const slug = buildFullSlug(page, pagesByHid);
            return slug === "" ? "/" : `/${slug}`;
        }
    }
    if (group.navUrlTarget) return group.navUrlTarget;
    return undefined;
}

interface NavContext {
    pagesByHid: Map<string, HerpPage>;
    groupsByHid: Map<string, HerpNavGroup>;
}

/**
 * Resolve a navItem into either a leaf (label + href) or a group (label +
 * children). Returns null for unusable items.
 *
 * navItem is XOR between three branches:
 *   - page:  { label, page }     → leaf, href = "/" + full slug of page
 *   - url:   { label, url }      → leaf, href = url as-is
 *   - group: <navGroup-entity>   → group resolved via groupsByHid, label from
 *                                  the entity, children from its items
 *
 * Empty groups (no resolvable children) and group reference cycles are dropped.
 */
function resolveNavItem(
    item: HerpNavItem,
    ctx: NavContext,
    visitedGroups: Set<string>,
    depth = 0,
): ResolvedItem | null {
    if (depth > 8) {
        console.warn("[transform] navItem nesting > 8 levels, truncating");
        return null;
    }
    if (item.page) {
        const { label, page: pageHid } = item.page;
        if (!label || !pageHid) return null;
        const page = ctx.pagesByHid.get(pageHid);
        if (!page) {
            console.warn(
                `[transform] nav item references unknown page ${pageHid}`,
            );
            return null;
        }
        const slug = buildFullSlug(page, ctx.pagesByHid);
        return { label, href: slug === "" ? "/" : `/${slug}` };
    }
    if (item.url) {
        const { label, url } = item.url;
        if (!label || !url) return null;
        return { label, href: url };
    }
    if (item.group) {
        const groupHid = item.group;
        if (visitedGroups.has(groupHid)) {
            console.warn(
                `[transform] navGroup cycle at ${groupHid}, dropping`,
            );
            return null;
        }
        const group = ctx.groupsByHid.get(groupHid);
        if (!group) {
            console.warn(
                `[transform] nav item references unknown navGroup ${groupHid}`,
            );
            return null;
        }
        if (!group.navLabel) return null;
        const nextVisited = new Set(visitedGroups);
        nextVisited.add(groupHid);
        const children: ResolvedItem[] = [];
        for (const child of group.navItems ?? []) {
            const resolved = resolveNavItem(child, ctx, nextVisited, depth + 1);
            if (resolved) children.push(resolved);
        }
        if (children.length === 0) return null;
        const href = resolveGroupTarget(group, ctx.pagesByHid);
        return href
            ? { label: group.navLabel, href, children }
            : { label: group.navLabel, children };
    }
    return null;
}

export function transformNavigation(
    nav: HerpNavigation,
    pagesByHid: Map<string, HerpPage>,
    groupsByHid: Map<string, HerpNavGroup>,
): ProxyNavPayload | null {
    if (!nav.navName) {
        console.warn(`[transform] navigation ${nav._hid} has no name, skipping`);
        return null;
    }
    const ctx: NavContext = { pagesByHid, groupsByHid };
    const items: ProxyNavPayload["items"] = [];
    for (const raw of nav.navItems ?? []) {
        const resolved = resolveNavItem(raw, ctx, new Set());
        if (resolved) items.push(resolved);
    }
    return { name: nav.navName, items };
}

export const __testing = { buildFullSlug, parseBlocks, transformNavigation };
