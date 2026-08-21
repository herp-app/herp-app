import type { IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { IFieldDynamicDocumentValues } from 'herp-types';
import { Box, FormHelperText, Typography } from '@mui/material';
import React, { useCallback, useMemo, useRef } from 'react';
import T, { useT } from '../../../translation/Translation';
import Form from '../../../forms/Form';
import useConfiguration from '../../../../utils/useConfiguration';
import { useFormField } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';

interface IConfiguration extends IValues {
    /** Shown while the reference that carries the schema is still empty. */
    emptyHint?: string;
}

/**
 * The INSTANCE half of the dynamic-document pair: renders the fields a
 * REFERENCED record defines — e.g. a variant filling the properties its product
 * declares.
 *
 * The schema is not part of this form's schema (it only exists at runtime), so
 * the values cannot be rendered through `FieldsLayer` the way a FieldDocument
 * does: those sub-paths have no form state. Instead the resolved schema drives
 * an embedded `<Form>` that owns its editing state, and its values are written
 * back as this field's value — the same arrangement the schema manager uses.
 *
 * The backend does the same resolution independently (see the field's `prepare`),
 * so what is validated on save never depends on what the browser fetched.
 */
function FieldDynamicDocumentValuesDefault(
    props: IFieldsInputWidgetProps<IValues, IFieldDynamicDocumentValues, IFieldWidget<IConfiguration>>,
) {
    const t = useT();
    const { field, path, value, widget, onChange, onFocus, onBlur, focusingUsers, editedUsers, error, errorShow } = props;

    const { referenceField, schemaField } = field.schemaSource ?? { referenceField: '', schemaField: '' };

    // The reference lives next to this field, so its form path is ours with the
    // last segment swapped — that also works for a values field nested in a
    // document, not just at the top level.
    const referencePath = useMemo(() => [...path.slice(0, -1), referenceField].join('.'), [path, referenceField]);
    const referenceState = useFormField(referencePath);
    const sourceHid = getHid(referenceState?.value) || (referenceState?.value ? String(referenceState.value) : '');

    // The EFFECTIVE schema comes from the server: it composes the source record's
    // own entries with whatever they inherit (e.g. a product extending its
    // product type). Resolving that chain here would mean three requests and a
    // second implementation of a rule the backend already applies on save.
    const [, sourceBundle, sourceEntity] = sourceHid.includes('.')
        ? sourceHid.split('.')[0].split('__')
        : [];
    const schemaUrl = sourceHid.includes('.') && sourceBundle && sourceEntity && schemaField
        ? `/content/${sourceBundle}/${sourceEntity}/${sourceHid}/schema/${schemaField}`
        : undefined;
    const { data: resolved, isFetching } = useConfiguration<{ schema?: ISchema }>(schemaUrl);

    const schema = useMemo<ISchema | undefined>(() => {
        const effective = resolved?.schema;
        if (!effective || typeof effective !== 'object') return undefined;
        return Object.keys(effective).length > 0 ? effective : undefined;
    }, [resolved]);

    /**
     * Seed for the embedded form — captured per resolved schema. Feeding our own
     * updates back in would re-seed it on every keystroke and fight the caret.
     */
    const seedRef = useRef<{ key?: string; values?: IValues }>({});
    const seedKey = `${sourceHid}:${schema ? Object.keys(schema).join(',') : ''}`;
    if (seedRef.current.key !== seedKey) {
        seedRef.current = { key: seedKey, values: (value && typeof value === 'object' ? { ...value } : {}) as IValues };
    }

    const handleChange = useCallback((values: IValues) => {
        if (!schema) return;
        // Only keys the resolved schema declares — the form echoes seeded keys
        // (`_hid` among them), which have no business in the stored values.
        const next: Record<string, unknown> = {};
        for (const key of Object.keys(schema)) {
            if (key in values) next[key] = (values as Record<string, unknown>)[key];
        }
        // Always a map, never null: a null value is read as "reset" when the
        // collaboration document re-validates, which drops the key and
        // desynchronises every client from then on.
        onChange(next, path);
    }, [schema, onChange, path]);

    const showError = !!error && errorShow;

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <Box
                component="fieldset"
                onFocus={onFocus}
                onBlur={(event: React.FocusEvent<HTMLElement>) => {
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    onBlur(value, path);
                }}
                sx={{
                    width: '100%', m: 0, minWidth: 0,
                    border: 1, borderColor: showError ? 'error.main' : 'divider', borderRadius: 1,
                    px: 1.5, pt: 0.5, pb: 1.5,
                }}
            >
                <Box
                    component="legend"
                    sx={{ px: 0.5, display: 'flex', alignItems: 'center', gap: 1, color: showError ? 'error.main' : 'text.secondary', fontSize: '0.75rem' }}
                >
                    {field.label ? t(field.label) : null}
                    <FieldFocusingUsers focusing={focusingUsers} />
                </Box>

                {!sourceHid && (
                    <Typography variant="body2" sx={{ py: 1, color: 'text.secondary' }}>
                        {widget?.configuration?.emptyHint || <T>Select the referenced record first.</T>}
                    </Typography>
                )}

                {sourceHid && !schema && (
                    <Typography variant="body2" sx={{ py: 1, color: 'text.secondary' }}>
                        {isFetching ? <T>Loading…</T> : <T>The referenced record defines no fields yet.</T>}
                    </Typography>
                )}

                {schema && (
                    <Form
                        key={seedKey}
                        name={`dynamicValues_${path.join('_')}`}
                        hid={`Field__dynamicDocumentValues.values.${path.join('_')}`}
                        schema={schema}
                        values={seedRef.current.values}
                        onChange={handleChange}
                        publishContext={false}
                        showSaveButton={false}
                    />
                )}
            </Box>
            {showError && <FormHelperText error sx={{ mx: 1.75 }}>{error}</FormHelperText>}
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldDynamicDocumentValuesDefault;
