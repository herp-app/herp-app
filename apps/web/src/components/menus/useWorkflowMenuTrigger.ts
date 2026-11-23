import type { IMenu, IValues, IWorkflowJobWire } from "herp-types";
import React from "react";
import Axios from "axios";
import { useQueryClient } from "@tanstack/react-query";
import Config from "../../Config";
import useConfiguration from "../../utils/useConfiguration";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import { useSharedDocument } from "../../utils/useSharedDocument";
import { getHid } from "../../utils/helper";
import { serverErrorMessage } from "../../utils/serverErrorMessage";
import { useT } from "../translation/Translation";
import useRegisterFiredJob from "../workflowTasks/useRegisterFiredJob";
import { gateLabel, gateSatisfied, type IWorkflowTriggerGate } from "./workflowActionGate";

/**
 * @file `useWorkflowMenuTrigger`: the single place the desktop (and the phone WebView) starts a
 * workflow trigger — toolbar buttons, kanban/table menus and markdown workflow links all use it.
 * A started job is registered through useRegisterFiredJob so its triggering-device tasks open here.
 * Also exports the trigger-metadata path and its 403 check, so a placement that must know up front
 * whether an entry shows (useVisibleMenus) reads the same cached answer. The logic itself is
 * `useWorkflowTrigger`, which takes the workflow and the trigger key directly: the list of workflow
 * actions of a record starts its triggers with it, without a menu.
 */

/** A menu trigger to start: the workflow and, when the workflow has several, the trigger's key. */
export interface IWorkflowTriggerTarget {
    /** Workflow hid; empty while the reference is missing (the entry then stays locked). */
    workflow?: string;
    /** `key` of the menu-trigger node ("" or blank = the workflow's default trigger). */
    trigger?: string;
}

interface ITriggerInfo {
    disabled: boolean;
    gate?: IWorkflowTriggerGate;
    /** Once-per-record trigger: it already ran for the passed record. */
    alreadyRan?: boolean;
}

const ACTIVE_STATUSES = ["pending", "running", "suspended", "compensating"];

type RunState =
    | { kind: "idle" }
    | { kind: "starting" }
    | { kind: "watching"; jobId: string }
    | { kind: "finished"; status: string; error?: string };

export type WorkflowMenuTriggerStatus =
    | "idle"
    /** The trigger metadata is still loading — the entry is locked meanwhile. */
    | "preparing"
    /** The trigger metadata could not be loaded (anything but a 403). */
    | "unavailable"
    /** The workflow itself is switched off. */
    | "disabled"
    | "starting" | "running" | "suspended" | "done" | "failed" | "dropped";

export interface WorkflowMenuTriggerState {
    /** The menu carries a workflow arm at all. */
    isWorkflowAction: boolean;
    /** false = the caller lacks the execute permission — hide the entry. */
    visible: boolean;
    /** Locked: no info yet, gate unmet, workflow disabled, or a run active. */
    disabled: boolean;
    /** A run is active (starting/running/suspended) — keep the entry locked. */
    running: boolean;
    status: WorkflowMenuTriggerStatus;
    error?: string;
    /** One-line explanation of the disabled state / current run ("" = none). */
    tooltip: string;
    start: () => void;
}

/** The trimmed trigger key of a target ("" or blank = the workflow's default trigger). */
function triggerKeyOf(target: IWorkflowTriggerTarget | undefined): string | undefined {
    const trigger = target?.trigger;
    return typeof trigger === "string" && trigger.trim().length > 0 ? trigger.trim() : undefined;
}

/** The target of a menu's workflow arm; undefined for a menu without one. */
function targetOfMenu(menu: IMenu | undefined): IWorkflowTriggerTarget | undefined {
    const arm = menu?.action?.workflow;
    if (!arm) return undefined;
    // The reference may arrive populated (object) or raw (hid string).
    return { workflow: getHid(arm.workflow), trigger: arm.trigger };
}

/**
 * The trigger-metadata path of a target for the acting record — undefined without a workflow.
 * Execute-gated: a 403 on it hides the entry (see {@link isForbiddenError}).
 */
export function workflowTriggerInfoPathOf(target: IWorkflowTriggerTarget | undefined, contentId: string | undefined): string | undefined {
    const workflowHid = target?.workflow;
    if (!workflowHid) return undefined;
    const triggerKey = triggerKeyOf(target);
    return `/workflows/${workflowHid}/trigger-info?source=menu`
        + (triggerKey ? `&trigger=${encodeURIComponent(triggerKey)}` : "")
        + (contentId ? `&contentId=${encodeURIComponent(contentId)}` : "");
}

/**
 * The trigger-metadata path of a menu's workflow arm for the acting record — undefined for a menu
 * without a workflow target.
 */
export function workflowTriggerInfoPath(menu: IMenu | undefined, contentId: string | undefined): string | undefined {
    return workflowTriggerInfoPathOf(targetOfMenu(menu), contentId);
}

/** Whether a trigger-metadata read was refused: the caller lacks the execute permission. */
export function isForbiddenError(error: unknown): boolean {
    return (error as { response?: { status?: number } } | null | undefined)?.response?.status === 403;
}

/**
 * Shared logic of every menu placement that can fire a workflow trigger
 * (toolbar button, kanban card menu, table row action, markdown link):
 * resolves the record from the surrounding data context (or the explicitly
 * passed row/card record), loads the trigger metadata (execute-gated),
 * checks the entity gate, starts the job and mirrors its live status from
 * `/workflowJob/<id>`. Inert for menus without a workflow arm.
 */
export default function useWorkflowMenuTrigger(menu: IMenu | undefined, recordHid?: string): WorkflowMenuTriggerState {
    return useWorkflowTrigger(targetOfMenu(menu), recordHid);
}

/**
 * The same logic for a trigger named directly by its workflow and key (see {@link IWorkflowTriggerTarget});
 * inert without a target.
 */
export function useWorkflowTrigger(target: IWorkflowTriggerTarget | undefined, recordHid?: string): WorkflowMenuTriggerState {
    const t = useT();
    const workflowAction = target;
    const workflowHid = target?.workflow || "";
    // A target without a workflow (the api left the reference out): the entry stays, locked,
    // so a dead button reads as what it is instead of navigating nowhere.
    const targetMissing = Boolean(workflowAction) && !workflowHid;
    const triggerKey = triggerKeyOf(target);

    // The acting record: an explicitly passed row/card record wins, else the
    // record published into the surrounding data context (the navigation
    // bridges the active tab's contentId to the root context, so forms,
    // displays and markdown layout elements all resolve the same key).
    const { resolved } = useDataContextResolver(
        workflowHid ? ({ contentId: "{{context(contentId:contentId)}}" } as unknown as IValues) : undefined,
    );
    const rawContextId = typeof resolved?.contentId === "string" ? resolved.contentId : "";
    const contextContentId = rawContextId && !rawContextId.includes("{{") ? rawContextId : undefined;
    const contentId = recordHid ?? contextContentId;

    // Trigger metadata (entity gate, disabled flag, once-per-record state),
    // gated by the execute permission: 403 hides the entry — the user could
    // never fire it. react-query caches per workflow+key+record, so a list
    // rendering the same action on every row/card fires ONE request per
    // record, not one per render.
    const infoPath = workflowTriggerInfoPathOf(target, contentId);
    const { data: info, error: infoError } = useConfiguration<ITriggerInfo>(infoPath, { retry: false });
    const forbidden = isForbiddenError(infoError);
    const queryClient = useQueryClient();

    const [run, setRun] = React.useState<RunState>({ kind: "idle" });
    // The started job is "fired here": a task it creates for the triggering device opens in
    // this tab (or, inside the phone WebView, on the phone).
    const registerFiredJob = useRegisterFiredJob();

    // Live status while a job is active; the terminal patch flips the state
    // to `finished` and closes the socket again. The terminal status also
    // refreshes the trigger metadata — a once-per-record trigger flips to
    // "already ran" right after its first successful run.
    const jobId = run.kind === "watching" ? run.jobId : undefined;
    const { document: jobDoc } = useSharedDocument<IWorkflowJobWire>({
        namespace: `/workflowJob/${jobId}`,
        enabled: Boolean(jobId),
    });
    React.useEffect(() => {
        if (!jobId || !jobDoc) return;
        if (jobDoc._id !== jobId && jobDoc._hid !== jobId) return; // stale doc from a previous namespace
        if (!ACTIVE_STATUSES.includes(jobDoc.status)) {
            setRun({ kind: "finished", status: jobDoc.status, error: jobDoc.error });
            if (infoPath) queryClient.invalidateQueries({ queryKey: [infoPath] });
        }
    }, [jobId, jobDoc, infoPath, queryClient]);

    const start = React.useCallback(async () => {
        if (!workflowHid) return;
        setRun({ kind: "starting" });
        try {
            const response = await Axios.post<{ jobId?: string; dropped: boolean }>(
                `${Config.backend_uri}/workflows/${workflowHid}/trigger`,
                {
                    source: "menu",
                    ...(triggerKey ? { trigger: triggerKey } : {}),
                    ...(contentId ? { contentId } : {}),
                },
            );
            if (response.data.jobId) {
                registerFiredJob(response.data.jobId);
                setRun({ kind: "watching", jobId: response.data.jobId });
            } else setRun({ kind: "finished", status: "dropped" });
        } catch (error) {
            // The refusal (a 409 of a blocked retry, a disabled workflow …) reads in the tooltip as
            // the log bar shows it: translated by the interceptor's rule.
            setRun({ kind: "finished", status: "failed", error: serverErrorMessage(error, t) });
        }
    }, [workflowHid, triggerKey, contentId, registerFiredJob, t]);

    const gateOk = gateSatisfied(info?.gate, contentId);
    const liveStatus = run.kind === "watching" && (jobDoc?._id === run.jobId || jobDoc?._hid === run.jobId)
        ? jobDoc?.status
        : undefined;
    const running = run.kind === "starting" || run.kind === "watching";

    let status: WorkflowMenuTriggerStatus = "idle";
    let error: string | undefined;
    if (targetMissing) status = "unavailable";
    else if (run.kind === "idle" && !info && infoError && !forbidden) status = "unavailable";
    else if (run.kind === "idle" && !info) status = "preparing";
    else if (run.kind === "idle" && info?.disabled) status = "disabled";
    else if (run.kind === "starting") status = "starting";
    else if (run.kind === "watching") status = liveStatus === "suspended" ? "suspended" : "running";
    else if (run.kind === "finished") {
        error = run.error;
        status = run.status === "done" ? "done" : run.status === "dropped" ? "dropped" : "failed";
    }

    // Applies while idle AND after an own finished run (the invalidation
    // refetched the info) — only an active run keeps its own status text.
    const alreadyRan = info?.alreadyRan === true && !running;

    // Every locked state names its reason: a button that does nothing on a
    // click and says nothing on hover reads as broken.
    const infoErrorMessage = infoError
        ? (infoError as unknown as { response?: { data?: { message?: string } }; message?: string }).response?.data?.message
            ?? (infoError as unknown as { message?: string }).message
        : undefined;
    let tooltip = "";
    if (targetMissing) tooltip = t("The menu names no workflow this role can see");
    else if (!info && infoError && !forbidden) tooltip = `${t("The trigger could not be prepared")}: ${infoErrorMessage ?? ""}`;
    else if (!info) tooltip = t("Preparing the trigger");
    else if (info.disabled) tooltip = t("The workflow is disabled");
    else if (!gateOk) tooltip = `${t("Requires a record of")} ${gateLabel(info.gate)}`;
    else if (alreadyRan) tooltip = t("Already executed for this record");
    else if (status === "suspended") tooltip = t("Waiting for user input");
    else if (status === "starting" || status === "running") tooltip = t("Running");
    else if (status === "done") tooltip = t("Completed");
    else if (status === "dropped") tooltip = t("Not started (concurrency policy)");
    else if (status === "failed") tooltip = error ? `${t("Failed")}: ${error}` : t("Failed");

    return {
        // The arm decides what the entry IS; a missing hid (stripped by the api) locks it
        // rather than turning it into a navigation entry with no target.
        isWorkflowAction: Boolean(workflowAction),
        visible: Boolean(workflowAction) && !forbidden,
        disabled: !info || info.disabled || !gateOk || running || alreadyRan,
        running,
        status,
        error,
        tooltip,
        start,
    };
}
