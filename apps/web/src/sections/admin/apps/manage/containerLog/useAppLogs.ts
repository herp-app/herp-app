import type { IAppLogLine, IListResponse } from "herp-types";
import type { QuietRequestConfig } from "../../../../../utils/quietStatuses";
import { useCallback, useEffect, useRef, useState } from "react";
import Axios from "axios";
import Config from "../../../../../Config";
import { APP_LOG_POLL_INTERVAL, lastLogTime, mergeLogLines } from "./appLogs";

/**
 * @file Reads the container log of an app for the log tab (`GET /apps/:id/logs`). It reads the last
 * `tail` lines when it starts and whenever the tail changes, and again on `reload`. `loading` is on
 * while such a full read runs. While `live` is on it asks every 3 seconds for the lines since the
 * last one and adds only the newer ones. An answer that comes after a newer read started is
 * dropped. A refusal (400, 403, 503) stays out of the system-log bar, the tab shows it from
 * `failure` (see serverErrorMessage).
 */

/** The answers the tab shows itself: no container, no App logs, a log that cannot be read. */
const QUIET_STATUSES = [400, 403, 503];

export default function useAppLogs(appId: string, tail: number, live: boolean): {
    lines: Array<IAppLogLine>;
    /** Why the last read failed, until a read works again. */
    failure?: unknown;
    /** True while a full read runs (not a live poll), from the start until its answer lands. */
    loading: boolean;
    reload: () => void;
} {
    const [lines, setLines] = useState<Array<IAppLogLine>>([]);
    const [failure, setFailure] = useState<unknown>();
    const [loading, setLoading] = useState(true);
    /** The lines as the last answer left them, for the since time of the next poll. */
    const linesRef = useRef<Array<IAppLogLine>>([]);
    /** Counts the full reads, so an older answer cannot overwrite a newer one. */
    const generation = useRef(0);

    const fetchLines = useCallback(async (since?: string): Promise<Array<IAppLogLine>> => {
        const request: QuietRequestConfig = {
            params: since === undefined ? { tail } : { tail, since },
            quietStatuses: QUIET_STATUSES,
        };
        const response = await Axios.get<IListResponse<IAppLogLine>>(`${Config.backend_uri}/apps/${appId}/logs`, request);
        return response.data.data;
    }, [appId, tail]);

    const show = useCallback((next: Array<IAppLogLine>) => {
        linesRef.current = next;
        setLines(next);
        setFailure(undefined);
    }, []);

    const reload = useCallback(async () => {
        generation.current += 1;
        const mine = generation.current;
        setLoading(true);
        try {
            const read = await fetchLines();
            if (mine === generation.current) {
                show(read);
            }
        } catch (e) {
            if (mine === generation.current) {
                setFailure(e);
            }
        } finally {
            // Only the newest read ends the loading. An older answer that comes late leaves it on.
            if (mine === generation.current) {
                setLoading(false);
            }
        }
    }, [fetchLines, show]);

    const poll = useCallback(async () => {
        const mine = generation.current;
        try {
            const read = await fetchLines(lastLogTime(linesRef.current));
            if (mine === generation.current) {
                show(mergeLogLines(linesRef.current, read, tail));
            }
        } catch (e) {
            if (mine === generation.current) {
                setFailure(e);
            }
        }
    }, [fetchLines, show, tail]);

    useEffect(() => {
        reload();
    }, [reload]);

    useEffect(() => {
        if (!live) {
            return undefined;
        }
        const timer = setInterval(() => { poll(); }, APP_LOG_POLL_INTERVAL);
        return () => clearInterval(timer);
    }, [live, poll]);

    const reloadNow = useCallback(() => { reload(); }, [reload]);

    return { lines, failure, loading, reload: reloadNow };
}
