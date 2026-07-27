import type { IBundle, IField, IFieldReference, IFieldsInputWidgetProps, IFilter, IListResponse } from 'herp-types';
import { useMemo, type ComponentProps } from 'react';
import FieldReferenceDefault from '../../../../../components/fields/inputWidgets/reference/FieldReferenceDefault';
import { useFormField } from '../../../../../components/forms/formContext/FormContext';
import useConfiguration from '../../../../../utils/useConfiguration';
import { isOfType } from '../../../../../utils/helper';

/**
 * Thin wrapper around the UNCHANGED standard reference widget for the
 * `entity` NAME binding of workflow node configs: it only injects a resolved
 * `reference.filter` scoping the entity options to the SIBLING `bundle`
 * config value.
 *
 * Why a wrapper instead of a pure-config dynamic filter:
 *  - the node config <Form> renders with `publishContext={false}`
 *    (WorkflowSidebarNodeEdit), so sibling values are not resolvable through
 *    `{{context(...)}}` pills in a static descriptor filter, and
 *  - `/entities` filters the raw config values in-memory (mingo) where
 *    `bundle` is a HID — populate runs after filtering — while the stored
 *    sibling binding is the bundle NAME, so a name-based comparison cannot
 *    match server-side.
 * The wrapper bridges both: it maps the sibling bundle name to its hid via
 * the small `/bundles` config list and hands the widget a plain hid `$eq`
 * filter. No list/store logic is forked; storage/display stay entirely in
 * FieldReferenceDefault (valueKey mode keeps a foreign-bundle or legacy
 * stored name displayable and never wipes it — save-time validation owns
 * mismatches).
 */

/** `/bundles` can return either a raw array or an `IListResponse` envelope
 *  depending on backend version — normalize. */
export function unwrapConfigList<T>(response: T[] | IListResponse<T> | undefined | null): T[] {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    return response.data ?? [];
}

/**
 * Serialized entity filter for the sibling bundle binding, or `undefined`
 * for an unfiltered list when the sibling is empty, a runtime `{{...}}`
 * expression (no design-time scoping possible), or an unknown/stale name
 * (a non-hid `$eq` on the reference field would be rejected server-side —
 * showing all entities is the safe fallback; save-time validation owns
 * mismatches).
 */
export function entityBundleFilterJson(bundles: IBundle[], rawBundleValue: unknown): string | undefined {
    if (typeof rawBundleValue !== 'string' || rawBundleValue === '' || rawBundleValue.includes('{{')) {
        return undefined;
    }
    const bundle = bundles.find((candidate) => candidate.name === rawBundleValue);
    if (!bundle) {
        return undefined;
    }
    const filter: IFilter = { _hid: '', fields: { bundle: { $eq: String(bundle._hid) } } };
    return JSON.stringify(filter);
}

export default function WorkflowEntityReferenceWidget(props: IFieldsInputWidgetProps<string>) {
    const bundlesQuery = useConfiguration<IBundle[] | IListResponse<IBundle>>('/bundles');
    // Sibling `bundle` config value — the widget renders inside the node
    // config <Form>, so the sibling lives at the root-level 'bundle' path.
    const bundleField = useFormField('bundle');

    const filter = useMemo(
        () => entityBundleFilterJson(unwrapConfigList(bundlesQuery.data), bundleField?.value),
        [bundlesQuery.data, bundleField?.value],
    );

    // The override only mounts on the node configs' `entity` key, whose
    // descriptor field IS a reference field (nodeFields.entityBindingField) —
    // narrow at runtime instead of widening the override map's props type.
    const field = useMemo<IField>(() => {
        if (!filter || !isOfType<IFieldReference>(props.field, 'reference')) {
            return props.field;
        }
        return { ...props.field, reference: { ...props.field.reference, filter } };
    }, [props.field, filter]);

    // Single boundary assertion: the override contract delivers the broad
    // IField/IValues props, FieldReferenceDefault declares the reference-
    // specific ones — the runtime shape is the same descriptor field either
    // way, and the widget reads its configuration defensively.
    const forwarded = { ...props, field } as ComponentProps<typeof FieldReferenceDefault>;
    return <FieldReferenceDefault {...forwarded} />;
}
