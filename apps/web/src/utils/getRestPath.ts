import { CONFIG_TYPES, parseContentType, typeFamilyOf, typeOfHidOrType } from "herp-types";

/**
 * @file `getRestPath` maps a type, or the type of a hid, to its REST list path. For a config type
 * this is the `restPath` of its CONFIG_TYPES row (`Entity` → `/entities`, `Field__string` →
 * `/fields`). For a content type it is the content path (`Content__<bundle>__<entity>` →
 * `/content/<bundle>/<entity>`).
 */

type RestPathRow = Extract<(typeof CONFIG_TYPES)[number], { restPath: string }>;

const REST_PATH_BY_PREFIX = new Map<string, string>(
    CONFIG_TYPES
        .filter((row): row is RestPathRow => "restPath" in row)
        .map((row): [string, string] => [row.prefix, row.restPath]),
);

/**
 * The path a type's documents are listed at, and fetched by hid below. Undefined for a type no
 * endpoint serves that way: one without a row, a row without a `restPath`, a content type without
 * an entity. A family member (`Field__string`) reads the row of its family.
 */
export default function getRestPath(id: string): string | undefined {
    const type = typeOfHidOrType(id);
    const contentRef = parseContentType(type);
    if (contentRef) {
        return `/content/${contentRef.bundle}/${contentRef.entity}`;
    }

    return REST_PATH_BY_PREFIX.get(typeFamilyOf(type) ?? type);
}
