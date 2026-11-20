import React, { createContext, useContext } from 'react';

/**
 * @file Ephemeral drag feedback of the workflow canvas: the loop container a dragged node would
 * land in, and whether that container refuses it (nesting limit, pausing nodes, triggers). The
 * designer computes it while dragging (resolveContainerDrop); the group nodes read it to mark the
 * drop target. Like the trace context it lives only for the canvas render — never in the
 * designer store or the history.
 */

export interface WorkflowDropFeedback {
    /** The container under the dragged node's center. */
    containerId: string;
    /** Set when the container refuses the node — the reason the hint shows. */
    refusal?: string;
}

const WorkflowDropFeedbackReactContext = createContext<WorkflowDropFeedback | undefined>(undefined);

export function WorkflowDropFeedbackProvider({ value, children }: { value: WorkflowDropFeedback | undefined; children: React.ReactNode }) {
    return <WorkflowDropFeedbackReactContext.Provider value={value}>{children}</WorkflowDropFeedbackReactContext.Provider>;
}

/** How a container is affected by the running drag: `accept` while the
 *  dragged node would land in it, `refuse` while it refuses the node,
 *  undefined otherwise. */
export function useWorkflowDropTarget(containerId: string): 'accept' | 'refuse' | undefined {
    const feedback = useContext(WorkflowDropFeedbackReactContext);
    if (feedback?.containerId !== containerId) return undefined;
    return feedback.refusal ? 'refuse' : 'accept';
}

/** Two feedback states describe the same canvas highlight. */
export function sameDropFeedback(a: WorkflowDropFeedback | undefined, b: WorkflowDropFeedback | undefined): boolean {
    return a?.containerId === b?.containerId && a?.refusal === b?.refusal;
}
