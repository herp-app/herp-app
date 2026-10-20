import type { IWorkflowTaskWire } from "herp-types";
import { atom } from "jotai";
import { atomWithLazy } from "jotai/utils";
import { FIRED_WORKFLOW_JOBS_SESSION_KEY } from "../../utils/session/userScopedStorage";
import { appendCapped, pickAutoOpenTask, readIdList } from "./autoOpenTask";

/**
 * @file Global inbox atoms of the desktop workflow tasks (Pattern S): the open task list, the task
 * shown in the fill-in dialog, the jobs this browser tab fired (so a task of such a job opens on
 * its own here, `openOn: triggerDevice`; per store, owned by one tab document), and the auto-open
 * bookkeeping (tasks waiting for the active dialog to close, tasks that already opened on their
 * own once).
 */

/** Open tasks of the current user's roles (inbox list + badge). */
export const workflowTasksAtom = atom<IWorkflowTaskWire[]>([]);
workflowTasksAtom.debugLabel = "WorkflowTasks:open";

/** Task currently shown in the fill-in dialog (undefined = closed). */
export const activeWorkflowTaskAtom = atom<IWorkflowTaskWire | undefined>(undefined);
activeWorkflowTaskAtom.debugLabel = "WorkflowTasks:active";

/** How many fired job ids a tab remembers (oldest drop out first). */
export const FIRED_WORKFLOW_JOBS_LIMIT = 20;

/** sessionStorage key of the fired-jobs list: per tab, survives a reload of the tab. */
export const FIRED_WORKFLOW_JOBS_STORAGE_KEY = FIRED_WORKFLOW_JOBS_SESSION_KEY;

/** Where a fired-jobs list persists. */
export interface IFiredJobsStorage {
    read(): string[];
    write(jobIds: string[]): void;
}

/** The stored value: the jobs and the document (tab) that owns them; `null` = released. */
interface IStoredFiredJobs {
    owner: string | null;
    jobs: string[];
}

function readStoredFiredJobs(raw: unknown): IStoredFiredJobs {
    // A plain array is the format before owners existed: treat it as released.
    if (Array.isArray(raw)) return { owner: null, jobs: readIdList(raw, FIRED_WORKFLOW_JOBS_LIMIT) };
    if (typeof raw !== "object" || raw === null) return { owner: null, jobs: [] };
    const record = raw as Record<string, unknown>;
    return {
        owner: typeof record.owner === "string" && record.owner.length > 0 ? record.owner : null,
        jobs: readIdList(record.jobs, FIRED_WORKFLOW_JOBS_LIMIT),
    };
}

function newDocumentId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * The tab's sessionStorage as fired-jobs storage. Every access is guarded: in a private window,
 * with blocked site data or a full quota the list lives in memory only (it is a convenience —
 * the task always also waits in the inbox). Stored values are read tolerantly.
 *
 * A duplicated tab, or a tab opened with `window.open` without `noopener`, starts with a COPY of
 * the sessionStorage — it must not take over the original tab's jobs, or both tabs would open the
 * same task. So the stored list names the document that owns it: this document claims it on read
 * and write, releases it on `pagehide` (a reload, a navigation away) and claims it again on a
 * `pageshow` from the back/forward cache. A document that finds the list owned by another,
 * still-live document is a copy and starts empty. A tab that went away without `pagehide`
 * (crash) leaves an owned list behind, which the restored tab then drops — it only loses the
 * convenience, never opens a foreign task. `pageEvents` is the window (a separate target in tests).
 */
export function sessionFiredJobsStorage(
    key: string = FIRED_WORKFLOW_JOBS_STORAGE_KEY,
    pageEvents: Pick<EventTarget, "addEventListener"> = window,
): IFiredJobsStorage {
    const documentId = newDocumentId();
    const load = (): IStoredFiredJobs | undefined => {
        try {
            const raw = window.sessionStorage.getItem(key);
            return raw === null ? undefined : readStoredFiredJobs(JSON.parse(raw));
        } catch {
            return undefined;
        }
    };
    const save = (owner: string | null, jobs: string[]) => {
        try {
            window.sessionStorage.setItem(key, JSON.stringify({ owner, jobs } satisfies IStoredFiredJobs));
        } catch {
            /* storage unavailable: the in-memory list still applies */
        }
    };
    pageEvents.addEventListener("pagehide", () => {
        const stored = load();
        if (stored?.owner === documentId) save(null, stored.jobs);
    });
    pageEvents.addEventListener("pageshow", (event) => {
        if (!(event as PageTransitionEvent).persisted) return;
        const stored = load();
        if (stored && stored.owner === null) save(documentId, stored.jobs);
    });
    return {
        read() {
            const stored = load();
            if (!stored) return [];
            if (stored.owner !== null && stored.owner !== documentId) {
                // A copy of a live tab's storage: start empty and own the copy from now on.
                save(documentId, []);
                return [];
            }
            if (stored.owner === null) save(documentId, stored.jobs);
            return stored.jobs;
        },
        write(jobIds) {
            save(documentId, jobIds);
        },
    };
}

/**
 * The fired-jobs atoms over a storage: `list` (read-only, newest last, at most
 * {@link FIRED_WORKFLOW_JOBS_LIMIT}); `register` adds a job id (an id already listed moves to
 * the newest end) and writes the list through; `reset` empties it (user switch).
 *
 * Each jotai store reads the storage when it first reads the list (`atomWithLazy`), not once at
 * module load: SessionScope swaps in a fresh store on every session reset, and that store must
 * start from the CURRENT list (an expired session keeps the user's jobs; a sign-out cleared the
 * storage). Within a store the in-memory value is authoritative — it is never re-read, so a
 * failing storage loses nothing while the store lives.
 */
export function createFiredJobsAtoms(storage: IFiredJobsStorage) {
    const baseAtom = atomWithLazy<string[]>(() => storage.read());
    const list = atom((get) => get(baseAtom));
    const register = atom(null, (get, set, jobId: string) => {
        if (!jobId) return;
        const next = appendCapped(get(baseAtom), jobId, FIRED_WORKFLOW_JOBS_LIMIT);
        set(baseAtom, next);
        storage.write(next);
    });
    const reset = atom(null, (_get, set) => {
        set(baseAtom, []);
        storage.write([]);
    });
    return { list, register, reset };
}

const firedJobs = createFiredJobsAtoms(sessionFiredJobsStorage());

/** Job ids this tab started (newest last). */
export const firedWorkflowJobsAtom = firedJobs.list;
firedWorkflowJobsAtom.debugLabel = "WorkflowTasks:firedJobs";

/** Remembers a job id this tab started — use it through useRegisterFiredJob. */
export const registerFiredWorkflowJobAtom = firedJobs.register;

/** Forgets the tab's fired jobs (another user signed in: their tasks must never auto-open). */
export const resetFiredWorkflowJobsAtom = firedJobs.reset;
resetFiredWorkflowJobsAtom.debugLabel = "WorkflowTasks:resetFiredJobs";

/** How many auto-opened task hids a tab remembers for the at-most-once rule. */
const AUTO_OPENED_LIMIT = 200;

/** Task hids that already opened on their own (or were queued to) — each task does so once. */
export const autoOpenedWorkflowTasksAtom = atom<string[]>([]);
autoOpenedWorkflowTasksAtom.debugLabel = "WorkflowTasks:autoOpened";

/** Task hids waiting to open on their own until the active dialog closes (oldest first). */
export const pendingAutoOpenWorkflowTasksAtom = atom<string[]>([]);
pendingAutoOpenWorkflowTasksAtom.debugLabel = "WorkflowTasks:pendingAutoOpen";

/**
 * Opens a task on its own, at most once per task: an active dialog of another task is never
 * replaced — the task queues and opens when that dialog closes. Returns whether the task was
 * taken (opened or queued).
 */
export const autoOpenWorkflowTaskAtom = atom(null, (get, set, task: IWorkflowTaskWire): boolean => {
    const hid = String(task._hid);
    if (get(autoOpenedWorkflowTasksAtom).includes(hid)) return false;
    set(autoOpenedWorkflowTasksAtom, appendCapped(get(autoOpenedWorkflowTasksAtom), hid, AUTO_OPENED_LIMIT));
    const active = get(activeWorkflowTaskAtom);
    if (active && String(active._hid) === hid) return true;
    if (active) {
        const pending = get(pendingAutoOpenWorkflowTasksAtom);
        if (!pending.includes(hid)) set(pendingAutoOpenWorkflowTasksAtom, [...pending, hid]);
        return true;
    }
    set(activeWorkflowTaskAtom, task);
    return true;
});

/** Which open tasks an auto-open pass considers: the task of a `create` signal, or the tasks of
 *  jobs registered after their `create` signals already arrived. */
export type AutoOpenScope = { taskHid: string } | { jobIds: ReadonlyArray<string> };

/**
 * Auto-opens every task in the scope that {@link pickAutoOpenTask} accepts, with the CURRENT
 * atom values (call it after a refresh resolved). A job scope may hold several such tasks (e.g.
 * parallel branches): the first opens, the rest queue behind it. Each taken task joins the
 * auto-opened list, so the loop takes every task at most once.
 */
export const autoOpenScopedWorkflowTasksAtom = atom(null, (get, set, scope: AutoOpenScope): void => {
    const tasks = get(workflowTasksAtom).filter((task) => ("taskHid" in scope
        ? String(task._hid) === scope.taskHid
        : scope.jobIds.includes(String(task.jobId))));
    for (let pass = 0; pass < tasks.length; pass++) {
        const pick = pickAutoOpenTask(tasks, get(firedWorkflowJobsAtom), get(autoOpenedWorkflowTasksAtom), get(activeWorkflowTaskAtom));
        if (!pick || !set(autoOpenWorkflowTaskAtom, pick.task)) return;
    }
});

/**
 * Opens the oldest queued task that is still open once no dialog is active; queued tasks that
 * meanwhile left the inbox (completed elsewhere) are dropped.
 */
export const openNextPendingWorkflowTaskAtom = atom(null, (get, set): void => {
    if (get(activeWorkflowTaskAtom)) return;
    const pending = get(pendingAutoOpenWorkflowTasksAtom);
    if (pending.length === 0) return;
    const tasks = get(workflowTasksAtom);
    let rest = pending;
    while (rest.length > 0) {
        const [hid, ...remaining] = rest;
        rest = remaining;
        const task = tasks.find((entry) => String(entry._hid) === hid);
        if (task) {
            set(activeWorkflowTaskAtom, task);
            break;
        }
    }
    set(pendingAutoOpenWorkflowTasksAtom, rest);
});
