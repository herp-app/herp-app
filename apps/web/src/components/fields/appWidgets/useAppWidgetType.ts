import type { IFieldWidgetTypeRecord } from "herp-types";
import useConfiguration from "../../../utils/useConfiguration";

/**
 * @file `useAppWidgetType`: the widget type record behind a hid the static registries do not
 * know, cached for the session — a miss only for a short while.
 */

/** How long a miss is trusted before a widget mounting on it asks again. */
const MISS_RECHECK_MS = 30_000;

/**
 * The widget type record behind a hid the static registries do not know — an app-provided type,
 * or a stale core hid. A found record is cached like every configuration (an app event refetches
 * it); a miss is asked again by a widget mounting after {@link MISS_RECHECK_MS}, because the
 * registry may have been rebuilt since — an app installed, a configuration reloaded, the api
 * restarted. Cached for the session, one miss left every widget of that type on its fallback
 * until the page was reloaded.
 */
export function useAppWidgetType(hid: string): { record: IFieldWidgetTypeRecord | undefined; loading: boolean } {
    const { data, isLoading, isError } = useConfiguration<IFieldWidgetTypeRecord | "">(`/fieldWidgets/types/${hid}`, {
        retry: false,
        refetchOnMount: (query) => query.state.data === ""
            ? (Date.now() - query.state.dataUpdatedAt > MISS_RECHECK_MS ? "always" : false)
            : true,
    });
    const record = data && typeof data === "object" && data._hid ? data : undefined;
    return { record, loading: isLoading && !isError };
}
