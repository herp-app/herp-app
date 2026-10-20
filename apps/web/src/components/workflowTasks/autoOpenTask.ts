import type { IWorkflowTaskWire } from "herp-types";
import { taskAutoOpens, workflowTaskOpenOn } from "herp-types";

/**
 * @file Pure decisions of the desktop task auto-open: which open task a browser tab opens on its
 * own after a task change, and the small list helpers of the per-tab bookkeeping. No React, no
 * Jotai — unit-tested in autoOpenTask.spec.
 */

/** The decision of {@link pickAutoOpenTask}: open the task now, or queue it behind the active
 *  dialog (an active dialog is never replaced). */
export interface IAutoOpenPick {
    task: IWorkflowTaskWire;
    queue: boolean;
}

/**
 * Picks the task this tab opens on its own, if any. Only `triggerDevice` tasks are picked here,
 * and only when their job was fired in this tab (`firedJobs`); `allDevices` tasks arrive through
 * the server's `open` event, `none` tasks never open on their own. Tasks that already opened
 * once (`alreadyOpened`) and the task shown in the active dialog are skipped. The first match in
 * list order wins; with another dialog active the pick is queued instead of opened.
 */
export function pickAutoOpenTask(
    tasks: ReadonlyArray<IWorkflowTaskWire>,
    firedJobs: ReadonlyArray<string>,
    alreadyOpened: ReadonlyArray<string>,
    activeTask: IWorkflowTaskWire | undefined,
): IAutoOpenPick | undefined {
    const activeHid = activeTask ? String(activeTask._hid) : undefined;
    const task = tasks.find((entry) => {
        const hid = String(entry._hid);
        if (hid === activeHid || alreadyOpened.includes(hid)) return false;
        if (entry.status !== undefined && entry.status !== "open") return false;
        const openOn = workflowTaskOpenOn(entry.openOn);
        if (openOn !== "triggerDevice") return false;
        return taskAutoOpens(openOn, firedJobs.includes(String(entry.jobId)));
    });
    return task ? { task, queue: Boolean(activeTask) } : undefined;
}

/** Appends `value` as the newest entry (moving an existing one) and keeps the last `limit`. */
export function appendCapped(list: ReadonlyArray<string>, value: string, limit: number): string[] {
    const next = [...list.filter((entry) => entry !== value), value];
    return next.length > limit ? next.slice(next.length - limit) : next;
}

/** Reads a stored id list tolerantly: non-empty strings only, the last `limit` kept. */
export function readIdList(raw: unknown, limit: number): string[] {
    if (!Array.isArray(raw)) return [];
    const ids = raw.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
    return ids.length > limit ? ids.slice(ids.length - limit) : ids;
}

/** Ids in `next` that are not in `prev` (in `next` order). */
export function addedIds(prev: ReadonlyArray<string>, next: ReadonlyArray<string>): string[] {
    return next.filter((entry) => !prev.includes(entry));
}
