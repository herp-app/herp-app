import type { TenantLookup } from "./homeModel";

/**
 * @file Switching the active tenant from the tenant sheet. Pure module.
 *
 * Mirrors the web (`selectedTenantAtom` + `TenantHeaderInterceptor` + `TenantSwitcher`): the new
 * tenant is persisted (here in the stored session), every later request sends it as `x-tenant`,
 * tenant-scoped data loads again (cards, Open tasks, user info and the list) and a missing or
 * stale tenant is replaced by the first listed one. Unlike the web, a switch is refused while a
 * workflow run or a page is open: a page got its tenant with `init` and would keep working in
 * the old one, and a run's next step would open there. Prewarmed pages are dropped.
 */

/** Why switching is not possible right now. */
export type TenantSwitchBlock =
    /** A workflow run is under way (starting, watching, or a task page is open). */
    | "run"
    /** A page is open over home. */
    | "page";

export function tenantSwitchBlock(input: { running: boolean; openPages: number }): TenantSwitchBlock | undefined {
    if (input.running) return "run";
    if (input.openPages > 0) return "page";
    return undefined;
}

/** The hint the tenant sheet shows while switching is blocked. */
export function tenantSwitchHint(block: TenantSwitchBlock): string {
    return block === "run"
        ? "Finish or close the running workflow to switch tenants."
        : "Close the open page to switch tenants.";
}

export type TenantSwitchState =
    | { kind: "idle" }
    | { kind: "switching"; target: string }
    | { kind: "failed"; target: string; message: string };

export type TenantSwitchEvent =
    | { type: "start"; target: string }
    | { type: "succeeded" }
    | { type: "failed"; message: string }
    /** The sheet closed: a shown error goes away. */
    | { type: "dismiss" };

export const TENANT_SWITCH_IDLE: TenantSwitchState = Object.freeze({ kind: "idle" });

export function tenantSwitchReducer(state: TenantSwitchState, event: TenantSwitchEvent): TenantSwitchState {
    switch (event.type) {
        case "start":
            return state.kind === "switching" ? state : { kind: "switching", target: event.target };
        case "succeeded":
            return state.kind === "switching" ? TENANT_SWITCH_IDLE : state;
        case "failed":
            return state.kind === "switching" ? { kind: "failed", target: state.target, message: event.message } : state;
        case "dismiss":
            return state.kind === "failed" ? TENANT_SWITCH_IDLE : state;
    }
}

export type TenantSwitchPlan =
    | { kind: "switch"; target: string }
    /** Already the active tenant. */
    | { kind: "noop" }
    | { kind: "blocked"; block: TenantSwitchBlock }
    /** Another switch is under way. */
    | { kind: "busy" };

export function planTenantSwitch(input: {
    current: string | undefined;
    target: string;
    block: TenantSwitchBlock | undefined;
    state: TenantSwitchState;
}): TenantSwitchPlan {
    if (input.state.kind === "switching") return { kind: "busy" };
    if (input.target === input.current) return { kind: "noop" };
    if (input.block) return { kind: "blocked", block: input.block };
    return { kind: "switch", target: input.target };
}

/**
 * The tenant to switch to by itself, like the web's `TenantSwitcher`: the first listed tenant when
 * the session has none or one the list no longer contains. Undefined when nothing is to do or the
 * list is not known (403, still loading, empty).
 */
export function reconcileTenant(current: string | undefined, lookup: TenantLookup): string | undefined {
    if (lookup.kind !== "loaded" || lookup.tenants.length === 0) return undefined;
    if (current && lookup.tenants.some((tenant) => tenant.hid === current)) return undefined;
    return lookup.tenants[0]!.hid;
}

/**
 * Identity of one automatic switch: the stale tenant and its replacement. A failed write of the
 * same pair is not retried in a loop, while a tenant that goes stale later is replaced again.
 */
export function reconcileAttemptKey(current: string | undefined, target: string): string {
    return `${current ?? ""}->${target}`;
}
