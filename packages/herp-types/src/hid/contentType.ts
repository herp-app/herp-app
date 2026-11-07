import { TYPE_SEPARATOR, typeOfHidOrType } from "./hid.js";

/**
 * @file Content types: every record of an entity is a `Content__<bundle>__<entity>` and its hid is
 * `Content__<bundle>__<entity>.<24 hex>`. Builds a content type from bundle and entity name and
 * reads both back out of a content type or a content hid.
 */

/** The first segment of every content type. */
export const CONTENT_TYPE_ROOT = "Content";

/** The separator between the segments of a content type: the generic `TYPE_SEPARATOR` of every type. */
export const CONTENT_TYPE_SEPARATOR = TYPE_SEPARATOR;

/** Bundle and entity name of a content type. */
export interface IContentTypeRef {
    bundle: string;
    entity: string;
}

/** The content type of an entity: `contentTypeOf("crm", "customers")` → `"Content__crm__customers"`. */
export function contentTypeOf(bundle: string, entity: string): string {
    return `${CONTENT_TYPE_ROOT}${CONTENT_TYPE_SEPARATOR}${bundle}${CONTENT_TYPE_SEPARATOR}${entity}`;
}

/**
 * Bundle and entity name of a content type (`Content__<bundle>__<entity>`). The bundle is the
 * second segment, the entity everything after it (an entity name containing `__` stays whole).
 * Undefined for anything that is not a content type: another type (`Field__string`, `User`), the
 * bare root (`Content`) or a bundle wildcard (`Content__<bundle>`).
 */
export function parseContentType(type: string): IContentTypeRef | undefined {
    const parts = type.split(CONTENT_TYPE_SEPARATOR);
    if (parts[0] !== CONTENT_TYPE_ROOT || parts.length < 3) return undefined;
    return { bundle: parts[1], entity: parts.slice(2).join(CONTENT_TYPE_SEPARATOR) };
}

/**
 * Bundle and entity name of a content hid (`Content__<bundle>__<entity>.<id>`). A value without an
 * id part is read as a bare content type (see `typeOfHidOrType`). Undefined for anything else.
 */
export function parseContentHid(hid: string): IContentTypeRef | undefined {
    return parseContentType(typeOfHidOrType(hid));
}
