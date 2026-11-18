import type { IFieldWidgetTypeRecord, IListResponse } from "herp-types";
import { useMemo } from "react";
import useConfiguration from "../../utils/useConfiguration";
import { getHid } from "../../utils/helper";

/**
 * @file The widget types that draw their own empty state (`ownEmptyState` in the registry): one
 * cached `/fieldWidgets/types` query, made only while a layout hides empty fields, so a placement
 * rendered by such a type is never hidden as empty.
 */

const OWN_EMPTY_STATE_PATH = `/fieldWidgets/types?filter=${encodeURIComponent(JSON.stringify({ ownEmptyState: true }))}`;

/**
 * The hids of the widget types with an own empty state, or `undefined` while they load (or when
 * `enabled` is false — no fetch then). Callers treat `undefined` as "unknown" and fail open.
 */
export default function useOwnEmptyStateWidgetTypes(enabled: boolean): ReadonlySet<string> | undefined {
    const { data } = useConfiguration<IListResponse<Partial<IFieldWidgetTypeRecord>>>(enabled ? OWN_EMPTY_STATE_PATH : undefined);
    const list = enabled ? data?.data : undefined;
    return useMemo(
        () => (list ? new Set(list.map((type) => (type._hid ? getHid(type._hid) : "")).filter(Boolean)) : undefined),
        [list],
    );
}
