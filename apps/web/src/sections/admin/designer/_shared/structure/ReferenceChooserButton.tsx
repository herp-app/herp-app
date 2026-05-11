import type { IBundle, IEntity, IFieldsInputWidgetProps, IListResponse } from 'herp-types';
import {
    Autocomplete, Box, TextField, Typography,
} from '@mui/material';
import { useCallback, useMemo } from 'react';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useFormField } from '../../../../../components/forms/formContext/FormContext';

/**
 * Form-widget override for the `reference` schema-path of a FieldReference.
 *
 * The default form rendering exposes the inner `{ type, filter }` document
 * with naive widgets — `type` is declared with `meta: reference: Entity`,
 * so the user picks an Entity but the inner form atom stores the Entity hid.
 *
 * The persisted contract is different: `reference.type` is a content-type
 * string of shape `Content__<bundleName>__<entityName>` (see
 * `DisplayPreviewContentModal` for the canonical derivation, and
 * `FieldReferenceDefault.tsx` for downstream consumption). This override
 * picks an Entity, derives the content-type string, and writes it to the
 * INNER `reference.type` field via `onChange(value, [...path, 'type'])`.
 *
 * Why-inner: form atoms for the `reference` document field are flagged
 * `excluded: true` (see `generateFieldState.ts`), so writing to the
 * parent path is skipped at save time. The persisted output is built by
 * iterating the *inner* field atoms; that's where the value has to land.
 */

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
    }, [onChange, typePath, resolveBundleName]);

    const handleFilterChange = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        onChange(e.target.value || undefined, filterPath);
    }, [onChange, filterPath]);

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
            <TextField
                size="small"
                placeholder="Optional filter (JSON, supports template expressions)…"
                value={currentFilter}
                onChange={handleFilterChange}
                multiline
                minRows={1}
                maxRows={4}
                fullWidth
            />
        </Box>
    );
}

function unwrap<T>(response: T[] | IListResponse<T> | undefined | null): T[] {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    return response.data ?? [];
}

export default ReferenceChooserButton;
