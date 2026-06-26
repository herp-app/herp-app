import type { ContextContract } from 'herp-context';
import { useDataContextSet, useDataContextClear } from './DataContext';

/**
 * Publish a context contract's runtime value into the active DataContext scope.
 * Thin wrapper over `useDataContextSet(contract.key)` — the contract NAMES the
 * key, the caller supplies the `{values, schema}` the contract promised. Returns
 * the familiar setters plus a `clear`. Schema-only publishers pass empty values.
 */
export function usePublishContext(contract: ContextContract) {
    const [setContext, setValues, setSchema] = useDataContextSet(contract.key);
    const clear = useDataContextClear(contract.key);
    return { setContext, setValues, setSchema, clear };
}
