import type { IBundle, IListResponse } from "herp-types";
import type { BundleNameLookup } from "./bundleDirectory";
import { useCallback, useMemo } from "react";
import { getHid } from "herp-types";
import useConfiguration from "./useConfiguration";
import { QUIET_FORBIDDEN, holdsQuietAnswer } from "./quietStatuses";
import { BUNDLE_LIST_PATH, bundleNameOf, bundleNamesByHid, isBundleHid, unwrapList } from "./bundleDirectory";

/**
 * @file `useBundleDirectory`: the bundle list (`/bundles`) as a lookup from a bundle hid to its
 * name. It is a plain react-query read. The login prefetches the list, a bundle event refetches it
 * (the `liveRefresh` of the bundle row in CONFIG_TYPES) and a logout clears it with the cache.
 *
 * Reading the list needs the Bundle:read right. A 403 is quiet and makes the directory ready
 * without names. `nameOf` then hands the bundle hid back, so content paths keep working over REST
 * (the api accepts a hid), only without the name-based live refresh.
 */

export interface IBundleDirectory {
    /** True once the list is there or the api refused it with a 403. Before that a Bundle hid has no name. */
    ready: boolean;
    /**
     * The bundle name for content paths. Before `ready` it knows only names and populated bundles.
     * Once ready it hands a Bundle hid back when it has no name for it: after a 403, or for a hid
     * the list does not hold (a bundle the role may not read). Use it with `contentPathOf`.
     */
    nameOf: BundleNameLookup;
    /** The bundle name, never a hid. Use it with `entityContentTypeOf` and wherever a hid would be wrong. */
    strictNameOf: BundleNameLookup;
}

/** The lookup table before the list is there. Frozen, so it is no shared mutable state. */
const NO_NAMES: Readonly<Record<string, string>> = Object.freeze({});

/** The bundle list as a hid-to-name lookup, see `IBundleDirectory`. The callbacks are stable. */
export default function useBundleDirectory(): IBundleDirectory {
    const { data, status, error } = useConfiguration<IBundle[] | IListResponse<IBundle>>(BUNDLE_LIST_PATH, QUIET_FORBIDDEN);
    const namesByHid = useMemo(() => (data === undefined ? undefined : bundleNamesByHid(unwrapList(data))), [data]);
    // A list that was there stays in use, also when a later refetch fails.
    const forbidden = namesByHid === undefined && holdsQuietAnswer({ status, error }, QUIET_FORBIDDEN.meta.quietStatuses);
    const ready = namesByHid !== undefined || forbidden;

    const strictNameOf = useCallback<BundleNameLookup>(
        (bundle) => bundleNameOf(bundle, namesByHid ?? NO_NAMES),
        [namesByHid],
    );

    const nameOf = useCallback<BundleNameLookup>((bundle) => {
        const name = strictNameOf(bundle);
        if (name !== undefined || !ready) return name;
        const hid = getHid(bundle);
        return isBundleHid(hid) ? hid : undefined;
    }, [strictNameOf, ready]);

    return useMemo(() => ({ ready, nameOf, strictNameOf }), [ready, nameOf, strictNameOf]);
}
