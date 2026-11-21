import { useCallback, useEffect, useState } from "react";
import Axios from "axios";
import Config from "../../../../Config";
import { queryClient } from "../../../../utils/queryClient";
import { messageOf } from "../shared/appErrors";

/**
 * @file The check step the two update wizards share: the POST that looks for a new version, its
 * state, and the cached review that must be dropped when another version may wait.
 */

export default function useUpdateCheck({ open, checkPath, reviewPath, refetchPending, errorFallback }: {
    /** Whether the dialog of the wizard is open. */
    open: boolean;
    /** The path of the POST that looks for a new version. */
    checkPath: string;
    /** The path of the review GET, which is also its query key. */
    reviewPath: string;
    /** Reads the waiting version again. It must be stable, like the `refetch` of a query. */
    refetchPending: () => Promise<unknown>;
    /** The text for a failed check that has no message of its own. */
    errorFallback: string;
}): {
    checking: boolean;
    /** True after a check went through, until the reset. */
    checked: boolean;
    /** Why the last check failed, or what the wizard set itself. */
    error?: string;
    setError: (message: string | undefined) => void;
    check: () => Promise<void>;
    forgetReview: () => void;
    /** Forgets the check and the error, for when the dialog closes. */
    reset: () => void;
} {
    const [checking, setChecking] = useState(false);
    const [checked, setChecked] = useState(false);
    const [error, setError] = useState<string>();

    // The review is cached by its path and never goes stale on its own. So everything that
    // changes which version waits has to drop it. Otherwise the operator would see, and agree
    // to, what another version said.
    const forgetReview = useCallback(() => queryClient.removeQueries([reviewPath]), [reviewPath]);

    // The dialog always opens before a review, whichever way a version became pending. Dropping
    // the cache here also makes the review GET run again, so the server stores again what the
    // operator sees and the update POST can be checked against it.
    useEffect(() => {
        if (open) {
            forgetReview();
        }
    }, [open, forgetReview]);

    const check = useCallback(async () => {
        setError(undefined);
        setChecking(true);
        forgetReview();
        try {
            await Axios.post(`${Config.backend_uri}${checkPath}`);
            await refetchPending();
            setChecked(true);
        } catch (e) {
            setError(messageOf(e, errorFallback));
        } finally {
            setChecking(false);
        }
    }, [checkPath, refetchPending, errorFallback, forgetReview]);

    const reset = useCallback(() => {
        setError(undefined);
        setChecking(false);
        setChecked(false);
    }, []);

    return { checking, checked, error, setError, check, forgetReview, reset };
}
