import type { BlockInstance } from "herp-website-blocks";

/** Raw shape of a `site` entity instance as returned by herp-connect.content.listRaw. */
export interface HerpSite {
    _hid: string;
    websiteTitle?: string;
    metaTitle?: string;
    websiteUrl?: string;
    websiteDescription?: string;
    [key: string]: unknown;
}

/**
 * Raw shape of a `page` entity instance.
 * Note: `metaDesctiption` keeps the existing typo from the hERP entity definition.
 */
export interface HerpPage {
    _hid: string;
    metaTitle?: string;
    metaDesctiption?: string;
    pageTitle?: string;
    pageDescription?: string;
    slug?: string;
    website?: string;
    parentPage?: string;
    contentBlocks?: unknown;
    deleted?: boolean;
    [key: string]: unknown;
}

export interface MinimalLogger {
    info: (obj: object | string, msg?: string) => void;
    warn: (obj: object | string, msg?: string) => void;
    error: (obj: object | string, msg?: string) => void;
}

export interface SyncResult {
    siteId: string;
    pageCount: number;
}

export interface ProxyPageMeta {
    title?: string;
    description?: string;
    ogTitle?: string;
    ogDescription?: string;
    ogImage?: string;
}

export interface ProxyPagePayload {
    pageId: string;
    slug: string;
    meta: ProxyPageMeta;
    blocks: BlockInstance[];
}

/**
 * Raw shape of a navItem entry inside a navigation's `items` field.
 *
 * Field__block "navItem" is XOR between page, url and group. Each branch is its
 * own document. The `group` branch contains nested navItems for submenus
 * (recursive self-reference through Field__multiple navItems).
 */
export interface HerpNavItem {
    page?: {
        label?: string;
        page?: string; // hERP page _hid
    };
    url?: {
        label?: string;
        url?: string;
    };
    /** Reference to a navGroup entity _hid (resolved separately by the Service). */
    group?: string;
    [key: string]: unknown;
}

/**
 * Raw shape of a `navGroup` entity instance - the recipient of navItem.group references.
 * Field keys mirror the canonical hERP field names.
 *
 * The group can optionally carry a click target (navPageRef OR navUrlTarget) so
 * the dropdown header is itself a link. If both are empty, the header is a
 * non-clickable label.
 */
export interface HerpNavGroup {
    _hid: string;
    navLabel?: string;
    website?: string;
    navPageRef?: string;
    navUrlTarget?: string;
    navItems?: HerpNavItem[];
    [key: string]: unknown;
}

/**
 * Raw shape of a `navigation` entity instance.
 * Field keys mirror the hERP entity (navName / navItems) so we don't fight the
 * UI which keeps regenerating them from the field names.
 */
export interface HerpNavigation {
    _hid: string;
    navName?: string;
    website?: string;
    navItems?: HerpNavItem[];
    [key: string]: unknown;
}

/**
 * Resolved navItem ready for the frontend.
 *
 * - Leaf:                 { label, href }
 * - Group without target: { label, children }
 * - Group with target:    { label, href, children }
 */
export type ProxyNavItem =
    | { label: string; href: string }
    | { label: string; children: ProxyNavItem[]; href?: string };

export interface ProxyNavPayload {
    name: string;
    items: ProxyNavItem[];
}

export interface WebsiteServiceConfig {
    /** URL of the herp-website-proxy this service should push to. */
    proxyUrl: string;
    /** Bundle name in hERP that holds site/page entities. */
    websiteBundle: string;
}
