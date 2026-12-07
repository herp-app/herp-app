import type HerpConnect from "herp-connect";
import { CallerRefused } from "herp-mcp";
import { isMachineName, isWorkflowHid, isWorkflowTask, type IAiContentTask, type IAiTask, type IAiWorkflowTask } from "./taskRegistry.js";

/**
 * @file Which tasks a user may see in a tool list: one read probe per target entity as that user,
 * through the same gate a list of the entity passes. A workflow task is probed with the trigger
 * info of its manual trigger, which sits behind the execute gate of the start, once per workflow
 * and trigger key (the key encoded as the URL of the call encodes it, so the signed path is the sent
 * one); a disabled workflow is hidden too. This tidies the list and is no security
 * boundary; a tool's run is decided by the user's rights in the core. A target that is no machine
 * name, a missing one included, is hidden unprobed. A refused user token, app signature or api key
 * fails the request instead of hiding tools, since a broken grant or key is not a user without
 * rights. The refusal names what was refused, by who the connector acts for. It is thrown as the
 * `CallerRefused` of herp-mcp.
 */

/**
 * Who the connector acts for: `user` is the app's connector with a user token the core forwarded,
 * `key` is a connector built from the api key pair an outside client sent.
 */
export type ProbeCaller = "user" | "key";

// The core refused the caller at a probe: the user token, the app's signature or the api key. The
// class is herp-mcp's, so its key header route answers 401 for it.
export { CallerRefused };

const DELEGATED_REFUSAL = "delegated-";

/** Status and reason out of a failed call. The error itself stays here: its config holds the token and signature. */
function refusalOf(error: unknown): { status?: number; reason?: string } {
    const response = (error as { response?: { status?: number; data?: unknown } } | null | undefined)?.response;
    const reason = (response?.data as { reason?: unknown } | null | undefined)?.reason;
    return { status: response?.status, reason: typeof reason === "string" ? reason : undefined };
}

/**
 * What a failed probe means: a refused token, signature or key fails the request, any other failure
 * hides the task. A plain 403 is a user without the right and says nothing; another failure warns.
 *
 * @throws CallerRefused when the core refused the user token, the app's signature or the api key.
 */
function hiddenAfter(error: unknown, task: IAiTask, probe: string, caller: ProbeCaller): false {
    const { status, reason } = refusalOf(error);
    if (caller === "key") {
        // A key connector carries no user token, so a 401 is the key pair the client sent.
        if (status === 401) throw new CallerRefused(`herp refused the api key: ${reason ?? "HTTP 401"}.`);
    } else {
        // Every refusal of the token itself carries a delegated- reason; any other 401 is the app's signature.
        if (reason?.startsWith(DELEGATED_REFUSAL)) {
            throw new CallerRefused(`herp refused the user token: ${reason}.`);
        }
        if (status === 401) {
            throw new CallerRefused(`herp refused the MCP Server app's signature: ${reason ?? "HTTP 401"}.`);
        }
    }
    if (status !== 403) {
        console.warn(`aiTask "${task.name}": hidden, the ${probe} failed (${status ? `HTTP ${status}` : "no response"})`);
    }
    return false;
}

async function mayRead(connector: HerpConnect, task: IAiContentTask, caller: ProbeCaller): Promise<boolean> {
    // Another name would be sent encoded but signed raw, so the core would refuse the signature.
    if (!isMachineName(task.targetBundle) || !isMachineName(task.targetEntity)) {
        console.warn(`aiTask "${task.name}": hidden, its target ${task.targetBundle}/${task.targetEntity} is no machine name`);
        return false;
    }
    try {
        await connector.content.listHidsRaw(task.targetBundle, task.targetEntity, { limit: 1 });
        return true;
    } catch (error) {
        return hiddenAfter(error, task, `read probe on ${task.targetBundle}/${task.targetEntity}`, caller);
    }
}

/**
 * The trigger info path of a workflow start. The query is part of the path string: the connector
 * signs the path as it is sent and has no parameter for `source` and `trigger`. Without
 * `source=manual` the core would look for a menu trigger. The http client sends the path through a
 * URL, which encodes an apostrophe that encodeURIComponent leaves as it is. The core signs the path
 * it receives, so the apostrophe is encoded here too, or the signature would not match.
 */
function triggerInfoPath(task: IAiWorkflowTask): string {
    const { workflow, trigger } = task.start;
    return `/workflows/${workflow}/trigger-info?source=manual${trigger ? `&trigger=${encodeURIComponent(trigger).replace(/'/g, "%27")}` : ""}`;
}

async function mayStart(connector: HerpConnect, task: IAiWorkflowTask, caller: ProbeCaller): Promise<boolean> {
    // The registry checks the hid; a task from elsewhere must not leave the workflow's path either.
    if (!isWorkflowHid(task.start.workflow)) {
        console.warn(`aiTask "${task.name}": hidden, its workflow ${String(task.start.workflow)} is no Workflow hid`);
        return false;
    }
    try {
        // Uncached: the answer is this user's right at this moment.
        const info = (await connector.rest.get<{ disabled?: boolean }>(triggerInfoPath(task), undefined, { cache: false })).data;
        return info?.disabled !== true;
    } catch (error) {
        return hiddenAfter(error, task, `start probe on workflow ${task.start.workflow}`, caller);
    }
}

/**
 * The hids of `tasks` the connector's user may read, or start for a workflow task. Tasks on the same
 * entity share a probe, workflow tasks on the same workflow and trigger key too. `caller` only
 * chooses the wording of a refusal.
 *
 * @throws CallerRefused when the core refused the caller itself at a probe.
 */
export async function visibleTaskHids(tasks: IAiTask[], connector: HerpConnect, caller: ProbeCaller = "user"): Promise<Set<string>> {
    const reads = new Map<string, Promise<boolean>>();
    const starts = new Map<string, Promise<boolean>>();
    const shared = (probes: Map<string, Promise<boolean>>, key: string, run: () => Promise<boolean>) => {
        const probe = probes.get(key) ?? run();
        probes.set(key, probe);
        return probe;
    };
    const verdicts = await Promise.all(tasks.map(async (task) => {
        const probe = isWorkflowTask(task)
            ? shared(starts, triggerInfoPath(task), () => mayStart(connector, task, caller))
            : shared(reads, `${task.targetBundle}/${task.targetEntity}`, () => mayRead(connector, task, caller));
        return [task._hid, await probe] as const;
    }));
    return new Set(verdicts.filter(([, visible]) => visible).map(([hid]) => hid));
}
