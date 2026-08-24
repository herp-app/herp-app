import type { IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { IFieldDynamicDocumentValues } from 'herp-types';
import { Box, FormHelperText, Typography } from '@mui/material';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { cloneDeep, isEqual } from 'lodash';
import T, { useT } from '../../../translation/Translation';
import Form from '../../../forms/Form';
import useConfiguration from '../../../../utils/useConfiguration';
import { useFormField } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import OutlinedFieldset from '../../../forms/fieldsLayer/OutlinedFieldset';

interface IConfiguration extends IValues {
    /** Shown while the reference that carries the schema is still empty. */
    emptyHint?: string;
    /**
     * Copy a referenced record's values as editable defaults while this
     * field is still empty — e.g. an order position starting from the values
     * of the record it references. Both entries must be set for the prefill
     * to apply; without them the widget behaves exactly as before.
     */
    defaultsFrom?: {
        /** Sibling reference field (same schema level) naming the source record. */
        referenceField?: string;
        /** Field on the source record whose values map is copied. */
        valuesField?: string;
    };
}

/**
 * The stored map without the `_hid` the outer document machinery may attach —
 * only the remaining keys count as content, e.g. for the "still empty" test.
 */
function withoutHid(values: IValues): Record<string, unknown> {
    const { _hid: _ignored, ...rest } = values as Record<string, unknown>;
    return rest;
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
    const { field, path, value, widget, onChange, onFocus, onBlur, focusingUsers, editedUsers, error, errorShow, formConfiguration } = props;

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
    const { data: resolved, isFetching, isError } = useConfiguration<{ schema?: ISchema }>(
        schemaUrl,
        // Attribute definitions edited in this same session (e.g. on the
        // product) must reach this widget: the configuration cache never
        // invalidates on its own (staleTime Infinity), so this query opts out
        // and refetches on every widget mount; a changed reference refetches
        // via the changed query key. Without this, `handleChange` would filter
        // the stored values through an outdated schema and silently drop the
        // values of newly added attributes.
        { staleTime: 0, refetchOnMount: 'always' },
    );

    const schema = useMemo<ISchema | undefined>(() => {
        const effective = resolved?.schema;
        if (!effective || typeof effective !== 'object') return undefined;
        return Object.keys(effective).length > 0 ? effective : undefined;
    }, [resolved]);

    /**
     * What the embedded form currently reflects — set when we seed it and again
     * when it hands values up. An incoming value equal to this is our own echo
     * travelling back through the outer form; anything else came from another
     * collaborator.
     */
    const appliedRef = useRef<IValues>({} as IValues);

    /**
     * Seed for the embedded form, replaced only when the resolved schema changes
     * or when a value arrives that we did not send. Following the value prop
     * outright would re-seed on every keystroke and fight the caret.
     *
     * Re-seeding remounts the form, which must not happen while this user is
     * typing — and cannot: the outer form's focus guard withholds remote values
     * for a field focused here (the collaboration `setRenderedFields` action).
     */
    const seedRef = useRef<{ key?: string; values: IValues; revision: number }>({ values: {} as IValues, revision: 0 });
    const seedKey = `${sourceHid}:${schema ? Object.keys(schema).join(',') : ''}`;
    const incoming = (value && typeof value === 'object' ? value : {}) as IValues;

    if (seedRef.current.key !== seedKey || !isEqual(incoming, appliedRef.current)) {
        seedRef.current = { key: seedKey, values: { ...incoming }, revision: seedRef.current.revision + 1 };
        appliedRef.current = incoming;
    }

    const handleChange = useCallback((values: IValues) => {
        if (!schema) return;
        // Only keys the resolved schema declares — the form echoes seeded keys
        // (`_hid` among them), which have no business in the stored values.
        const next: Record<string, unknown> = {};
        for (const key of Object.keys(schema)) {
            if (key in values) next[key] = (values as Record<string, unknown>)[key];
        }
        // Recorded before it goes up, so the value coming back is recognised as
        // our own and does not re-seed the form mid-edit.
        appliedRef.current = next as IValues;
        // Always a map, never null: a null value is read as "reset" when the
        // collaboration document re-validates, which drops the key and
        // desynchronises every client from then on.
        onChange(next, path);
    }, [schema, onChange, path]);

    // ------------------------------------------------------------------
    // Prefill: while this field is still empty, a second sibling reference
    // can provide editable defaults — the referenced record's own values
    // map is copied through the resolved schema and committed like any
    // other change. Without the configuration none of this runs.
    // ------------------------------------------------------------------
    const defaultsFrom = widget?.configuration?.defaultsFrom;
    const prefillReferenceField = typeof defaultsFrom?.referenceField === 'string' ? defaultsFrom.referenceField : '';
    const prefillValuesField = typeof defaultsFrom?.valuesField === 'string' ? defaultsFrom.valuesField : '';

    // Read like the schemaSource sibling above: same level, last path
    // segment swapped for the configured reference field.
    const prefillReferencePath = useMemo(
        () => [...path.slice(0, -1), prefillReferenceField].join('.'),
        [path, prefillReferenceField],
    );
    const prefillReferenceState = useFormField(prefillReferencePath);
    const prefillSourceValue = prefillReferenceField && prefillValuesField ? prefillReferenceState?.value : undefined;
    const prefillSourceHid = getHid(prefillSourceValue) || (prefillSourceValue ? String(prefillSourceValue) : '');

    const [, prefillBundle, prefillEntity] = prefillSourceHid.includes('.')
        ? prefillSourceHid.split('.')[0].split('__')
        : [];
    const prefillUrl = prefillSourceHid.includes('.') && prefillBundle && prefillEntity
        ? `/content/${prefillBundle}/${prefillEntity}/${prefillSourceHid}`
        : undefined;
    const { data: prefillRecord, isFetching: prefillFetching, isError: prefillError } = useConfiguration<IValues>(
        prefillUrl,
        // Defaults must mirror the record as it is NOW — the configuration
        // cache never invalidates on its own (see the schema query above).
        { staleTime: 0, refetchOnMount: 'always' },
    );

    /**
     * The last defaults THIS widget committed, and from which record. The
     * dividing line between "still the untouched prefill" — replaced when the
     * prefill reference points at a different record — and "the user's data",
     * which is never touched again for the rest of this mount.
     */
    const lastPrefillRef = useRef<{ sourceHid: string; values: Record<string, unknown> } | undefined>(undefined);

    useEffect(() => {
        if (!prefillUrl || !prefillValuesField || !schema) return;
        // Only settled, fresh data: a failed fetch simply skips the prefill
        // (never degrades the widget), an in-flight one may still serve a
        // stale cache entry.
        if (isFetching || prefillFetching || prefillError || !prefillRecord) return;
        // Guards read the refs, not a render closure — `appliedRef` is
        // updated synchronously by `handleChange`, so a value the user typed
        // while the fetch was in flight is always visible here.
        const own = withoutHid(appliedRef.current);
        const last = lastPrefillRef.current;
        // The user diverged from what we committed (even by clearing
        // fields): their values are never touched again.
        if (last && !isEqual(own, last.values)) return;
        // Eligible: nothing entered yet, or still exactly the previous
        // record's prefill while the reference now names a different record.
        if (Object.keys(own).length > 0 && !(last && last.sourceHid !== prefillSourceHid)) return;
        const source = prefillRecord[prefillValuesField];
        if (!source || typeof source !== 'object' || Array.isArray(source)) return;
        // Only keys the resolved schema declares (the same filter
        // `handleChange` applies), never null/undefined entries. Cloned so
        // the form never shares objects with the query cache.
        const defaults: Record<string, unknown> = {};
        for (const key of Object.keys(schema)) {
            const entry = (source as Record<string, unknown>)[key];
            if (entry !== null && entry !== undefined) defaults[key] = cloneDeep(entry);
        }
        if (Object.keys(defaults).length === 0) return;
        lastPrefillRef.current = { sourceHid: prefillSourceHid, values: defaults };
        if (isEqual(defaults, own)) return; // the new record carries identical values
        // Committed like a foreign change, deliberately NOT via
        // `handleChange`: the value travels up through the outer form and
        // comes back unequal to `appliedRef`, which re-seeds the embedded
        // form (see the seed block above) — one mechanism both shows and
        // stores the defaults, and the echo of this commit is then
        // recognised as our own.
        onChange(defaults, path);
        // `value` re-runs the guards when the outer value changes (the commit
        // echo, a collaborator's edit); the effect reads the fresher
        // `appliedRef` instead of the prop itself.
    }, [prefillUrl, prefillValuesField, prefillSourceHid, prefillRecord, prefillFetching, prefillError, schema, isFetching, onChange, path, value]);

    const showError = !!error && errorShow;

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <OutlinedFieldset
                id={field._hid?.toString()}
                error={showError}
                required={!field.optional}
                onFocus={onFocus}
                onBlur={(event: React.FocusEvent<HTMLElement>) => {
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    onBlur(value, path);
                }}
                label={<Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                    {field.label ? t(field.label) : null}
                    <FieldFocusingUsers focusing={focusingUsers} />
                </Box>}
            >

                {!sourceHid && (
                    <Typography variant="body2" sx={{ py: 1, color: 'text.secondary' }}>
                        {widget?.configuration?.emptyHint || <T>Select the referenced record first.</T>}
                    </Typography>
                )}

                {/* A reference value that yields no resolvable hid is a
                    configuration or data problem, not an empty definition. */}
                {sourceHid && !schemaUrl && (
                    <Typography variant="body2" color="error" sx={{ py: 1 }}>
                        <T>The reference value could not be read, so no fields can be resolved.</T>
                    </Typography>
                )}

                {schemaUrl && !schema && (
                    isError && !resolved
                        ? (
                            <Typography variant="body2" color="error" sx={{ py: 1 }}>
                                <T>The field definitions could not be loaded.</T>
                            </Typography>
                        )
                        : (
                            <Typography variant="body2" sx={{ py: 1, color: 'text.secondary' }}>
                                {isFetching ? <T>Loading…</T> : <T>The referenced record defines no fields yet.</T>}
                            </Typography>
                        )
                )}

                {schema && (
                    <Form
                        key={`${seedKey}#${seedRef.current.revision}`}
                        name={`dynamicValues_${path.join('_')}`}
                        hid={`Field__dynamicDocumentValues.values.${path.join('_')}`}
                        schema={schema}
                        values={seedRef.current.values}
                        onChange={handleChange}
                        publishContext={false}
                        showSaveButton={false}
                        // The embedded form has REPLACE semantics: handleChange
                        // rebuilds the whole map from the payload. Without
                        // emitInvalidValues a transiently invalid field (e.g.
                        // "abc" typed into a number) would be omitted and its
                        // stored value silently deleted; the invalid value is
                        // still rejected by the save-time validation, which
                        // resolves the same schema server-side.
                        configuration={{
                            emitInvalidValues: true,
                            ...(formConfiguration?.mode !== undefined ? { mode: formConfiguration.mode } : {}),
                        }}
                        // The embedded form is this widget's own input surface,
                        // so the host form's data-input scope applies to it
                        // (see the dataInputScope forwarding rule).
                        allowDataInput={formConfiguration?.allowDataInput}
                        dataInputScope={formConfiguration?.dataInputScope}
                    />
                )}
                {field.description && (
                    <FormHelperText>
                        <T>{field.description}</T>
                    </FormHelperText>
                )}
                {showError && <FormHelperText error>{error}</FormHelperText>}
            </OutlinedFieldset>
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldDynamicDocumentValuesDefault;
