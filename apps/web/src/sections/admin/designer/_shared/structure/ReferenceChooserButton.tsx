import type { ComponentProps } from 'react';
import type { IBundle, IEntity, IField, IFieldFilter, IFieldsInputWidgetProps, IFilter, IListResponse } from 'herp-types';
import {
    Autocomplete, Box, TextField, Typography,
} from '@mui/material';
import { useCallback, useMemo, useState } from 'react';
import { stableStringify } from 'herp-types/utils';
import { contentId, contentValues, currentUser, formValues } from 'herp-context';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useFormField } from '../../../../../components/forms/formContext/FormContext';
import FieldFilterChips from '../../../../../components/fields/inputWidgets/filter/FieldFilterChips';
import { buildIFilterFromState, buildStateFromIFilter } from '../../../../../components/filter/filterWidget/filterWidgetConverter';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';

/**
 * Form-widget override for the `reference` schema-path of a FieldReference.
 *
 * The default form rendering exposes the inner `{ type, filter }` document
 * with naive widgets — `type` is declared with `meta: reference: Entity`,
 * so the user picks an Entity but the inner form atom stores the Entity hid.
 *
 * The persisted contract is different: `reference.type` is a content-type
 * string of shape `Content__<bundleName>__<entityName>` (see
 * `FieldReferenceDefault.tsx` for downstream consumption). This override
 * picks an Entity, derives the content-type string, and writes it to the
 * INNER `reference.type` field via `onChange(value, [...path, 'type'])`.
 *
 * The optional `reference.filter` (a JSON-serialized IFilter string, values
 * may hold `{{...}}` herp-expressions) renders through the standard filter
 * machinery (FieldFilterChips → FilterWidget) fed by the filter schema of the
 * CURRENTLY selected `reference.type` — read live from the inner form atom, so
 * the builder follows a type change without any form re-seed (the
 * WorkflowEntityFilterWidget pattern). Values the builder cannot round-trip
 * losslessly (unreadable JSON, `$nor`, short forms, …) keep the raw JSON
 * editor instead — editable data must never disappear.
 *
 * Why-inner: form atoms for the `reference` document field are flagged
 * `excluded: true` (see `generateFieldState.ts`), so writing to the
 * parent path is skipped at save time. The persisted output is built by
 * iterating the *inner* field atoms; that's where the value has to land.
 */

/**
 * True when the stored `reference.filter` string can be edited by the visual
 * filter builder WITHOUT loss: empty, or valid JSON of an IFilter whose
 * `fields` survive a round trip through the ACTUAL FilterWidget converter
 * (buildStateFromIFilter / buildIFilterFromState). Conservative on purpose —
 * a semantically identical reshape also counts as loss (mirrors the
 * WorkflowEntityFilterWidget round-trip gate, minus its short-form
 * normalization: the stored string IS the persisted yml contract here, so
 * anything the builder would rewrite stays in the raw editor).
 */
export function isBuilderRepresentableFilter(value: string): boolean {
    if (!value) return true;
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        return false;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const fields = (parsed as { fields?: unknown }).fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false;
    if (Object.keys(fields).length === 0) return true;
    const roundTripped = buildIFilterFromState(buildStateFromIFilter(parsed as IFilter));
    return stableStringify(roundTripped?.fields ?? {}) === stableStringify(fields);
}

function ReferenceChooserButton(props: IFieldsInputWidgetProps<unknown>) {
    const { onChange, field: settingsField, path } = props;

    // Read inner atoms — those drive the persisted shape. Reading the
    // parent (`value` prop) would only see the initial loaded value;
    // user picks land on the inner atoms via `onChange` with a path
    // override, so the parent atom stays stale.
    const innerPath = path ?? ['reference'];
    const typePath = useMemo(() => [...innerPath, 'type'], [innerPath]);
    const filterPath = useMemo(() => [...innerPath, 'filter'], [innerPath]);
    const typeField = useFormField(typePath.join('.'));
    const filterField = useFormField(filterPath.join('.'));
    const currentType = typeof typeField?.value === 'string' ? typeField.value : '';
    const currentFilter = typeof filterField?.value === 'string' ? filterField.value : '';

    // /entities + /bundles — both can return either raw arrays or
    // `IListResponse` envelopes depending on backend version. Normalize.
    const entitiesQuery = useConfiguration<IEntity[] | IListResponse<IEntity>>('/entities');
    const entities = useMemo<IEntity[]>(() => unwrap(entitiesQuery.data), [entitiesQuery.data]);
    const bundlesQuery = useConfiguration<IBundle[] | IListResponse<IBundle>>('/bundles');
    const bundles = useMemo<IBundle[]>(() => unwrap(bundlesQuery.data), [bundlesQuery.data]);
    const bundleNameByHid = useMemo<Record<string, string>>(() => {
        const out: Record<string, string> = {};
        for (const b of bundles) out[String(b._hid)] = b.name;
        return out;
    }, [bundles]);

    /** Resolve an entity's bundle reference (string hid OR embedded IBundle)
     *  to the bundle's `name`. Persisted `Content__<bundleName>__<entity>`
     *  expects the name segment, not the hid. */
    const resolveBundleName = useCallback((entity: IEntity): string => {
        const b = entity.bundle as string | IBundle;
        if (b && typeof b === 'object' && 'name' in b && typeof b.name === 'string') return b.name;
        if (typeof b === 'string') return bundleNameByHid[b] ?? b;
        return String(b ?? '');
    }, [bundleNameByHid]);

    // Reverse-lookup: parse the persisted `Content__<bundle>__<entity>`
    // back to an Entity so the Autocomplete can highlight the active pick.
    const selectedEntity = useMemo<IEntity | undefined>(() => {
        if (!currentType || !currentType.startsWith('Content__')) return undefined;
        const match = /^Content__([^_]+(?:_[^_]+)*)__(.+)$/.exec(currentType);
        if (!match) return undefined;
        const [, bundleName, entityName] = match;
        return entities.find((e) => e.name === entityName && resolveBundleName(e) === bundleName);
    }, [currentType, entities, resolveBundleName]);

    const handlePickEntity = useCallback((entity: IEntity | null) => {
        if (!entity) {
            onChange(undefined, typePath);
            return;
        }
        const bundleName = resolveBundleName(entity);
        const contentType = `Content__${bundleName}__${entity.name}`;
        onChange(contentType, typePath);
        // NOTE: a stored filter is deliberately KEPT on a type change — same
        // house rule as WorkflowEntityFilterWidget ("editable data must never
        // disappear") and the vocabulary/allowedTerms precedent (a vocabulary
        // change doesn't clear the terms either). The chips render conditions
        // on now-unknown fields fine; the user prunes them in the dialog.
    }, [onChange, typePath, resolveBundleName]);

    const handleRawFilterChange = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        onChange(e.target.value || undefined, filterPath);
    }, [onChange, filterPath]);

    // Mount-scoped on purpose (WorkflowEntityFilterWidget precedent): the
    // verdict must not flip mid-edit — the raw editor would swap to the
    // builder the moment hand-typed JSON transiently becomes representable.
    // The hosting Form remounts per field switch and after every save, so the
    // verdict re-computes at the right boundaries.
    const [builderRepresentable] = useState<boolean>(() => isBuilderRepresentableFilter(currentFilter));

    // The filter builder renders the REAL `filter` field widget over a locally
    // constructed field definition: base = the declared `reference.filter`
    // settings definition (fieldType "filter" api-side), `filterSchema` = the
    // live selected type. `allowDataInput` opts the filter VALUES into
    // expression pills independent of the settings form.
    const filterSettingDefinition = (settingsField as IField & { fields?: Record<string, IField> }).fields?.filter;
    const widgetField = useMemo<IFieldFilter>(() => ({
        ...(filterSettingDefinition ?? settingsField),
        fieldType: 'filter',
        label: filterSettingDefinition?.label ?? 'Filter',
        optional: true,
        filterSchema: currentType,
        allowDataInput: true,
    } as IFieldFilter), [filterSettingDefinition, settingsField, currentType]);

    const handleBuilderChange = useCallback((next: unknown) => {
        onChange(typeof next === 'string' && next !== '' ? next : undefined, filterPath);
    }, [onChange, filterPath]);

    const renderFilterEditor = () => {
        // Nothing stored and no target picked: the builder has no schema to
        // offer and a raw JSON field would be noise — say what unlocks it.
        if (!currentType && !currentFilter) {
            return (
                <Typography variant="caption" color="text.secondary">
                    <T>{"Pick an entity first — the filter builder works on the entity's fields."}</T>
                </Typography>
            );
        }
        // No builder possible (stale filter without a type, or a value the
        // builder would not round-trip losslessly): keep the raw editor so
        // editable data never disappears.
        if (!currentType || !builderRepresentable) {
            return (<>
                {currentType && !builderRepresentable && (
                    <Typography variant="caption" color="text.secondary">
                        <T>{"This filter uses shapes the visual builder cannot represent — edit the raw value so nothing gets lost."}</T>
                    </Typography>
                )}
                <TextField
                    size="small"
                    placeholder="Optional filter (JSON, supports template expressions)…"
                    value={currentFilter}
                    onChange={handleRawFilterChange}
                    multiline
                    minRows={1}
                    maxRows={4}
                    fullWidth
                />
            </>);
        }
        // Schema-only declaration of the context keys the DESIGNED runtime
        // resolves the filter against (FieldReferenceDefault inside a record
        // form): the form's own values, the current user (always at the root)
        // and the host record where one exists. The designer's own form
        // contexts must not leak into the pill picker (ConfigContext
        // precedent: DefaultFilterSetting).
        return (
            <ConfigContext provides={[formValues, currentUser, contentId, contentValues]}>
                <FieldFilterChips
                    // Remount on a type change so FieldFilterChips drops its
                    // last-good-schema latch and loads the new filter schema.
                    key={currentType}
                    {...props}
                    field={widgetField}
                    value={currentFilter || null}
                    initialValue={null}
                    path={filterPath}
                    widget={props.widget as ComponentProps<typeof FieldFilterChips>['widget']}
                    onChange={handleBuilderChange}
                />
            </ConfigContext>
        );
    };

    return (
        <Box sx={{ my: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                <T>{settingsField.label}</T>
            </Typography>
            <Autocomplete<IEntity>
                size="small"
                options={entities}
                value={selectedEntity ?? null}
                onChange={(_, picked) => handlePickEntity(picked)}
                getOptionLabel={(e) => e.label || e.name}
                isOptionEqualToValue={(a, b) => String(a._hid) === String(b._hid)}
                renderInput={(params) => (
                    <TextField {...params} placeholder="Pick an entity to reference…" />
                )}
                renderOption={(p, e) => (
                    <li {...p} key={String(e._hid)}>
                        <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <Typography variant="body2" noWrap>{e.label || e.name}</Typography>
                            <Typography variant="caption" color="text.secondary" noWrap>
                                {`Content__${resolveBundleName(e)}__${e.name}`}
                            </Typography>
                        </Box>
                    </li>
                )}
                fullWidth
            />
            {renderFilterEditor()}
        </Box>
    );
}

function unwrap<T>(response: T[] | IListResponse<T> | undefined | null): T[] {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    return response.data ?? [];
}

export default ReferenceChooserButton;
