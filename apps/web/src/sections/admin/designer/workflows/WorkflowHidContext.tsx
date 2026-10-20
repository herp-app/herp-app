import React, { createContext, useContext, useMemo } from 'react';

/**
 * @file The edited workflow's saved identity for widgets deep in the designer sidebar: the
 * effective hid (routed contentId, or the hid a first save created) and whether the designer
 * holds unsaved changes. The scan trigger's QR code builder reads it, because a printed code must
 * name the SAVED workflow and its SAVED trigger key.
 */

export interface IWorkflowHidContextValue {
    /** The saved workflow's hid; undefined while a new workflow was never saved. */
    hid?: string;
    /** Whether the designer holds changes that are not saved yet. */
    unsaved: boolean;
}

/** Outside the designer: nothing saved to name. */
const NO_WORKFLOW: IWorkflowHidContextValue = Object.freeze({ unsaved: false });

const WorkflowHidContext = createContext<IWorkflowHidContextValue>(NO_WORKFLOW);

export function WorkflowHidProvider(props: { hid: string | undefined; unsaved: boolean; children: React.ReactNode }) {
    const { hid, unsaved, children } = props;
    const value = useMemo<IWorkflowHidContextValue>(
        () => (hid !== undefined ? { hid, unsaved } : { unsaved }),
        [hid, unsaved],
    );
    return <WorkflowHidContext.Provider value={value}>{children}</WorkflowHidContext.Provider>;
}

/** The edited workflow's saved hid and unsaved-changes flag. */
export function useWorkflowHid(): IWorkflowHidContextValue {
    return useContext(WorkflowHidContext);
}
