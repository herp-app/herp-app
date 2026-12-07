import * as Haptics from "expo-haptics";
import type { IListResponse, IWorkflowTaskWire } from "herp-types";
import type { MobileScreen } from "herp-types/mobile";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLatest } from "../app/useLatest";
import { connectJobSocket } from "../jobs/jobSocket";
import { createJobWatcher, type IJobWatcher, type JobWatcherEvent } from "../jobs/jobWatcher";
import { SessionEndedError, type ISessionClient } from "../session/sessionClient";
import type { IServerEndpoints } from "../session/sessionStore";
import { FIRED_JOBS_CAPACITY, HANDLED_TASKS_CAPACITY, createIdRing } from "./idRing";
import { triggerRequestBody, triggerRequestPath, type IRunStart, type RunSource } from "./runStart";
import { taskCustomButtons, taskSubmitButton } from "./scannerTask";
import { openedTaskView, takeOverJob, taskPresentation, type OpenedTaskView } from "./taskPresentation";
import { taskCancelFailureText, taskCancelPath } from "./taskCancel";
import { parseTriggerResponse, triggerOutcomeMessage, triggerOutcomeStaleCards, type TriggerOutcome } from "./triggerOutcome";
import {
    EMPTY_STACK,
    clear,
    dropContinuing,
    dropHidden,
    findEntry,
    hasActivePage,
    markContinuing,
    navigate,
    pageShowsEarlierTask,
    pop,
    prewarm,
    reveal,
    showNative,
    visibleEntries,
    type IWebStack,
} from "./webStack";

/**
 * @file React hook driving one workflow run: posts the trigger of a card or a scanned herp code
 * (`startRun`, `runStart.ts`), watches the job via jobWatcher,
 * moves pages through the pure webStack and reports the result in the status strip. It remembers
 * the jobs this phone fired (cards and the pages' `jobFired`) and the tasks it already showed;
 * taskPresentation decides whether a reported task opens or waits in Open tasks, and whether it
 * opens as the page or natively (the code scanner, the camera or the document scanner, a native
 * webStack entry that submits through the same `onSubmitted` as a page and can hand over to the
 * task's page with `onShowForm`; it carries the task's custom buttons, `taskCustomButtons`, and
 * the camera and the document scanner also its standard submit button, `taskSubmitButton`).
 * A task opened from Open tasks takes its job over to this phone (`takeOverJob`), so the job's
 * next steps open here too. A task swiped away in Open tasks is cancelled with its run
 * (`cancelTask`, `taskCancel.ts`).
 */

/** Open tasks refresh this long after an unconfirmed start: the job may exist already. */
const UNCONFIRMED_REFRESH_MS = 2_000;

export type RunStatusTone = "success" | "error" | "neutral";

/** The status strip above the bottom bar. `id` changes with every new status. */
export interface IRunStatus {
    id: number;
    tone: RunStatusTone;
    text: string;
}

export interface IUseRunDeps {
    client: ISessionClient;
    endpoints: IServerEndpoints;
    /** Reload Open tasks. */
    refreshTasks: () => void;
    /** Reload the cards. */
    refreshTriggers: () => void;
}

export interface IRunPageHandlers {
    onSubmitted(key: string, taskHid: string, button: string): void;
    onNavigate(key: string, screen: MobileScreen): void;
    /** The page started a workflow job: it counts as fired here and its task opens over the page. */
    onJobFired(key: string, jobId: string): void;
    onClose(key: string): void;
    onUnexpectedNavigation(key: string): void;
    /** A native task view asks for its task's form page instead ("Type code"). */
    onShowForm(key: string): void;
}

export interface IRunApi {
    stack: IWebStack;
    /** The control whose start is under way (a card's key, the scan button): pressed state with spinner. */
    startingKey: string | undefined;
    /** A run is active: cards and Open tasks are blocked. */
    busy: boolean;
    status: IRunStatus | undefined;
    dismissStatus(): void;
    /** Starts a run (a card tap, a scanned herp code); ignored while a run is active. */
    startRun(start: IRunStart): void;
    /** Opens a task (a tap in Open tasks, or a task event — see mayOpenInSlot); it replaces the
     *  visible pages; ignored while a run is active. */
    openTask(task: IWorkflowTaskWire): void;
    /** Cancels a task the user swiped away in Open tasks, and with it its workflow run (only for a
     *  task its workflow marks cancellable); ignored while a run is active. */
    cancelTask(task: IWorkflowTaskWire): void;
    /** The job was fired on this phone (a card's trigger or a page's `jobFired`). */
    isJobFiredHere(jobId: string): boolean;
    /** The task was already shown here (watcher, task event or tap). */
    isTaskHandled(taskHid: string): boolean;
    page: IRunPageHandlers;
    /** App in the background: the watcher's socket closes. */
    suspend(): void;
    /** Foreground again: the watcher reconnects; its `document-init` carries the current state. */
    resume(): void;
    /** Drops a prewarmed page (after a tenant switch: it was booted for the old tenant). */
    dropPrewarmed(): void;
    /**
     * A run is active or a page is open right now (synchronous, unlike `busy` and `stack`, which
     * follow with the next render).
     */
    isActive(): boolean;
    /** A run follows a job right now (synchronous); pages alone do not count. */
    isRunActive(): boolean;
}

interface IActiveRun {
    id: number;
    watcher: IJobWatcher | undefined;
    /** The job the watcher follows. */
    jobId: string | undefined;
    /**
     * The run follows a job a page fired (`jobFired`): the pages on screen belong to the user, not
     * to this run. Its first task opens over them instead of waiting for a submit, and the run
     * ending without a task leaves them open. Cleared once a task of the run is shown.
     */
    firedFromPage: boolean;
    /**
     * A task the watcher reported while the user still worked in a page. The watcher reports a
     * task only once, so it is kept here and revealed when that page submits.
     */
    deferredTask: IWorkflowTaskWire | undefined;
    /** The task of the run's job last shown on screen (page or native view). */
    taskHid: string | undefined;
}

async function readBody(response: Response): Promise<unknown> {
    try {
        const text = await response.text();
        return text.length > 0 ? JSON.parse(text) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * One workflow run at a time. A card tap or a scanned herp code prewarms a hidden `/mobile.html`
 * page while the trigger POST and the job watcher run. The watcher's `task` reveals that page.
 * `submitted` keeps it under "Continuing…" while the next page prewarms, and the outcome pops
 * back to home.
 */
export function useRun({ client, endpoints, refreshTasks, refreshTriggers }: IUseRunDeps): IRunApi {
    const [stack, setStack] = useState<IWebStack>(EMPTY_STACK);
    const stackRef = useRef<IWebStack>(EMPTY_STACK);
    const [startingKey, setStartingKey] = useState<string | undefined>(undefined);
    const [running, setRunning] = useState(false);
    const [status, setStatus] = useState<IRunStatus | undefined>(undefined);
    const runRef = useRef<IActiveRun | undefined>(undefined);
    const runSeq = useRef(0);
    const statusSeq = useRef(0);
    const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const mounted = useRef(true);
    // Per home session; lazily created once.
    const [firedJobs] = useState(() => createIdRing(FIRED_JOBS_CAPACITY));
    const [handledTasks] = useState(() => createIdRing(HANDLED_TASKS_CAPACITY));

    const depsRef = useLatest({ refreshTasks, refreshTriggers });

    const commit = useCallback((change: (current: IWebStack) => IWebStack) => {
        const next = change(stackRef.current);
        if (next === stackRef.current) return;
        stackRef.current = next;
        setStack(next);
    }, []);

    const showStatus = useCallback((tone: RunStatusTone, text: string) => {
        statusSeq.current += 1;
        setStatus({ id: statusSeq.current, tone, text });
    }, []);

    const dismissStatus = useCallback(() => setStatus(undefined), []);

    const isCurrent = useCallback((id: number) => mounted.current && runRef.current?.id === id, []);

    /** Frees the run slot; the pages are the caller's business. */
    const endRun = useCallback(() => {
        const run = runRef.current;
        runRef.current = undefined;
        run?.watcher?.close();
        setStartingKey(undefined);
        setRunning(false);
    }, []);

    const beginRun = useCallback((): number => {
        runSeq.current += 1;
        runRef.current = { id: runSeq.current, watcher: undefined, jobId: undefined, firedFromPage: false, deferredTask: undefined, taskHid: undefined };
        setRunning(true);
        return runSeq.current;
    }, []);

    /**
     * Shows a task as the only visible page: the page, or its native view (the code scanner, the
     * camera, the document scanner) with the page kept prewarmed for the task's form.
     */
    const showTask = useCallback((task: IWorkflowTaskWire, view: OpenedTaskView) => {
        const run = runRef.current;
        // openTask shows the task before its watcher sets the job; afterwards only tasks of the run's job count.
        if (run && (run.jobId === undefined || task.jobId === run.jobId)) run.taskHid = task._hid;
        const screen: MobileScreen = { kind: "task", taskHid: task._hid };
        if (view.kind === "page") {
            commit((current) => reveal(current, screen));
            return;
        }
        const buttons = taskCustomButtons(task.buttons);
        const native = {
            view,
            title: task.title,
            ...(task.description ? { description: task.description } : {}),
            ...(buttons.length > 0 ? { buttons } : {}),
            // The camera and the document scanner draw the hand-over themselves; the scanner's code is its submit.
            ...(view.kind === "camera" || view.kind === "documentScanner" ? { submit: taskSubmitButton(task.buttons) } : {}),
        };
        commit((current) => prewarm(showNative(current, screen, native)));
    }, [commit]);

    // ── Watcher ───────────────────────────────────────────────────

    const onWatcherEvent = useCallback((id: number, event: JobWatcherEvent) => {
        if (!isCurrent(id)) return;
        switch (event.type) {
            case "task": {
                const run = runRef.current;
                handledTasks.add(event.task._hid);
                const presentation = taskPresentation(event.task, { firedHere: firedJobs.has(event.task.jobId) });
                if (presentation.kind === "inboxOnly") {
                    // Not for this phone to open ("Hidden on all devices", or a triggering-device task
                    // of a job fired elsewhere): the run ends, a page the user works in stays open.
                    endRun();
                    commit((current) => dropContinuing(dropHidden(current)));
                    if (!hasActivePage(stackRef.current)) showStatus("neutral", "Waiting in Open tasks");
                    depsRef.current.refreshTasks();
                    return;
                }
                if (hasActivePage(stackRef.current) && !run?.firedFromPage
                    && !pageShowsEarlierTask(stackRef.current, run?.taskHid, event.task._hid)) {
                    // The user is still working in a page that is not this run's earlier task (e.g.
                    // a page the user opened): the task opens on that page's submit, or on its close.
                    if (run) run.deferredTask = event.task;
                    depsRef.current.refreshTasks();
                    return;
                }
                if (run) {
                    run.deferredTask = undefined;
                    run.firedFromPage = false;
                }
                showTask(event.task, presentation);
                setStartingKey(undefined);
                return;
            }
            case "finished": {
                const keepPages = runRef.current?.firedFromPage === true;
                endRun();
                if (keepPages) {
                    // A job a page fired ended without a task here: the user's pages stay, the page
                    // shows the outcome itself.
                    commit((current) => dropContinuing(dropHidden(current)));
                    depsRef.current.refreshTasks();
                    if (hasActivePage(stackRef.current)) return;
                } else {
                    commit(clear);
                }
                if (event.status === "done") {
                    showStatus("success", "Done");
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
                } else if (event.status === "cancelled") {
                    showStatus("neutral", "Cancelled");
                } else {
                    showStatus("error", event.error ?? "The workflow failed");
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
                }
                depsRef.current.refreshTasks();
                return;
            }
            case "waiting": {
                // The watcher closed itself; a page the user works in stays open. A later task of
                // a job fired here still opens through the task events (over those pages).
                endRun();
                commit((current) => dropContinuing(dropHidden(current)));
                if (event.reason !== "sessionEnded" && !hasActivePage(stackRef.current)) {
                    showStatus("neutral", "Continues in the background");
                }
                depsRef.current.refreshTasks();
                return;
            }
        }
    }, [commit, endRun, firedJobs, handledTasks, isCurrent, showStatus, showTask]);

    const startWatcher = useCallback((id: number, jobId: string) => {
        const run = runRef.current;
        if (!run || run.id !== id) return;
        // One watcher per run (a page's `jobFired` may have taken the run over meanwhile).
        run.watcher?.close();
        run.jobId = jobId;
        const watcher = createJobWatcher({
            jobId,
            connect: (auth) => connectJobSocket(endpoints.origin, jobId, auth),
            getToken: async (options) => {
                const grant = "stale" in options ? await client.refreshAccessToken(options.stale) : await client.getAccessToken();
                return grant.token;
            },
            isSessionEnded: (error) => error instanceof SessionEndedError,
            listOpenTasks: async () => {
                const list = await client.apiJson<IListResponse<IWorkflowTaskWire>>("/workflows/tasks?status=open");
                return Array.isArray(list?.data) ? list.data : [];
            },
            onEvent: (event) => onWatcherEvent(id, event),
            handledTaskHids: handledTasks.values(),
        });
        run.watcher = watcher;
        watcher.start();
    }, [client, endpoints.origin, handledTasks, onWatcherEvent]);

    // ── Starting ──────────────────────────────────────────────────

    const failStart = useCallback((outcome: Exclude<TriggerOutcome, { kind: "started" }>, source: RunSource) => {
        endRun();
        commit(clear);
        const text = triggerOutcomeMessage(outcome, source);
        if (text) showStatus(outcome.kind === "dropped" ? "neutral" : "error", text);
        if (triggerOutcomeStaleCards(outcome)) depsRef.current.refreshTriggers();
        if (outcome.kind === "unconfirmed") {
            if (refreshTimer.current !== undefined) clearTimeout(refreshTimer.current);
            refreshTimer.current = setTimeout(() => {
                refreshTimer.current = undefined;
                if (mounted.current) depsRef.current.refreshTasks();
            }, UNCONFIRMED_REFRESH_MS);
        }
    }, [commit, endRun, showStatus]);

    const startRun = useCallback((start: IRunStart) => {
        if (runRef.current) return;
        const id = beginRun();
        setStartingKey(start.startingKey);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        // The page bundle loads while the trigger and the watcher run.
        commit(prewarm);

        void (async () => {
            let outcome: TriggerOutcome;
            try {
                // Never retried: a lost answer may still have started the job.
                const response = await client.apiFetch(triggerRequestPath(start), {
                    method: "POST",
                    body: triggerRequestBody(start),
                });
                outcome = parseTriggerResponse(response.status, await readBody(response));
            } catch (error) {
                if (error instanceof SessionEndedError) {
                    if (isCurrent(id)) {
                        endRun();
                        commit(clear);
                    }
                    return;
                }
                outcome = { kind: "unconfirmed" };
            }
            // Remembered even when the run ended meanwhile: a later task of the job still opens here.
            if (outcome.kind === "started") firedJobs.add(outcome.jobId);
            if (!isCurrent(id)) return;
            if (outcome.kind === "started") startWatcher(id, outcome.jobId);
            else failStart(outcome, start.source);
        })();
    }, [beginRun, client, commit, endRun, failStart, firedJobs, isCurrent, startWatcher]);

    const openTask = useCallback((task: IWorkflowTaskWire) => {
        if (runRef.current) return;
        const id = beginRun();
        handledTasks.add(task._hid);
        // Opening a task takes its job over to this phone, so its next steps open here as well
        // (also when the job was fired in an earlier session or on another device).
        takeOverJob(firedJobs, task);
        Haptics.selectionAsync().catch(() => undefined);
        showTask(task, openedTaskView(task));
        // Watching the task's job opens the next step of a chain too (taskPresentation decides). A
        // refused join (another member's job) only ends the watcher; the page then pops after submit.
        if (task.jobId) startWatcher(id, task.jobId);
    }, [beginRun, firedJobs, handledTasks, showTask, startWatcher]);

    const cancelTask = useCallback((task: IWorkflowTaskWire) => {
        if (runRef.current) return;
        client.apiJson<unknown>(taskCancelPath(task._hid), { method: "POST" }).then(() => {
            if (!mounted.current) return;
            showStatus("neutral", "Cancelled");
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        }, (error: unknown) => {
            if (!mounted.current) return;
            showStatus("error", taskCancelFailureText(error));
        }).finally(() => {
            if (mounted.current) depsRef.current.refreshTasks();
        });
    }, [client, depsRef, showStatus]);

    const isJobFiredHere = useCallback((jobId: string) => firedJobs.has(jobId), [firedJobs]);
    const isTaskHandled = useCallback((taskHid: string) => handledTasks.has(taskHid), [handledTasks]);

    // ── Page events ───────────────────────────────────────────────

    const onSubmitted = useCallback((key: string, taskHid: string) => {
        const entry = findEntry(stackRef.current, key);
        if (!entry || !entry.visible) return;
        depsRef.current.refreshTasks();
        const run = runRef.current;
        const watcher = run?.watcher;
        if (run && watcher && !watcher.isClosed()) {
            watcher.markHandled(taskHid);
            const deferred = run.deferredTask;
            run.deferredTask = undefined;
            if (deferred && deferred._hid !== taskHid) {
                // The watcher already reported the next task while this page was still active.
                showTask(deferred, openedTaskView(deferred));
                return;
            }
            // The next task swaps in the prewarmed page; an outcome pops to home.
            commit((current) => prewarm(markContinuing(current, key)));
            return;
        }
        endRun();
        commit(clear);
        showStatus("success", "Submitted");
    }, [commit, endRun, showStatus, showTask]);

    const closePage = useCallback((key: string, errorText: string | undefined) => {
        const current = stackRef.current;
        const entry = findEntry(current, key);
        if (!entry) return;
        if (!entry.visible) {
            // The prewarmed page failed; a task reveal creates a new one.
            commit(dropHidden);
            return;
        }
        if (visibleEntries(current)[0]?.key === key) {
            const run = runRef.current;
            const deferred = run?.deferredTask;
            if (run && deferred && run.watcher && !run.watcher.isClosed()) {
                // The job already waits on its next task: closing the page opens that task instead
                // of ending the run on the home screen.
                run.deferredTask = undefined;
                showTask(deferred, openedTaskView(deferred));
                return;
            }
            // The bottom page: the run ends, an unsubmitted task stays in Open tasks.
            const wasRunning = runRef.current?.watcher !== undefined && !runRef.current.watcher.isClosed();
            endRun();
            commit(clear);
            if (errorText) showStatus("error", errorText);
            else if (entry.continuing && wasRunning) showStatus("neutral", "Continues in the background");
            depsRef.current.refreshTasks();
            return;
        }
        commit((stackNow) => pop(stackNow, key));
        if (errorText) showStatus("error", errorText);
    }, [commit, endRun, showStatus, showTask]);

    const onClose = useCallback((key: string) => closePage(key, undefined), [closePage]);
    const onUnexpectedNavigation = useCallback((key: string) => closePage(key, "The page tried to leave herp and was closed"), [closePage]);

    const onShowForm = useCallback((key: string) => {
        const entry = findEntry(stackRef.current, key);
        if (!entry || !entry.visible || !entry.native || entry.continuing || entry.screen?.kind !== "task") return;
        const screen = entry.screen;
        // The prewarmed page takes the task; the native view goes.
        commit((current) => reveal(current, screen));
    }, [commit]);

    const onNavigate = useCallback((key: string, screen: MobileScreen) => {
        commit((current) => navigate(current, key, screen));
    }, [commit]);

    const onJobFired = useCallback((key: string, jobId: string) => {
        const entry = findEntry(stackRef.current, key);
        if (!entry || !entry.visible) return;
        firedJobs.add(jobId);
        const current = runRef.current;
        if (current?.jobId === jobId && current.watcher && !current.watcher.isClosed()) return;
        // One watcher per run: the job the user just fired from the page is the one to follow.
        let id: number;
        if (current) {
            current.watcher?.close();
            current.watcher = undefined;
            current.deferredTask = undefined;
            id = current.id;
        } else {
            id = beginRun();
        }
        const run = runRef.current;
        if (!run) return;
        run.firedFromPage = true;
        // The next page loads while the job runs.
        commit(prewarm);
        startWatcher(id, jobId);
    }, [beginRun, commit, firedJobs, startWatcher]);

    // ── Lifecycle ─────────────────────────────────────────────────

    const suspend = useCallback(() => runRef.current?.watcher?.suspend(), []);
    const resume = useCallback(() => runRef.current?.watcher?.resume(), []);
    const dropPrewarmed = useCallback(() => commit(dropHidden), [commit]);
    const isActive = useCallback(() => runRef.current !== undefined || visibleEntries(stackRef.current).length > 0, []);
    const isRunActive = useCallback(() => runRef.current !== undefined, []);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            runRef.current?.watcher?.close();
            runRef.current = undefined;
            if (refreshTimer.current !== undefined) clearTimeout(refreshTimer.current);
        };
    }, []);

    const page = useMemo<IRunPageHandlers>(() => ({ onSubmitted, onNavigate, onJobFired, onClose, onUnexpectedNavigation, onShowForm }),
        [onSubmitted, onNavigate, onJobFired, onClose, onUnexpectedNavigation, onShowForm]);

    return {
        stack,
        startingKey,
        busy: running,
        status,
        dismissStatus,
        startRun,
        openTask,
        cancelTask,
        isJobFiredHere,
        isTaskHandled,
        page,
        suspend,
        resume,
        dropPrewarmed,
        isActive,
        isRunActive,
    };
}
