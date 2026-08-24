import type { ISchema, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { selectedTenantAtom } from '../AppContext';
import { useDataContextSet, useDataContextClear } from './DataContext';

/** Canonical reference type for tenant fields. */
const TENANT_REFERENCE_TYPE = 'Content__system__tenants';

/**
 * Publishes the tenant currently selected in the UI into the global
 * `currentTenant` data context. Mounted inside the root DataContextProvider so
 * — via the merged-chain resolution — it stays available everywhere (forms,
 * displays, designers, view filters), exactly like `currentUser`.
 *
 * Lets configs reference the active tenant, e.g. a field default
 * `{{context(currentTenant:/currentTenant)}}` on an assortment field or a view
 * filter `tenants $in {{context(currentTenant:/currentTenant)}}`.
 *
 * FE-only by contract: the backend never receives this as a context value — it
 * learns the tenant from the X-Tenant header instead.
 */
export default function CurrentTenantContextPublisher() {
    const tenantHid = useAtomValue(selectedTenantAtom);
    const [setContext] = useDataContextSet('currentTenant');
    const clearContext = useDataContextClear('currentTenant');

    const schema = useMemo<ISchema>(() => ({
        currentTenant: {
            _hid: '__currentTenantRef__',
            type: 'field',
            fieldType: 'reference',
            name: 'currentTenant',
            label: 'Current tenant',
            reference: { type: TENANT_REFERENCE_TYPE },
        } as unknown as ISchema[string],
    }), []);

    useEffect(() => {
        if (!tenantHid) return; // no tenant selected yet — nothing to publish
        setContext({
            _hid: tenantHid,
            currentTenant: tenantHid,
        } as unknown as IValues, schema);
    }, [tenantHid, schema, setContext]);

    // Clear ONLY on unmount, in a separate effect: a cleanup on the publish
    // effect would also run on a tenant SWITCH, where React flushes cleanup +
    // setup in one pass — the previous deferred clear (queueMicrotask) then
    // fired AFTER the fresh publish and deleted it, leaving every
    // `{{context(currentTenant:...)}}` unresolved until remount. A switch now
    // only overwrites the key idempotently; nothing ever clears mid-life.
    // (Synchronous clear is safe: cleanups run in the commit phase, never
    // during render. clearContext is stable per scope/store.)
    useEffect(() => clearContext, [clearContext]);

    return null;
}
