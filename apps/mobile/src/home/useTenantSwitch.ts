import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { useLatest } from "../app/useLatest";
import type { TenantLookup } from "./homeModel";
import {
    TENANT_SWITCH_IDLE,
    planTenantSwitch,
    reconcileAttemptKey,
    reconcileTenant,
    tenantSwitchReducer,
    type TenantSwitchBlock,
    type TenantSwitchState,
} from "./tenantSwitch";

/**
 * @file React hook around the pure tenantSwitch module: runs tap switches through
 * SessionContext.switchTenant with an in-flight guard and reconciles a missing or stale tenant.
 */

export interface IUseTenantSwitchDeps {
    /** The session's tenant. */
    current: string | undefined;
    tenants: TenantLookup;
    block: TenantSwitchBlock | undefined;
    /**
     * Checked synchronously right before a write: a run or page that began after the last
     * render (`block` is render state) still stops the switch.
     */
    isBlocked: () => boolean;
    /** Persists the tenant in the session (`SessionContext.switchTenant`). */
    switchTenant: (tenant: string) => Promise<void>;
    /** After a tap switch went through, e.g. to close the sheet. */
    onSwitched?: () => void;
}

export interface ITenantSwitchApi {
    state: TenantSwitchState;
    /** A tap on a tenant row. */
    select(tenant: string): void;
    /** The sheet closed. */
    dismiss(): void;
    /**
     * A write is under way (synchronous, unlike `state`): home starts no run meanwhile, since the
     * run would start in the old tenant and continue in the new one.
     */
    isSwitching(): boolean;
}

/**
 * The tenant sheet's switch (see `tenantSwitch.ts`). Also replaces a missing or stale tenant
 * with the first listed one once the list is known, like the web, but never during a run.
 */
export function useTenantSwitch({ current, tenants, block, isBlocked, switchTenant, onSwitched }: IUseTenantSwitchDeps): ITenantSwitchApi {
    const [state, dispatch] = useReducer(tenantSwitchReducer, TENANT_SWITCH_IDLE);
    const latest = useLatest({ current, block, isBlocked, state, switchTenant, onSwitched });
    const mounted = useRef(true);
    /** The automatic switch already tried (`reconcileAttemptKey`), so a failing write is not retried in a loop. */
    const reconciled = useRef<string | undefined>(undefined);
    /** Set synchronously, so a second tap before the next render cannot start another write. */
    const inFlight = useRef(false);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const run = useCallback((target: string, fromTap: boolean) => {
        inFlight.current = true;
        dispatch({ type: "start", target });
        latest.current.switchTenant(target).then(() => {
            inFlight.current = false;
            if (!mounted.current) return;
            dispatch({ type: "succeeded" });
            if (fromTap) {
                Haptics.selectionAsync().catch(() => undefined);
                latest.current.onSwitched?.();
            }
        }, () => {
            inFlight.current = false;
            // The store write failed (the old tenant stays) or the session is over (the scan screen
            // takes over). Native store errors are no text for the user.
            if (!mounted.current) return;
            dispatch({ type: "failed", message: "Could not switch the tenant on this device. Try again." });
        });
    }, [latest]);

    const select = useCallback((tenant: string) => {
        const { current: active, block: blocked, state: now } = latest.current;
        const plan = planTenantSwitch({ current: active, target: tenant, block: blocked, state: inFlight.current ? { kind: "switching", target: tenant } : now });
        // The sheet shows the hint once `block` reaches the next render.
        if (plan.kind === "switch" && !latest.current.isBlocked()) run(plan.target, true);
    }, [latest, run]);

    const dismiss = useCallback(() => dispatch({ type: "dismiss" }), []);
    const isSwitching = useCallback(() => inFlight.current, []);

    useEffect(() => {
        if (block || state.kind === "switching" || inFlight.current) return;
        const target = reconcileTenant(current, tenants);
        if (!target) return;
        const key = reconcileAttemptKey(current, target);
        // A run that began after this render: `block` follows, and this effect runs again after it.
        if (reconciled.current === key || latest.current.isBlocked()) return;
        reconciled.current = key;
        run(target, false);
    }, [block, current, latest, run, state.kind, tenants]);

    return useMemo(() => ({ state, select, dismiss, isSwitching }), [state, select, dismiss, isSwitching]);
}
