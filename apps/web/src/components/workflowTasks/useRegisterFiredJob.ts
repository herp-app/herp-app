import React from "react";
import { useSetAtom } from "jotai";
import { registerFiredWorkflowJobAtom } from "./TaskInboxContext";

/**
 * @file `useRegisterFiredJob`: the one place a client reports "this client started workflow job
 * X", so a task of that job (`openOn: triggerDevice`) opens here on its own. The desktop default
 * remembers the job in the tab's fired-jobs list; an entry with another notion of "this device"
 * (the phone WebView forwards it to the shell) swaps the sink through {@link FiredJobSinkContext}.
 */

/** Receives the id of a job this client started. */
export type FiredJobSink = (jobId: string) => void;

/** Overrides where fired job ids go; undefined = the tab's fired-jobs list. */
export const FiredJobSinkContext = React.createContext<FiredJobSink | undefined>(undefined);

/** Returns a stable callback that registers a job id this client just started. */
export default function useRegisterFiredJob(): FiredJobSink {
    const sink = React.useContext(FiredJobSinkContext);
    const registerInTab = useSetAtom(registerFiredWorkflowJobAtom);
    return React.useCallback((jobId: string) => {
        if (!jobId) return;
        if (sink) sink(jobId);
        else registerInTab(jobId);
    }, [sink, registerInTab]);
}
