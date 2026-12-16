import type { IMobileTrigger } from "herp-types";
import type { IScanTriggerCode, ScanCodeData } from "herp-core";
import { triggerKey } from "../home/homeModel";

/**
 * @file What starts a run on the phone, as pure data: a card's mobile trigger or a scanned herp
 * code's scan trigger, and the `POST /workflows/<hid>/trigger` request both make (path and body;
 * the scan payload goes as `data`, the server validates it against the trigger's schema). Used by
 * `useRun.startRun`.
 */

/** The external trigger sources the phone fires: a home card, or a scanned herp code. */
export type RunSource = "mobile" | "scan";

/** The `startingKey` of a run started by a scanned code: the scan button shows it starting. */
export const SCAN_STARTING_KEY = "scan";

/** One run start. */
export interface IRunStart {
    /** Workflow hid. */
    workflow: string;
    /** Key of the trigger node; absent for a workflow's only keyless mobile trigger. */
    trigger?: string;
    source: RunSource;
    /** Trigger payload (scan codes). */
    data?: ScanCodeData;
    /** The control that started the run (a card's key, the scan button), shown as starting. */
    startingKey?: string;
}

/** Body of the trigger request. */
export interface ITriggerRequestBody {
    source: RunSource;
    trigger?: string;
    data?: ScanCodeData;
}

/** A card tap. */
export function cardRunStart(trigger: Pick<IMobileTrigger, "workflow" | "trigger">): IRunStart {
    return {
        workflow: trigger.workflow,
        ...(trigger.trigger ? { trigger: trigger.trigger } : {}),
        source: "mobile",
        startingKey: triggerKey(trigger),
    };
}

/** A scanned herp code: its workflow, its scan trigger's key and its payload. */
export function scanRunStart(code: IScanTriggerCode): IRunStart {
    return {
        workflow: code.workflow,
        trigger: code.key,
        source: "scan",
        data: code.data,
        startingKey: SCAN_STARTING_KEY,
    };
}

/** Path of the trigger request (relative to the API base). */
export function triggerRequestPath(start: Pick<IRunStart, "workflow">): string {
    return `/workflows/${encodeURIComponent(start.workflow)}/trigger`;
}

/** Body of the trigger request; an empty payload is left out. */
export function triggerRequestBody(start: IRunStart): ITriggerRequestBody {
    const hasData = start.data !== undefined && Object.keys(start.data).length > 0;
    return {
        source: start.source,
        ...(start.trigger ? { trigger: start.trigger } : {}),
        ...(hasData ? { data: start.data } : {}),
    };
}
