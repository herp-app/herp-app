import type { IElementViewVariant, ISchema, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';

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
            <Form
                hid={'viewElementSettings'}
                name="viewElementSettings"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                dataInputScope={{
                    contextKeys: [/^formValues$/, /^contentValues$/, /^contentId$/, /^action$/],
                    excludeContextKeys: [/^__/],
                }}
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
        </Box>
    );
}
