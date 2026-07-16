import type { IBundle, IEntity, IFieldsInputWidgetProps, IListResponse } from 'herp-types';
import { Autocomplete, TextField } from '@mui/material';
import { useMemo } from 'react';
import { useT } from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useFormField } from '../../../../../components/forms/formContext/FormContext';
import HtmlComment from '../../../../../utils/HtmlComment';

/**
 * Autocomplete widgets for the bundle/entity NAME bindings of workflow nodes
 * (data nodes, contentEvent/scheduledQuery triggers). Workflow ymls reference
 * bundle/entity by name for readability — the generic reference widget is
 * hid-hard-wired, so these dedicated widgets pick from the small in-memory
 * config lists (`/bundles`, `/entities`) and STORE the plain name string.
 *
 * Plugged into the node config <Form> via `overrides.componentByPath`
 * (see WorkflowSidebarNodeEdit).
 */

export interface IBindingOption {
    /** The persisted value: the bundle/entity NAME. */
    name: string;
    /** Human label; empty for synthetic options of unknown stored values. */
    label: string;
}

/** `/bundles` + `/entities` can return either raw arrays or `IListResponse`
 *  envelopes depending on backend version — normalize (see
 *  ReferenceChooserButton for the same access pattern). */
export function unwrapConfigList<T>(response: T[] | IListResponse<T> | undefined | null): T[] {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    return response.data ?? [];
}

export function buildBundleNameByHid(bundles: IBundle[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const bundle of bundles) out[String(bundle._hid)] = bundle.name;
    return out;
}

/** Resolve an entity's bundle reference (string hid OR embedded IBundle) to
 *  the bundle's `name` — entities carry the bundle as hid, the stored
 *  binding uses the name. */
export function resolveEntityBundleName(entity: IEntity, bundleNameByHid: Record<string, string>): string {
    const bundle = entity.bundle;
    if (bundle && typeof bundle === 'object' && typeof bundle.name === 'string') return bundle.name;
    if (typeof bundle === 'string') return bundleNameByHid[bundle] ?? bundle;
    return String(bundle ?? '');
}

export function buildBundleOptions(bundles: IBundle[]): IBindingOption[] {
    return bundles.map((bundle) => ({ name: bundle.name, label: bundle.label || bundle.name }));
}

/** Entity options, scoped to `bundleName` when set (design-time filter only —
 *  a mismatching STORED entity is never cleared here; the save-time
 *  validation owns mismatches). */
export function buildEntityOptions(entities: IEntity[], bundles: IBundle[], bundleName?: string): IBindingOption[] {
    const hidToName = buildBundleNameByHid(bundles);
    const scoped = bundleName
        ? entities.filter((entity) => resolveEntityBundleName(entity, hidToName) === bundleName)
        : entities;
    return scoped.map((entity) => ({ name: entity.name, label: entity.label || entity.name }));
}

/** A stored value not present in the options must still render
 *  (legacy/unknown), not be wiped — append it as a label-less option. */
export function withStoredOption(options: IBindingOption[], stored: string | null): IBindingOption[] {
    if (!stored || options.some((option) => option.name === stored)) return options;
    return [...options, { name: stored, label: '' }];
}

/** Option label `<label> (<name>)`; plain name for synthetic options. */
export function bindingOptionLabel(option: IBindingOption): string {
    return option.label ? `${option.label} (${option.name})` : option.name;
}

type BindingAutocompleteProps = IFieldsInputWidgetProps<string> & {
    options: IBindingOption[];
    htmlComment: string;
};

/** Shared clearable name picker implementing the input-widget contract
 *  (label/error/description handling mirrors FieldStringDefault). */
function BindingNameAutocomplete(props: BindingAutocompleteProps) {
    const t = useT();
    const { options, htmlComment, value, field, onChange, onFocus, onBlur, error, errorShow, updating } = props;
    const path = props.path ? props.path : [];
    const stored = typeof value === 'string' && value !== '' ? value : null;

    const optionsWithStored = useMemo(() => withStoredOption(options, stored), [options, stored]);
    const selected = useMemo(
        () => optionsWithStored.find((option) => option.name === stored) ?? null,
        [optionsWithStored, stored],
    );

    const helperText = errorShow && error ? t(error) : field.description ? t(field.description) : '';

    return <>
        <HtmlComment text={htmlComment} />
        <Autocomplete<IBindingOption>
            options={optionsWithStored}
            value={selected}
            onChange={(_, picked) => onChange(picked ? picked.name : null, path)}
            getOptionLabel={bindingOptionLabel}
            isOptionEqualToValue={(a, b) => a.name === b.name}
            disabled={updating && field.protected}
            fullWidth
            renderInput={(params) => (
                <TextField
                    {...params}
                    label={t(field.label)}
                    required={!field.optional}
                    error={errorShow && !!error}
                    helperText={helperText}
                    margin="normal"
                    onFocus={onFocus}
                    onBlur={() => onBlur(stored)}
                />
            )}
        />
    </>;
}

/** Picks a bundle by name from `/bundles`; stores the bundle `name`. */
export function WorkflowBundleNameAutocomplete(props: IFieldsInputWidgetProps<string>) {
    const bundlesQuery = useConfiguration<IBundle[] | IListResponse<IBundle>>('/bundles');
    const bundles = useMemo(() => unwrapConfigList(bundlesQuery.data), [bundlesQuery.data]);
    const options = useMemo(() => buildBundleOptions(bundles), [bundles]);
    return <BindingNameAutocomplete
        {...props}
        options={options}
        htmlComment="Input Widget: WorkflowBundleNameAutocomplete"
    />;
}

/** Picks an entity by name from `/entities`, scoped to the SIBLING `bundle`
 *  config value when one is set; stores the entity `name`. The entity is
 *  never auto-cleared on bundle changes — save-time validation catches
 *  mismatches. */
export function WorkflowEntityNameAutocomplete(props: IFieldsInputWidgetProps<string>) {
    const entitiesQuery = useConfiguration<IEntity[] | IListResponse<IEntity>>('/entities');
    const bundlesQuery = useConfiguration<IBundle[] | IListResponse<IBundle>>('/bundles');
    const entities = useMemo(() => unwrapConfigList(entitiesQuery.data), [entitiesQuery.data]);
    const bundles = useMemo(() => unwrapConfigList(bundlesQuery.data), [bundlesQuery.data]);

    // Sibling `bundle` config value — the widget renders inside the node
    // config <Form>, so the sibling lives at the root-level 'bundle' path.
    const bundleField = useFormField('bundle');
    const rawBundle = typeof bundleField?.value === 'string' ? bundleField.value : '';
    // {{...}} expressions resolve at runtime — no design-time scoping possible.
    const bundleName = rawBundle && !rawBundle.includes('{{') ? rawBundle : undefined;

    const options = useMemo(
        () => buildEntityOptions(entities, bundles, bundleName),
        [entities, bundles, bundleName],
    );
    return <BindingNameAutocomplete
        {...props}
        options={options}
        htmlComment="Input Widget: WorkflowEntityNameAutocomplete"
    />;
}
