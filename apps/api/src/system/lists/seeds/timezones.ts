import type { IList } from "herp-types";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** IANA timezone seed, from the runtime's Intl data. */
export default function timezones(): IList {
    return {
        type: "list",
        bundle: BUNDLE,
        name: "timezones",
        label: "Timezones",
        items: Intl.supportedValuesOf("timeZone").map((zone) => ({ key: zone, label: zone })),
    };
}
