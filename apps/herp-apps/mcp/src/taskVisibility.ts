import type HerpConnect from "herp-connect";
import { isMachineName, type IAiTask } from "./taskRegistry.js";

/**
 * @file Which tasks a user may see in a tool list: one read probe per target entity as that user,
 * through the same gate a list of the entity passes. This tidies the list and is no security
 * boundary; a tool's run is decided by the user's rights in the core. A target that is no machine
 * name, a missing one included, is hidden unprobed. A refused user token or app signature fails
 * the request instead of hiding tools, since a broken grant or key is not a user without rights.
 */

/** The core refused the user token or the app's signature at a probe; its message goes to the caller as it is. */
export class UserTokenRefused extends Error {}

const DELEGATED_REFUSAL = "delegated-";

/** Status and reason out of a failed call. The error itself stays here: its config holds the token and signature. */
function refusalOf(error: unknown): { status?: number; reason?: string } {
    const response = (error as { response?: { status?: number; data?: unknown } } | null | undefined)?.response;
    const reason = (response?.data as { reason?: unknown } | null | undefined)?.reason;
    return { status: response?.status, reason: typeof reason === "string" ? reason : undefined };
}

async function mayRead(connector: HerpConnect, task: IAiTask): Promise<boolean> {
    // Another name would be sent encoded but signed raw, so the core would refuse the signature.
    if (!isMachineName(task.targetBundle) || !isMachineName(task.targetEntity)) {
        console.warn(`aiTask "${task.name}": hidden, its target ${task.targetBundle}/${task.targetEntity} is no machine name`);
        return false;
    }
    try {
        await connector.content.listHidsRaw(task.targetBundle, task.targetEntity, { limit: 1 });
        return true;
    } catch (error) {
        const { status, reason } = refusalOf(error);
        // Every refusal of the token itself carries a delegated- reason; any other 401 is the app's signature.
        if (reason?.startsWith(DELEGATED_REFUSAL)) {
            throw new UserTokenRefused(`herp refused the user token: ${reason}.`);
        }
        if (status === 401) {
            throw new UserTokenRefused(`herp refused the MCP Server app's signature: ${reason ?? "HTTP 401"}.`);
        }
        if (status !== 403) {
            console.warn(`aiTask "${task.name}": hidden, the read probe on ${task.targetBundle}/${task.targetEntity} failed (${status ? `HTTP ${status}` : "no response"})`);
        }
        return false;
    }
}

/** The hids of `tasks` the connector's user may read. Tasks on the same entity share a probe. */
export async function visibleTaskHids(tasks: IAiTask[], connector: HerpConnect): Promise<Set<string>> {
    const probes = new Map<string, Promise<boolean>>();
    const verdicts = await Promise.all(tasks.map(async (task) => {
        const target = `${task.targetBundle}/${task.targetEntity}`;
        const probe = probes.get(target) ?? mayRead(connector, task);
        probes.set(target, probe);
        return [task._hid, await probe] as const;
    }));
    return new Set(verdicts.filter(([, visible]) => visible).map(([hid]) => hid));
}
