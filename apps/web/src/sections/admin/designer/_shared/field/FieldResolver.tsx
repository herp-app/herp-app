/**
 * Backward-compat re-export of the new DesignerStore (P4).
 *
 * Old code imports `FieldResolverProvider`, `useFieldResolver`,
 * `useFieldFromResolver`, `useWidgetFromResolver`, `useFieldFromResolverLazy`
 * from this file. Those names are aliases of the new store's API; the new
 * canonical entry point is `./DesignerStore`. New code should import from
 * there directly.
 */
export {
    DesignerStoreProvider as FieldResolverProvider,
    useDesignerStore as useFieldResolver,
    useField as useFieldFromResolver,
    useWidget as useWidgetFromResolver,
    useFieldLazy as useFieldFromResolverLazy,
} from './DesignerStore';
export type { DesignerStoreApi as FieldResolverApi } from './DesignerStore';
