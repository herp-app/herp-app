import type { ICounterCompactionResult, ICounterInfo } from "herp-types";
import type User from "../system/user/User.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import PermissionService from "../system/permissions/PermissionService.js";
import CounterService from "../system/counters/CounterService.js";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import ValidationError from "../system/schemas/ValidationError.js";

/**
 * @file Permission layer over the counters behind `{{index(…)}}`: listing them (scoped counters
 * under their base name), setting a value and compacting a weight counter. Gated on the existing `System` read/update permissions — counters
 * are instance-wide numbering, so they belong to the operator tier, not to any content role.
 */

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read the core version and update state",
    type: "allow",
    schema: "System",
    actions: ["read"],
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Check for and apply core updates",
    type: "allow",
    schema: "System",
    actions: ["update"],
});

class CounterResolver {
    private static instance: CounterResolver;

    private constructor() {
        // Same schema and actions as CoreUpdateResolver's — the registry dedupes them, so no new
        // permission appears and no role needs a grant.
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
        permissionService.register(permissionUpdate);
    }

    public static getInstance(): CounterResolver {
        if (!CounterResolver.instance) {
            CounterResolver.instance = new CounterResolver();
        }
        return CounterResolver.instance;
    }

    /** Every counter: its state joined with its yml definition. */
    public async list(user: User): Promise<IListResponse<ICounterInfo>> {
        PermissionService.getInstance().checkPermission(permissionRead, await user.getRoles());
        const data = await CounterService.getInstance().list();
        return { data, length: data.length };
    }

    /** Sets a counter's last handed-out value (the next draw returns value + 1). */
    public async set(user: User, name: string, value: unknown): Promise<ICounterInfo> {
        PermissionService.getInstance().checkPermission(permissionUpdate, await user.getRoles());
        if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
            throw new ValidationError({ path: ["value"], message: "The value must be a whole number of at least 0." });
        }
        const counters = CounterService.getInstance();
        const before = await counters.peek(name);
        await counters.set(name, value);
        SystemLogMessageService.getInstance().log({
            message: `Counter "${name}" set from ${before} to ${value} by ${user.email ?? user._hid.toString()}.`,
            variant: "info",
            source: "server",
            category: "administration",
        });
        const info = await counters.info(name);
        if (!info) {
            throw new Error(`Counter "${name}" is missing right after it was set`);
        }
        return info;
    }

    /** Renumbers a weight counter's records densely from 1 (`kind: weight` only). */
    public async compact(user: User, name: string): Promise<ICounterCompactionResult> {
        PermissionService.getInstance().checkPermission(permissionUpdate, await user.getRoles());
        return CounterService.getInstance().compact(name);
    }
}

export default CounterResolver;
