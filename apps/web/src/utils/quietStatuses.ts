import type { AxiosRequestConfig } from "axios";
import type { QueryState } from "@tanstack/react-query";

/**
 * @file Quiet statuses: response statuses a request declares an expected answer rather than a fault.
 * A query names them in its `meta` (see `QUIET_FORBIDDEN`); the default query function hands them on
 * to its request, the system-log interceptor leaves such an answer out of the bar, the query does
 * not retry it, and while the cache holds it a new mount does not ask again (`holdsQuietAnswer`).
 * Every other answer keeps the generic error handling.
 *
 * Who decides: react-query runs one fetch per query key with the options (`meta`, `retry`) of the
 * observer that starts it, and every observer of that key shares the answer — so whether a request
 * is quiet and retried is decided per fetch, by its starter, exactly like the context header in
 * `meta`. Whether a mount asks again is decided per observer: only one that names the cached
 * failure's status quiet holds back, one that does not refetches (and gets its 403 reported). A quiet
 * and a loud reader of one path mounting during the same fetch share its handling; structure paths
 * are read loudly only by designers and configuration widgets (field selector, filter chips), which
 * a user without rights on the entity does not work with, so this is documented, not worked around.
 */

/** A request config that may name its quiet statuses. */
export type QuietRequestConfig = AxiosRequestConfig & { quietStatuses?: number[] };

/** The quiet statuses a query names in its `meta`; undefined when it names none. */
export function quietStatusesOf(meta: Record<string, unknown> | undefined): number[] | undefined {
    const statuses = meta?.quietStatuses;
    if (!Array.isArray(statuses)) return undefined;
    return statuses.filter((status): status is number => typeof status === "number");
}

/** Whether `error` is an answer its request declared quiet. */
export function isQuietError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    const { config, response } = error as { config?: { quietStatuses?: unknown }; response?: { status?: unknown } };
    const statuses = config?.quietStatuses;
    const status = response?.status;
    return Array.isArray(statuses) && typeof status === "number" && statuses.includes(status);
}

/**
 * Whether a query's cached state is a failure with one of `statuses` (an observer's quiet statuses).
 * An observer naming those statuses does not fetch such a query again on mount — the answer would be
 * the same (see `useConfiguration`). Any other failure is refetched on mount as usual.
 *
 * The hold lasts as long as the cache keeps that failure: a refetch (an invalidation refetches the
 * queries on screen at once), a reset, a removal or the cache dropping the query ends it. An
 * invalidation while nothing shows the query does not: react-query keeps `isInvalidated` set after a
 * refetch that failed again, so honouring the flag would bring back a request per mount after the
 * first invalidation (the mobile app invalidates everything on resume).
 */
export function holdsQuietAnswer(
    state: Pick<QueryState<unknown, unknown>, "status" | "error"> | undefined,
    statuses: number[] | undefined,
): boolean {
    if (!state || state.status !== "error" || !statuses?.length) return false;
    const status = (state.error as { response?: { status?: unknown } } | null | undefined)?.response?.status;
    return typeof status === "number" && statuses.includes(status);
}

/** react-query's default of three retries, except for an answer the request declared quiet: asking
 *  again only gets the same answer. */
export function retryUnlessQuiet(failureCount: number, error: unknown): boolean {
    return failureCount < 3 && !isQuietError(error);
}

/**
 * Query options of a structure read a widget makes on the side: the entity behind a reference (its
 * label, its fields), a timeline's config and target entity, a plug-in source, the entity of a record
 * shown in a modal. The api answers 403 when the user holds none of read, create or update on that
 * entity — an expected answer, so it stays out of the system-log bar and is not retried, and the
 * widget falls back to what it has (the field label, the raw value, nothing). Read through
 * `useConfiguration`, a cached 403 is not asked for again by every widget that mounts.
 */
export const QUIET_FORBIDDEN: { meta: { quietStatuses: number[] }; retry: (failureCount: number, error: unknown) => boolean } = {
    meta: { quietStatuses: [403] },
    retry: retryUnlessQuiet,
};
