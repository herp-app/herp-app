import type { ISchema, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import T from '../../../../components/translation/Translation';
import generateTemporaryHid from '../../../../utils/generateTemporaryHid';
import { ConfigContext } from '../../../../app/dataContext/ConfigContext';
import { contentId, contentValues, currentUser, formValues, hostContext } from 'herp-context';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * Editor for an always-appended default filter (placement-level or view-level).
 * Renders the reusable `filter` field (→ FieldFilterChips → FilterWidget) over
 * the target entity's filter schema, with data-input enabled so condition
 * values can reference the surrounding context (e.g.
 * `{{context(contentId:/contentId)}}`).
 *
 * `contentType` is the target entity content-type string
 * (`Content__{bundleName}__{entityName}`); the filter field loads its
 * filterable-fields schema from it. `value` / `onChange` carry the
 * JSON-serialized IFilter (empty string = no filter).
 */
export function DefaultFilterSetting({
    contentType, value, onChange, contextFields,
}: {
    contentType: string | undefined;
    value: string;
    onChange: (next: string) => void;
    /** Expose the app-context pseudo-fields (current user/roles/time) in the
     *  field picker. Visibility conditions are evaluated client-side so they can
     *  match these; server-side filters (views) must leave this off. */
    contextFields?: boolean;
}) {
    const actionRef = useRef<FormActionRef>(null);

    const schema = useMemo<ISchema>(() => ({
        defaultFilter: {
            _hid: generateTemporaryHid('Field__filter'),
            type: 'field',
            fieldType: 'filter',
            bundle: BUNDLE,
            name: 'defaultFilter',
            label: 'Default filter',
            optional: true,
            filterSchema: contentType ?? '',
            ...(contextFields ? { contextFields: true } : {}),
        } as unknown as ISchema[string],
    }), [contentType, contextFields]);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__DefaultFilterSetting__' as unknown as IValues['_hid'],
        defaultFilter: value || null,
    } as unknown as IValues), [value]);

    if (!contentType) {
        return (
            <Typography variant="caption" color="text.secondary">
                <T>Pick a view first to configure its filter.</T>
            </Typography>
        );
    }

    return (
        <Box>
            <ConfigContext provides={[contentId, contentValues, formValues, currentUser, hostContext]}>
            <Form
                // Key on the content type so the filter field remounts when the
                // target entity changes (its schema endpoint differs).
                key={contentType}
                hid="defaultFilterSetting"
                name="defaultFilterSetting"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                publishContext={false}
                onChange={(next) => onChange(typeof next.defaultFilter === 'string' ? next.defaultFilter : '')}
            />
            </ConfigContext>
        </Box>
    );
}
