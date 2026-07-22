import type { IWorkflowTaskWire } from "herp-types";
import { atom } from "jotai";

/** Open tasks of the current user's roles (inbox list + badge). */
export const workflowTasksAtom = atom<IWorkflowTaskWire[]>([]);
workflowTasksAtom.debugLabel = "WorkflowTasks:open";

/** Task currently shown in the fill-in dialog (undefined = closed). */
export const activeWorkflowTaskAtom = atom<IWorkflowTaskWire | undefined>(undefined);
activeWorkflowTaskAtom.debugLabel = "WorkflowTasks:active";
