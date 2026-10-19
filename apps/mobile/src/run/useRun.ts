import * as Haptics from "expo-haptics";
import type { IListResponse, IMobileTrigger, IWorkflowTaskWire } from "herp-types";
import type { MobileScreen } from "herp-types/mobile";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLatest } from "../app/useLatest";
import { triggerKey } from "../home/homeModel";
import { connectJobSocket } from "../jobs/jobSocket";
import { createJobWatcher, type IJobWatcher, type JobWatcherEvent } from "../jobs/jobWatcher";
import { SessionEndedError, type ISessionClient } from "../session/sessionClient";
import type { IServerEndpoints } from "../session/sessionStore";
import { parseTriggerResponse, triggerOutcomeMessage, type TriggerOutcome } from "./triggerOutcome";
import {
    EMPTY_STACK,
    clear,
    dropContinuing,
    dropHidden,
    findEntry,
    hasActivePage,
    markContinuing,
    navigate,
    pop,
    prewarm,
    reveal,
    visibleEntries,
    type IWebStack,
} from "./webStack";

/**
 * @file React hook driving one workflow run: posts the card trigger, watches the job via jobWatcher,
 * moves pages through the pure webStack and reports the result in the status strip.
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
    onClose(key: string): void;
    onUnexpectedNavigation(key: string): void;
}

export interface IRunApi {
    stack: IWebStack;
    /** The card whose start is under way (pressed state with spinner). */
    startingKey: string | undefined;
    /** A run is active: cards and Open tasks are blocked. */
    busy: boolean;
    status: IRunStatus | undefined;
    dismissStatus(): void;
    startTrigger(trigger: IMobileTrigger): void;
    openTask(task: IWorkflowTaskWire): void;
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
}

interface IActiveRun {
    id: number;
    watcher: IJobWatcher | undefined;
    /**
     * A task the watcher reported while the user still worked in a page. The watcher reports a
     * task only once, so it is kept here and revealed when that page submits.
     */
    deferredTask: IWorkflowTaskWire | undefined;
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
 * One workflow run at a time (plan §5): a card tap prewarms a hidden `/mobile.html` page while the
 * trigger POST and the job watcher run, the watcher's `task` reveals that page, `submitted` keeps
 * it under "Continuing…" while the next page prewarms, and the outcome pops back to home.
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
        runRef.current = { id: runSeq.current, watcher: undefined, deferredTask: undefined };
        setRunning(true);
        return runSeq.current;
    }, []);

    // ── Watcher ───────────────────────────────────────────────────

    const onWatcherEvent = useCallback((id: number, event: JobWatcherEvent) => {
        if (!isCurrent(id)) return;
        switch (event.type) {
            case "task": {
                const run = runRef.current;
                if (hasActivePage(stackRef.current)) {
                    // The user is still working in a page (its `submitted` may be on the way): the
                    // task opens on that submit, or waits in Open tasks if the page closes without one.
                    if (run) run.deferredTask = event.task;
                    depsRef.current.refreshTasks();
                    return;
                }
                if (run) run.deferredTask = undefined;
                commit((current) => reveal(current, { kind: "task", taskHid: event.task._hid }));
                setStartingKey(undefined);
                return;
            }
            case "finished": {
                endRun();
                commit(clear);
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
                // The watcher closed itself; a page the user works in stays open.
                endRun();
                commit((current) => dropContinuing(dropHidden(current)));
                if (event.reason !== "sessionEnded" && !hasActivePage(stackRef.current)) {
                    showStatus("neutral", "Continues in the background");
                }
                depsRef.current.refreshTasks();
                return;
            }
        }
    }, [commit, endRun, isCurrent, showStatus]);

    const startWatcher = useCallback((id: number, jobId: string, handled: string[]) => {
        const run = runRef.current;
        if (!run || run.id !== id) return;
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
            handledTaskHids: handled,
        });
        run.watcher = watcher;
        watcher.start();
    }, [client, endpoints.origin, onWatcherEvent]);

    // ── Starting ──────────────────────────────────────────────────

    const failStart = useCallback((outcome: Exclude<TriggerOutcome, { kind: "started" }>) => {
        endRun();
        commit(clear);
        const text = triggerOutcomeMessage(outcome);
        if (text) showStatus(outcome.kind === "dropped" ? "neutral" : "error", text);
        if (outcome.kind === "notAllowed" || outcome.kind === "failed") depsRef.current.refreshTriggers();
        if (outcome.kind === "unconfirmed") {
            if (refreshTimer.current !== undefined) clearTimeout(refreshTimer.current);
            refreshTimer.current = setTimeout(() => {
                refreshTimer.current = undefined;
                if (mounted.current) depsRef.current.refreshTasks();
            }, UNCONFIRMED_REFRESH_MS);
        }
    }, [commit, endRun, showStatus]);

    const startTrigger = useCallback((trigger: IMobileTrigger) => {
        if (runRef.current) return;
        const id = beginRun();
        setStartingKey(triggerKey(trigger));
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        // The page bundle loads while the trigger and the watcher run.
        commit(prewarm);

        void (async () => {
            let outcome: TriggerOutcome;
            try {
                // Never retried: a lost answer may still have started the job.
                const response = await client.apiFetch(`/workflows/${encodeURIComponent(trigger.workflow)}/trigger`, {
                    method: "POST",
                    body: { source: "mobile", ...(trigger.trigger ? { trigger: trigger.trigger } : {}) },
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
            if (!isCurrent(id)) return;
            if (outcome.kind === "started") startWatcher(id, outcome.jobId, []);
            else failStart(outcome);
        })();
    }, [beginRun, client, commit, endRun, failStart, isCurrent, startWatcher]);

    const openTask = useCallback((task: IWorkflowTaskWire) => {
        if (runRef.current) return;
        const id = beginRun();
        Haptics.selectionAsync().catch(() => undefined);
        commit((current) => reveal(current, { kind: "task", taskHid: task._hid }));
        // Watching the task's job opens the next step of a chain too. A refused join (another
        // member's job) only ends the watcher; the page then pops after submit.
        if (task.jobId) startWatcher(id, task.jobId, [task._hid]);
    }, [beginRun, commit, startWatcher]);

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
                commit((current) => reveal(current, { kind: "task", taskHid: deferred._hid }));
                return;
            }
            // The next task swaps in the prewarmed page; an outcome pops to home.
            commit((current) => prewarm(markContinuing(current, key)));
            return;
        }
        endRun();
        commit(clear);
        showStatus("success", "Submitted");
    }, [commit, endRun, showStatus]);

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
    }, [commit, endRun, showStatus]);

    const onClose = useCallback((key: string) => closePage(key, undefined), [closePage]);
    const onUnexpectedNavigation = useCallback((key: string) => closePage(key, "The page tried to leave herp and was closed"), [closePage]);

    const onNavigate = useCallback((key: string, screen: MobileScreen) => {
        commit((current) => navigate(current, key, screen));
    }, [commit]);

    // ── Lifecycle ─────────────────────────────────────────────────

    const suspend = useCallback(() => runRef.current?.watcher?.suspend(), []);
    const resume = useCallback(() => runRef.current?.watcher?.resume(), []);
    const dropPrewarmed = useCallback(() => commit(dropHidden), [commit]);
    const isActive = useCallback(() => runRef.current !== undefined || visibleEntries(stackRef.current).length > 0, []);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            runRef.current?.watcher?.close();
            runRef.current = undefined;
            if (refreshTimer.current !== undefined) clearTimeout(refreshTimer.current);
        };
    }, []);

    const page = useMemo<IRunPageHandlers>(() => ({ onSubmitted, onNavigate, onClose, onUnexpectedNavigation }),
        [onSubmitted, onNavigate, onClose, onUnexpectedNavigation]);

    return {
        stack,
        startingKey,
        busy: running,
        status,
        dismissStatus,
        startTrigger,
        openTask,
        page,
        suspend,
        resume,
        dropPrewarmed,
        isActive,
    };
}
