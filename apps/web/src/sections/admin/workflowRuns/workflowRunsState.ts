import type { WorkflowJobStatus } from "herp-types";
import { atom } from "jotai";

/**
 * @file The status the run list is filtered by. Global, so the admin overview's workflow card can
 * open the run list already filtered (e.g. on failed runs) and the filter stays when an admin
 * comes back from a trace.
 */

/** The status the run list shows; undefined shows all runs. */
export const workflowRunsStatusAtom = atom<WorkflowJobStatus | undefined>(undefined);
workflowRunsStatusAtom.debugLabel = "WorkflowRuns:status";
