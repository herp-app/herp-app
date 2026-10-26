import { parseContentType } from "herp-types";

/**
 * @file `getFetchPathById`: the REST list path of a reference type (`Entity` → `/entities`,
 * `Content__<bundle>__<entity>` → `/content/<bundle>/<entity>`).
 */
export default function getFetchPathById(id: string): string {

    if (id.startsWith("Entity")) {
        return `/entities`;
    }
    if (id.startsWith("Bundle")) {
        return `/bundles`;
    }
    if (id.startsWith("View")) {
        return `/views`;
    }
    if (id.startsWith("Form")) {
        return `/forms`;
    }
    if (id.startsWith("AssetType")) {
        return `/asset-types`;
    }

    if (id.startsWith("Content__")) {
        const ref = parseContentType(id);
        return ref ? `/content/${ref.bundle}/${ref.entity}` : id.toLowerCase() + "s";
    }

    return "/" + id.toLowerCase() + "s"; // auto add plural
}