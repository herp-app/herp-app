import type { ContextContract } from './ContextContract.js';

/**
 * @file The registry of context contracts (see ContextContract) and the context aliases they
 * declare (`withContextAliases`).
 */

/**
 * The single source of "what contracts exist". Populated by `defineContext`
 * (code) — and, later, by host `contextSchema` declarations (config). The FE
 * designer, the FE runtime, and the BE resolver all read the SAME registry, so
 * a key the picker offers is exactly a key the runtime is prepared to fill.
 */
const registry = new Map<string, ContextContract>();

/**
 * Register a contract definition and return it (so callers can keep a named
 * reference). Idempotent per key — re-registering the same key overwrites
 * (HMR-safe). Definitions are global; availability is per-scope (see the
 * provide-lists / ConfigContext on the consumer side).
 */
export function defineContext(def: ContextContract): ContextContract {
    registry.set(def.key, def);
    return def;
}

/** Look up a contract definition by key. */
export function getContract(key: string): ContextContract | undefined {
    return registry.get(key);
}

/** All registered contract definitions. */
export function getAllContracts(): ContextContract[] {
    return [...registry.values()];
}

/**
 * The data of ONE data-context scope with its context aliases added (see
 * `ContextContract.fallbackKeys`): a key the scope does not publish itself gets the entry of
 * its first published fallback key. Apply it per scope, before the scopes of a chain are merged,
 * so an inner scope still wins. Returns the same object when no alias applies.
 */
export function withContextAliases<T>(data: Record<string, T>): Record<string, T> {
    let out = data;
    for (const contract of registry.values()) {
        if (!contract.fallbackKeys || contract.key in data) continue;
        const source = contract.fallbackKeys.find((key) => key in data);
        if (source === undefined) continue;
        if (out === data) out = { ...data };
        out[contract.key] = data[source];
    }
    return out;
}
