import type { ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import generateTemporaryHid from '../../../../utils/generateTemporaryHid';
import { ConfigContext } from '../../../../app/dataContext/ConfigContext';
import { contentId, contentValues, formValues, hostContext, type ContextContract } from 'herp-context';
import u from "../../../../ui/layout/utils.module.css";

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * Header-title override editor. A single data-input enabled string field so
 * the user can interpolate values from the surrounding runtime context
 * (`formValues` for forms, `contentValues` for displays) via the standard
 * pill picker. The resolved expression overrides the section-header title;
 * an empty value falls back to the config's label at render time.
 *
 * Kept as its own inner `<Form>` (instead of folding the field into the
 * metadata settings form) so only this field gets the pill editor — the
 * label / name / bundle fields keep their normal inputs.
 */
export function HeaderTitleSetting({
    value, onChange, contextKey,
}: {
    value: string;
    onChange: (next: string) => void;
    /** Runtime context the pill picker should offer paths from. */
    contextKey: 'formValues' | 'contentValues';
}) {
    const actionRef = useRef<FormActionRef>(null);

    const schema = useMemo<ISchema>(() => ({
        headerTitle: {
            _hid: generateTemporaryHid('Field__string'),
            type: 'field',
            fieldType: 'string',
            bundle: BUNDLE,
            name: 'headerTitle',
            label: 'Header title',
            optional: true,
        } as unknown as ISchema[string],
    }), []);

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__HeaderTitleSetting__' as unknown as IValues['_hid'],
        headerTitle: value ?? '',
    } as unknown as IValues), [value]);

    // The host record key (formValues for forms, contentValues for displays),
    // plus contentId and the host's declared hostContext keys.
    const configContracts = useMemo<ContextContract[]>(
        () => [contextKey === 'formValues' ? formValues : contentValues, contentId, hostContext],
        [contextKey],
    );

    return (
        <Box sx={{ mt: 2 }}>
            <Text variant="subtitle2"><T>Header title</T></Text>
            <Text className={`${u.block} ${u.mb1}`} variant="caption" color="muted">
                <T>Override the section header title with an expression. Empty falls back to the label.</T>
            </Text>
            <ConfigContext provides={configContracts}>
            <Form
                hid="headerTitleSetting"
                name="headerTitleSetting"
                schema={schema}
                values={initialValues}
                actionRef={actionRef}
                allowDataInput
                // Editor-internal — keep its own values out of the data-context
                // chain so the pill picker doesn't offer them back.
                publishContext={false}
                onChange={(next) => {
                    onChange(typeof next.headerTitle === 'string' ? next.headerTitle : '');
                }}
            />
            </ConfigContext>
        </Box>
    );
}
