import type { IAppReviewData } from "herp-types";
import type { ErrorResponse } from "../../../../utils/queryErrorNotification";
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDataContextHid } from "../../../../app/dataContext/DataContext";
import { retryUnlessQuiet } from "../../../../utils/quietStatuses";
import { reviewQueryKey } from "./appFeatures";

/**
 * @file `useAppReview`: the review read of the install, update and activation wizards and of the
 * Features tab. Each choice of features is its own read, under the key of `reviewQueryKey`, so a
 * removal by the path drops every choice. The read keeps the last good answer on screen while the
 * answer of a new choice loads or is refused, and says whether that answer belongs to the current
 * choice. A choice already answered is shown again without a request. A refused choice is asked
 * again when the choice comes back, because its failure leaves no answer in the cache, and when the
 * caller asks for it (`askAgain`), for example when the operator enters the review step again. The
 * caller names the refusals it expects: they are asked once and stay out of the system-log bar.
 */

/** How long a review stays in the cache, as a config read. */
const REVIEW_CACHE_TIME = 1000 * 60 * 60 * 5;

/** The options of a review read. */
export interface IAppReviewOptions {
    /** Whether the review is read. Turned off, the hook forgets what it showed. */
    enabled: boolean;
    /** The statuses of an expected refusal, such as 400 for a choice the app cannot deliver. */
    quietStatuses: ReadonlyArray<number>;
}

/** The state of a review read. */
export interface IAppReview {
    /**
     * The newest answer of this path that belonged to the choice it was asked for. It stays while
     * the answer of a new choice loads or is refused. Undefined before the first answer, and while
     * the read is turned off.
     */
    shown?: IAppReviewData;
    /** Whether `shown` answers the current choice and no read is on its way. Only then may a run start. */
    current: boolean;
    /** Whether a read is on its way. */
    loading: boolean;
    /** Why the read of the current choice failed. Its message is the server's reason. */
    error?: ErrorResponse;
    /** Reads the current choice again, for a read that failed: the app may answer now. */
    askAgain: () => void;
}

/** The last good answer, with the path it answered. */
interface IKeptAnswer {
    path: string;
    review: IAppReviewData;
}

/**
 * Reads the review at `path` for a choice of features: undefined asks without a choice, [] asks for
 * the explicit choice of none.
 */
export default function useAppReview(path: string, choice: ReadonlyArray<string> | undefined, options: IAppReviewOptions): IAppReview {
    const { enabled, quietStatuses } = options;
    const contextId = useDataContextHid();
    // A refusal the caller expects comes back the same when asked again. The status decides it,
    // also for an error that does not carry the config of its request.
    const retry = (failureCount: number, error: ErrorResponse): boolean =>
        !quietStatuses.includes(error.response?.status ?? 0) && retryUnlessQuiet(failureCount, error);
    const query = useQuery<IAppReviewData, ErrorResponse>(reviewQueryKey(path, choice), {
        enabled,
        cacheTime: REVIEW_CACHE_TIME,
        // An answer holds until a removal or an invalidation. A run plans its choice anew anyway.
        staleTime: Infinity,
        keepPreviousData: true,
        refetchOnWindowFocus: false,
        retry,
        meta: {
            quietStatuses: [...quietStatuses],
            headers: {
                "HerpContextId": contextId,
            },
        },
    });

    // The answer of the current choice. The data of an earlier choice, which react-query keeps
    // while the new one loads, does not count.
    const fresh = enabled && query.isSuccess && !query.isPreviousData ? query.data : undefined;

    // The last good answer is kept in state, because a refused choice leaves no data, and the
    // wizards keep their switches from it. It is updated during the render, so it never lags one
    // render behind the answer.
    const [kept, setKept] = useState<IKeptAnswer>();
    if (fresh !== undefined && (kept?.review !== fresh || kept.path !== path)) {
        setKept({ path, review: fresh });
    }
    if (!enabled && kept !== undefined) {
        setKept(undefined);
    }

    const shown = fresh ?? (enabled && kept?.path === path ? kept.review : undefined);
    // The refetch of react-query is bound to its observer, so this callback stays the same.
    const { refetch } = query;
    const askAgain = useCallback(() => {
        void refetch();
    }, [refetch]);
    return {
        shown,
        current: fresh !== undefined && !query.isFetching,
        loading: enabled && query.isFetching,
        ...(enabled && query.isError ? { error: query.error } : {}),
        askAgain,
    };
}
