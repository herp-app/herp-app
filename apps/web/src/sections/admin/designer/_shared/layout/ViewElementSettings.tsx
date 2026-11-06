import type { IElementViewVariant, ISchema, IValues, IView } from 'herp-types';
import { contentTypeOf } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getBundleName, getHid, isHidOrTempId } from '../../../../../utils/helper';
import { DefaultFilterSetting } from '../DefaultFilterSetting';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { action, contentId, contentValues, formValues, hostContext } from 'herp-context';

/**
 * @file Settings panel of the `view` slot-element variant: the picked View and its settings.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * Settings panel for the `view` slot-element variant. Renders a single
 * `FieldReference` for the View pick — going through the regular Form
 * pipeline gives the standard reference-picker UI (View & Form widget,
 * filter-by-bundle, etc.) for free.
 *
 * `filterOverride` is intentionally left out for now; a richer
 * filter-builder slots in once we land it without touching the variant's
 * persistence shape.
 */
export function ViewElementSettings({
    value, onChange,
}: {
    value: IElementViewVariant;
    onChange: (next: IElementViewVariant) => void;
}) {
    const actionRef = useRef<FormActionRef>(null);

    // Resolve the referenced view's entity so the default-filter field can load
    // the matching filterable-fields schema (Content__bundle__entity).
    const viewHid = typeof value.viewReference === 'string'
        ? value.viewReference
        : value.viewReference ? getHid(value.viewReference) : '';
    const { data: viewDoc } = useConfiguration<IView>(
        isHidOrTempId(viewHid) ? `/views/${viewHid}` : undefined,
    );
    const contentType = useMemo<string | undefined>(() => {
        const entity = viewDoc?.entity;
        if (!entity || !entity.name || !entity.bundle) return undefined;
        return contentTypeOf(getBundleName(entity.bundle as never), entity.name);
    }, [viewDoc]);

    const schema = useMemo<ISchema>(() => ({
        viewReference: {
            _hid: generateTemporaryHid('Field__reference'),
            type: 'field',
            fieldType: 'reference',
            bundle: BUNDLE,
            name: 'viewReference',
            label: 'View',
            reference: { type: 'View' },
        } as unknown as ISchema[string],
    }), []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__ViewElementSettings__' as unknown as IValues['_hid'],
        viewReference: value.viewReference ?? '',
    } as unknown as IValues), [value.viewReference]);

    return (
        <Box sx={{ p: 1 }}>
            <Typography variant="subtitle2" sx={{ px: 1, pt: 1 }}>View Element</Typography>
            <ConfigContext provides={[formValues, contentValues, contentId, action, hostContext]}>
            <Form
                hid={'viewElementSettings'}
                name="viewElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                // Editor-internal — see TextElementSettings for the longer note.
                publishContext={false}
                onChange={(next) => {
                    const ref = next.viewReference;
                    const viewReference = typeof ref === 'string'
                        ? ref
                        : ref && typeof ref === 'object' && '_hid' in (ref as object)
                            ? String((ref as { _hid?: unknown })._hid ?? '')
                            : '';
                    onChange({ ...value, viewReference });
                }}
            />
            </ConfigContext>
            {value.viewReference && (
                <Box sx={{ px: 1, mt: 2 }}>
                    <Typography variant="subtitle2" sx={{ mb: 1 }}>Default filter</Typography>
                    <DefaultFilterSetting
                        contentType={contentType}
                        value={value.defaultFilter ?? ''}
                        onChange={(next) => onChange({ ...value, defaultFilter: next || undefined })}
                    />
                </Box>
            )}
        </Box>
    );
}
