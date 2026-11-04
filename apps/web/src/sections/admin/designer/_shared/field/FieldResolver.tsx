/**
 * @file Backward-compat re-export of the DesignerStore.
 *
 * Older code imports `FieldResolverProvider`, `useFieldResolver`,
 * `useFieldFromResolver`, `useWidgetFromResolver`, `useFieldFromResolverLazy`
 * from this file. These names are aliases of the store's API. The canonical
 * entry point is `./DesignerStore`, and new code should import from there.
 */
export {
    DesignerStoreProvider as FieldResolverProvider,
    useDesignerStore as useFieldResolver,
    useField as useFieldFromResolver,
    useWidget as useWidgetFromResolver,
    useFieldLazy as useFieldFromResolverLazy,
} from './DesignerStore';
export type { DesignerStoreApi as FieldResolverApi } from './DesignerStore';
