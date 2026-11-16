import { useCallback, useState } from "react";
import Axios from "axios";
import Config from "../../../../../Config";
import { messageOf } from "../../shared/appErrors";

/**
 * @file The uninstall run of the lifecycle card: the POST that uninstalls the app and the state
 * of the window that shows its progress.
 */

export default function useUninstallRun(appId: string, onChanged: () => void): {
    /** Whether the progress window is open. */
    open: boolean;
    /** True while the uninstall POST is on its way. */
    running: boolean;
    /** True after the uninstall went through. */
    done: boolean;
    /** Why the uninstall failed. */
    error?: string;
    /** The time the uninstall started. The progress shows only a run started after it. */
    runSince?: number;
    start: () => Promise<void>;
    close: () => void;
} {
    const [open, setOpen] = useState(false);
    const [running, setRunning] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState<string>();
    const [runSince, setRunSince] = useState<number>();

    const start = useCallback(async () => {
        setOpen(true);
        setRunning(true);
        setDone(false);
        setError(undefined);
        setRunSince(Date.now());
        try {
            await Axios.post(`${Config.backend_uri}/apps/${appId}/uninstall`);
            setDone(true);
            onChanged();
        } catch (e) {
            setError(messageOf(e, "Uninstall failed"));
            // A request that is refused before the run starts has no run newer than `runSince`,
            // and the progress would wait for one forever. So `runSince` is cleared, and the
            // alert shows the reason.
            setRunSince(undefined);
        } finally {
            setRunning(false);
        }
    }, [appId, onChanged]);

    // Closing clears `runSince` too. Install, update and uninstall share one run document per
    // app. With an old `runSince` the run of a later install would show here as this uninstall.
    const close = useCallback(() => {
        setOpen(false);
        setRunSince(undefined);
        setError(undefined);
    }, []);

    return { open, running, done, error, runSince, start, close };
}
