import type { IBundle, IListResponse } from "herp-types";
import { contentTypeOf, getHid, hidType } from "herp-types";

/**
 * @file The bundle directory: pure helpers that turn the bundle of an entity into the bundle name.
 * Configs keep an entity's bundle as a hid, but content is addressed by the bundle name everywhere
 * (content hids, content types, content events, record query keys). So every content path and
 * content type the web builds goes through `contentPathOf` or `entityContentTypeOf`.
 *
 * The bundle list comes from `BUNDLE_LIST_PATH`. Components read it with `useBundleDirectory`,
 * which also decides when a lookup may fall back to the hid.
 */

/** The list path of all bundles, also the react-query key the login prefetches. */
export const BUNDLE_LIST_PATH = "/bundles";

/**
 * Looks up the bundle name of an entity's `bundle` (a Bundle hid, a populated bundle or a name).
 * Undefined while the name is not known.
 */
export type BundleNameLookup = (bundle: unknown) => string | undefined;

/** The part of an entity a content path or a content type is built from. */
export type BundleEntityRef = { readonly bundle?: unknown; readonly name?: unknown };

/** `/entities` and `/bundles` answer a raw array or an `IListResponse` envelope. This gives the array. */
export function unwrapList<T>(response: T[] | IListResponse<T> | null | undefined): T[] {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    return response.data ?? [];
}

/** Bundle hid → bundle name, the segment a content type carries. */
export function bundleNamesByHid(bundles: ReadonlyArray<IBundle>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const bundle of bundles) out[String(bundle._hid)] = bundle.name;
    return out;
}

/** Whether `value` is a Bundle hid. Only the type before the dot counts, as in the api. */
export function isBundleHid(value: unknown): value is string {
    return typeof value === "string" && hidType(value) === "Bundle";
}

/** A bundle name: a non-empty string without a dot. A dot only shows up in a hid. */
function isBundleName(value: unknown): value is string {
    return typeof value === "string" && value !== "" && !value.includes(".");
}

/** The name the list holds for a Bundle hid. Keys of the object prototype are not names. */
function lookUp(hid: string, namesByHid: Readonly<Record<string, string>>): string | undefined {
    if (!Object.prototype.hasOwnProperty.call(namesByHid, hid)) return undefined;
    const name = namesByHid[hid];
    return isBundleName(name) ? name : undefined;
}

/**
 * The bundle name of an entity's `bundle`, strict.
 * - A populated bundle gives its name. Without a name its hid is looked up.
 * - A Bundle hid is looked up in `namesByHid`.
 * - Any other string without a dot is already a name.
 * - An unknown Bundle hid, any other hid and anything else give undefined. A hid never stands in
 *   for a name here.
 */
export function bundleNameOf(bundle: unknown, namesByHid: Readonly<Record<string, string>>): string | undefined {
    if (bundle && typeof bundle === "object") {
        const name = (bundle as { name?: unknown }).name;
        if (isBundleName(name)) return name;
        const hid = getHid(bundle);
        return isBundleHid(hid) ? lookUp(hid, namesByHid) : undefined;
    }
    if (isBundleHid(bundle)) return lookUp(bundle, namesByHid);
    return isBundleName(bundle) ? bundle : undefined;
}

/**
 * The content path of an entity's records: `content/<bundle name>/<entity name>`, without a
 * leading slash. It is empty while `nameOf` does not know the bundle name yet, so a caller sends
 * no request until the path is final. It carries the bundle hid only when `nameOf` hands the hid
 * back (the `nameOf` of `useBundleDirectory` does that after a 403). The api accepts both.
 */
export function contentPathOf(entity: BundleEntityRef | null | undefined, nameOf: BundleNameLookup): string {
    const entityName = entity?.name;
    if (typeof entityName !== "string" || entityName === "") return "";
    const bundleName = nameOf(entity?.bundle);
    return bundleName ? `content/${bundleName}/${entityName}` : "";
}

/**
 * The content type of an entity (`Content__<bundle name>__<entity name>`). Undefined while the
 * bundle name is not known. It is strict: a lookup that hands a hid back still gives undefined,
 * because no record carries a type with a bundle hid in it.
 */
export function entityContentTypeOf(entity: BundleEntityRef | null | undefined, nameOf: BundleNameLookup): string | undefined {
    const entityName = entity?.name;
    if (typeof entityName !== "string" || entityName === "") return undefined;
    const bundleName = nameOf(entity?.bundle);
    return isBundleName(bundleName) ? contentTypeOf(bundleName, entityName) : undefined;
}
