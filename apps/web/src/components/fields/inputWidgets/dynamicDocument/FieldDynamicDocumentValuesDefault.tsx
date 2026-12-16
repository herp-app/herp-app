import type { FieldPath, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import type { IFieldDynamicDocumentValues } from 'herp-types';
import { hidType, parseContentType } from 'herp-types';
import { sortSchema } from 'herp-core';
import { Box, FormHelperText, IconButton, Tooltip } from '@mui/material';
import LinkIcon from '@mui/icons-material/Link';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { cloneDeep, isEqual } from 'lodash';
import T, { TranslationProvider, useT } from '../../../translation/Translation';
import Form from '../../../forms/Form';
import useConfiguration from '../../../../utils/useConfiguration';
import { useFormField, useFormInitialValues } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';
import defaultValuesFromSchema from '../../../../utils/defaultValuesFromSchema';
import pruneUnresolvedDefaults from '../../../../utils/pruneUnresolvedDefaults';
import useDataContextResolver from '../../../../app/dataContext/useDataContextResolver';
import { withoutUnresolved } from '../../../../app/dataContext/unresolvedContext';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import OutlinedFieldset from '../../../forms/fieldsLayer/OutlinedFieldset';
import useSystemEvents from '../../../../utils/socket/useSystemEvents';
import { isFieldInputDisabled } from '../../FieldUtils';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Default input widget of a dynamic-document values field: renders the attributes the source
 * record's effective schema defines, with defaults prefilled from a configured record.
 */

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
    // A read-only map shows its values read-only and writes nothing itself: no prefill, no restore.
    const disabled = isFieldInputDisabled(field, formConfiguration);

    const { referenceField, schemaField } = field.schemaSource ?? { referenceField: '', schemaField: '' };

    // The reference lives next to this field, so its form path is ours with the
    // last segment swapped — that also works for a values field nested in a
    // document, not just at the top level.
    const referencePath = useMemo(() => [...path.slice(0, -1), referenceField].join('.'), [path, referenceField]);
    const referenceState = useFormField(referencePath);
    // Schema defaults belong to NEW records only. An existing record whose
    // value map is empty (every attribute cleared) must open empty — the
    // embedded form would otherwise re-seed the defaults on every reopen and
    // a cleared value could never stay cleared.
    const hostInitialValues = useFormInitialValues();
    const isExistingRecord = Boolean(hostInitialValues?._hid);
    const sourceHid = getHid(referenceState?.value) || (referenceState?.value ? String(referenceState.value) : '');

    // The EFFECTIVE schema comes from the server: it composes the source record's
    // own entries with whatever they inherit (e.g. a product extending its
    // product type). Resolving that chain here would mean three requests and a
    // second implementation of a rule the backend already applies on save.
    const sourceRef = parseContentType(hidType(sourceHid));
    const schemaUrl = sourceRef?.bundle && sourceRef.entity && schemaField
        ? `/content/${sourceRef.bundle}/${sourceRef.entity}/${sourceHid}/schema/${schemaField}`
        : undefined;
    const { data: resolved, isFetching, isError, refetch: refetchSchema } = useConfiguration<{ schema?: ISchema, inheritedFrom?: string }>(
        schemaUrl,
        // Attribute definitions edited in this same session (e.g. on the
        // product) must reach this widget: the configuration cache never
        // invalidates on its own (staleTime Infinity), so this query opts out
        // with a short stale time (the content event below refreshes live); a
        // changed reference refetches via the changed query key. Without this, `handleChange` would filter
        // the stored values through an outdated schema and silently drop the
        // values of newly added attributes.
        { staleTime: 60_000 },
    );

    // A mounted form must also see definition edits that happen WHILE it is
    // open: refetch when the source record — or the parent it inherits from —
    // updates on the server. Without this, only a remount (reload) caught up.
    useSystemEvents(["content"], ["update"], (event) => {
        const updated = event.payload?.content;
        if (!updated || !sourceHid) return;
        if (updated === sourceHid || updated === resolved?.inheritedFrom) {
            void refetchSchema();
        }
    });

    const schema = useMemo<ISchema | undefined>(() => {
        const effective = resolved?.schema;
        if (!effective || typeof effective !== 'object') return undefined;
        // Explicit `order` per entry decides the form's field order — the
        // endpoint already sorts, but key order is not something to rely on.
        return Object.keys(effective).length > 0 ? sortSchema(effective) : undefined;
    }, [resolved]);
    /** The embedded form's schema: every field read-only while this map is (a form of its own does not inherit it). */
    const formSchema = useMemo<ISchema | undefined>(() => {
        if (!schema || !disabled) return schema;
        return Object.fromEntries(Object.entries(schema).map(([key, entry]) => [key, { ...entry, options: { ...(entry.options ?? {}), disabled: true } }])) as ISchema;
    }, [schema, disabled]);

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
        if (!schema || disabled) return;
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
    }, [disabled, schema, onChange, path]);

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

    const prefillRef = parseContentType(hidType(prefillSourceHid));
    const prefillUrl = prefillRef?.bundle && prefillRef.entity
        ? `/content/${prefillRef.bundle}/${prefillRef.entity}/${prefillSourceHid}`
        : undefined;
    const { data: prefillRecord, isFetching: prefillFetching, isError: prefillError, refetch: refetchPrefill } = useConfiguration<IValues>(
        prefillUrl,
        // Defaults must mirror the record as it is NOW — the configuration
        // cache never invalidates on its own (see the schema query above).
        { staleTime: 60_000 },
    );

    // Server-side edits of the prefill source must reach the chain indicator
    // (and a still-untouched prefill) without a remount.
    useSystemEvents(["content"], ["update"], (event) => {
        if (prefillSourceHid && event.payload?.content === prefillSourceHid) {
            void refetchPrefill();
        }
    });

    /**
     * The last defaults THIS widget committed, and from which record. The
     * dividing line between "still the untouched prefill" — replaced when the
     * prefill reference points at a different record — and "the user's data",
     * which is never touched again for the rest of this mount.
     */
    const lastPrefillRef = useRef<{ sourceHid: string; values: Record<string, unknown> } | undefined>(undefined);

    /**
     * The values the prefill SOURCE currently carries for this schema — only
     * declared keys, no null/undefined entries. Feeds the prefill effect AND
     * the chain indicator; NOT cloned here, cloning happens at commit time.
     */
    const sourceDefaults = useMemo<Record<string, unknown> | undefined>(() => {
        if (!prefillUrl || !prefillValuesField || !schema) return undefined;
        if (prefillFetching || prefillError || !prefillRecord) return undefined;
        const source = prefillRecord[prefillValuesField];
        if (!source || typeof source !== 'object' || Array.isArray(source)) return undefined;
        const defaults: Record<string, unknown> = {};
        for (const key of Object.keys(schema)) {
            const entry = (source as Record<string, unknown>)[key];
            if (entry !== null && entry !== undefined) defaults[key] = entry;
        }
        return Object.keys(defaults).length > 0 ? defaults : undefined;
    }, [prefillUrl, prefillValuesField, schema, prefillFetching, prefillError, prefillRecord]);

    /**
     * Chain state: `true` while every value the source carries matches this
     * record (a SUBSET match — the source may freeze only part of the schema,
     * additional own values are no deviation), `false` when deviating,
     * `undefined` when there is nothing to compare against (no source, no
     * carried values). Compared against the CURRENT source record, so it also
     * holds after a reload.
     */
    const linkedToSource = useMemo<boolean | undefined>(() => {
        if (!sourceDefaults) return undefined;
        const own = withoutHid(value ?? ({ _hid: '' } as IValues));
        return Object.entries(sourceDefaults).every(([key, entry]) => isEqual(own[key], entry));
    }, [sourceDefaults, value]);

    /** Re-applies the source's values — ONLY its keys, own extras stay.
     *  Without a key: all of them (the fieldset chain); with one: just that
     *  attribute (the per-row chain). */
    const restoreFromSource = useCallback((key?: string) => {
        if (!sourceDefaults || disabled) return;
        const next = { ...withoutHid(value ?? ({ _hid: '' } as IValues)) };
        for (const [entryKey, entry] of Object.entries(sourceDefaults)) {
            if (key !== undefined && entryKey !== key) continue;
            next[entryKey] = cloneDeep(entry);
        }
        // Committed like the prefill: up through the outer form, echoed back,
        // re-seeding the embedded form (see the seed block above).
        onChange(next, path);
    }, [disabled, sourceDefaults, value, onChange, path]);

    /**
     * Wraps each embedded form row with ITS chain state, so a deviation is
     * visible at the attribute that carries it — the fieldset chain only
     * aggregates. Rows for attributes the source does not freeze stay bare.
     */
    const attributeChainWrapper = useCallback(({ children, path: rowPath }: { children: React.ReactElement, path: FieldPath }) => {
        const key = rowPath[rowPath.length - 1];
        const sourceEntry = sourceDefaults?.[key];
        if (sourceEntry === undefined) return children;
        const own = withoutHid(value ?? ({ _hid: '' } as IValues))[key];
        const matches = isEqual(own, sourceEntry);
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                {matches ? (
                    <Tooltip title={t('Matches the referenced record.')}>
                        <Box component="span" sx={{ display: 'inline-flex' }}>
                            <LinkIcon fontSize="small" sx={{ color: 'success.main' }} />
                        </Box>
                    </Tooltip>
                ) : (
                    <Tooltip title={t('Deviates from the referenced record — click to restore this value.')}>
                        <IconButton size="small" sx={{ p: 0.25 }} disabled={disabled} onClick={() => restoreFromSource(key)}>
                            <LinkOffIcon fontSize="small" sx={{ color: 'action.active' }} />
                        </IconButton>
                    </Tooltip>
                )}
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>{children}</Box>
            </Box>
        );
    }, [sourceDefaults, value, restoreFromSource, t]);

    useEffect(() => {
        if (disabled) return;
        // Only settled, fresh data: a failed fetch simply skips the prefill
        // (never degrades the widget), an in-flight one may still serve a
        // stale cache entry — both leave `sourceDefaults` undefined.
        if (isFetching || !sourceDefaults) return;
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
        // Cloned so the form never shares objects with the query cache.
        const defaults: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(sourceDefaults)) {
            defaults[key] = cloneDeep(entry);
        }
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
    }, [disabled, sourceDefaults, prefillSourceHid, isFetching, onChange, path, value]);

    // ------------------------------------------------------------------
    // Schema defaults: the embedded form seeds them for a NEW record, but a
    // form reports its values only once the user touches it — so a position
    // whose attributes were left at their defaults carried none of them in
    // the outer form (nothing to calculate with, nothing saved). The seeded
    // defaults are therefore committed upward right away, the same way the
    // prefill is; a prefill, when configured and available, wins.
    // ------------------------------------------------------------------
    const schemaDefaults = useMemo<IValues | undefined>(() => {
        if (isExistingRecord || !schema) return undefined;
        const defaults = defaultValuesFromSchema(schema);
        return Object.keys(withoutHid(defaults)).length > 0 ? defaults : undefined;
    }, [isExistingRecord, schema]);
    const { resolved: resolvedSchemaDefaults, unresolved: unresolvedSchemaDefaults } = useDataContextResolver(schemaDefaults);
    /** The schema key the defaults were last committed for — once per schema. */
    const committedDefaultsRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        if (disabled) return;
        if (!schema || !schemaDefaults) return;
        // A configured prefill takes precedence: wait for it, and stand back
        // when it has values to offer.
        if (prefillUrl && (prefillFetching || sourceDefaults)) return;
        if (committedDefaultsRef.current === seedKey) return;
        // Only a still-empty value receives defaults — a value typed, echoed
        // back or brought by a collaborator stays.
        if (Object.keys(withoutHid(appliedRef.current)).length > 0 || Object.keys(withoutHid(incoming)).length > 0) return;
        // Pruned exactly like the embedded Form prunes its own seed (placeholder of
        // a pill without a value included), so the commit matches what it shows.
        const defaults = withoutHid(pruneUnresolvedDefaults(withoutUnresolved(resolvedSchemaDefaults, unresolvedSchemaDefaults) ?? schemaDefaults, schema));
        committedDefaultsRef.current = seedKey;
        if (Object.keys(defaults).length === 0) return;
        // The embedded form seeds exactly these values itself, so the commit is
        // recorded as our own: its echo must not re-seed (remount) the form.
        appliedRef.current = defaults as IValues;
        onChange(defaults, path);
    }, [disabled, schema, schemaDefaults, resolvedSchemaDefaults, unresolvedSchemaDefaults, prefillUrl, prefillFetching, sourceDefaults, seedKey, incoming, onChange, path]);

    const showError = !!error && errorShow;

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <OutlinedFieldset variant="group"
                id={getHid(field._hid) || undefined}
                error={showError}
                required={!field.optional}
                onFocus={onFocus}
                onBlur={(event: React.FocusEvent<HTMLElement>) => {
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    onBlur(value, path);
                }}
                label={<Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                    {field.label ? t(field.label) : null}
                    {linkedToSource === true && (
                        <Tooltip title={t('Values match the referenced record.')}>
                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>
                                <LinkIcon fontSize="small" sx={{ color: 'success.main' }} />
                            </Box>
                        </Tooltip>
                    )}
                    {linkedToSource === false && (
                        <Tooltip title={t('Deviating from the referenced record — click to restore its values.')}>
                            <IconButton size="small" sx={{ p: 0.25 }} disabled={disabled} onClick={() => restoreFromSource()}>
                                <LinkOffIcon fontSize="small" sx={{ color: 'action.active' }} />
                            </IconButton>
                        </Tooltip>
                    )}
                    <FieldFocusingUsers focusing={focusingUsers} />
                </Box>}
            >

                {!sourceHid && (
                    <Text className={u.py1} variant="body2" color="muted">
                        {widget?.configuration?.emptyHint || <T>Select the referenced record first.</T>}
                    </Text>
                )}

                {/* A reference value that yields no resolvable hid is a
                    configuration or data problem, not an empty definition. */}
                {sourceHid && !schemaUrl && (
                    <Text className={u.py1} variant="body2" color="error">
                        <T>The reference value could not be read, so no fields can be resolved.</T>
                    </Text>
                )}

                {schemaUrl && !schema && (
                    isError && !resolved
                        ? (
                            <Text className={u.py1} variant="body2" color="error">
                                <T>The field definitions could not be loaded.</T>
                            </Text>
                        )
                        : (
                            <Text className={u.py1} variant="body2" color="muted">
                                {isFetching ? <T>Loading…</T> : <T>The referenced record defines no fields yet.</T>}
                            </Text>
                        )
                )}

                {schema && (
                    // Reporting off: the embedded fields carry user-authored labels
                    // (attribute names), not UI strings. Translations still apply.
                    <TranslationProvider enabled={false}>
                    <Form
                        key={`${seedKey}#${seedRef.current.revision}`}
                        name={`dynamicValues_${path.join('_')}`}
                        hid={`Field__dynamicDocumentValues.values.${path.join('_')}`}
                        schema={formSchema ?? schema}
                        values={seedRef.current.values}
                        applySchemaDefaults={!isExistingRecord}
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
                        fieldWrapper={attributeChainWrapper}
                    />
                    </TranslationProvider>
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
