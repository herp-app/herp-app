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
        return () => { queueMicrotask(clearContext); };
    }, [tenantHid, schema]); // eslint-disable-line react-hooks/exhaustive-deps

    return null;
}
