import { TYPE_SEPARATOR, typeOfHidOrType } from "herp-types";

/**
 * @file Small helpers of the connector. `getHidData` reads the bundle and the entity of a content
 * hid, so the content client can build its `/content/<bundle>/<entity>/<id>` paths.
 */

export function getHidData(hid: string) {
    const [, bundle, entity] = typeOfHidOrType(hid).split(TYPE_SEPARATOR);

    return {bundle, entity};
}
