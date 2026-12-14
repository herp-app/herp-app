import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IFilter, IValues } from 'herp-types';
import { Autocomplete, Button, Stack, Text } from 'herp-ui';
import React, { useMemo } from 'react';
import useDataContextResolver from '../../../../app/dataContext/useDataContextResolver';
import { describeUnresolved } from '../../../../app/dataContext/unresolvedContext';
import { getHid } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import useContentById, { isNotFoundError } from '../../../../utils/useContentById';
import useDebouncedValue from '../../../../utils/useDebouncedValue';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormActions } from '../../../forms/formContext/FormContext';
import T, { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';
import getRestPath from '../../../../utils/getRestPath';
import { Query } from "mingo";
import useSystemEvents from '../../../../utils/socket/useSystemEvents';
import type { ReferenceOption } from './referenceWidgetHelpers';
import { autoSearchLabelFields, buildReferenceSearchFilter, matchesReferenceFilter, referenceOptionValue, referenceSearchFields, withoutFallbackConditions, withRawValueOption } from './referenceWidgetHelpers';
import useFieldAffixes from '../../useFieldAffixes';
import { derivePopulatePaths } from '../../../../utils/referenceTemplate';
import { useReferenceEntities, useReferenceLabeller, widgetLabelTemplate } from '../../../../utils/useReferenceLabel';

/**
 * @file Default input widget of a reference field: a search field over the referenceable documents,
 * on herp-ui's Autocomplete. The options load when the list opens; typing searches the server (a
 * `$regex` on the label field), the selected record loads on its own so it always displays, and a
 * deleted or missing reference stays visible with a prefix. Like FieldStringDefault it honours the
 * label placement and renders compact in a `strip` wrapper, without the field description.
 * The selected record is checked against the reference filter also with its references as hids.
 * A field of one field type (`Field__dateOnly`) loads by its id too, through the fields endpoint.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 * The options and the selected record are named by the widget's label override (`labelTemplate`),
 * else by their own label (`_label`); the records load with the references its pills walk.
 * FieldReferenceViewForm builds on it:
 * it adds its window actions at the end (`actions`), a preview of the chosen record below (`below`),
 * hears of a pick (`onPicked`) and drops the conditions of empty-fallback filter pills
 * (`dropFallbackConditions`), as its list window does.
 */

/** The outer spacing classes of the herp-ui field root, as in FieldStringDefault. */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormal,
    dense: styles.spacingDense,
    none: undefined,
};

const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormalLabelled,
    dense: styles.spacingDenseLabelled,
    none: undefined,
};

export interface IFieldReferenceDefaultConfiguration extends IValues {
    /** Label override with pills of the referenced record; empty shows the record's own label. */
    template?: string;
    localFilter?: string;
}

/** What a widget building on the search field adds (FieldReferenceViewForm). */
export interface ReferenceSearchExtras {
    /** Buttons at the end of the field, after the suffix and the presence avatars. */
    actions?: React.ReactNode;
    /** Content below the field, e.g. a preview of the chosen record. */
    below?: React.ReactNode;
    /** Called with the stored value after the person picked (or cleared) a record. */
    onPicked?: (value: string | null) => void;
    /** A filter pill whose fallback is empty drops its condition instead of filtering on it. */
    dropFallbackConditions?: boolean;
    /** Hides the field's own label (the widget configuration's `hideLabel`). */
    hideLabel?: boolean;
}

function FieldReferenceDefault(props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget<IFieldReferenceDefaultConfiguration>> & ReferenceSearchExtras) {
    const t = useT();
    const {value, initialValue, field, onChange, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, widget, actions, below, onPicked, dropFallbackConditions } = props;
    const { prefix, suffix } = useFieldAffixes(field);
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    // A left label row labels the input (`<label htmlFor>`), so the widget drops its own label.
    const { externalLabel, compact } = useFieldPresentation();
    const [open, setOpen] = React.useState(false);
    const [showInvisible, setShowInvisible] = React.useState(false);
    // Search-as-you-type term. The option list is fetched capped (default
    // limit), so items beyond the cap are unreachable by client-side filtering
    // alone. We push a debounced term to the server as a `$regex` on the label
    // field(s) so any matching item is pulled in and becomes selectable.
    const [searchTerm, setSearchTerm] = React.useState("");
    const debouncedSearchTerm = useDebouncedValue(searchTerm.trim(), 300);
    const formActions = useFormActions();
    const {resolved: resolvedFilterRaw, error: resolveError, unresolved: unresolvedFilter, fallbackPaths} = useDataContextResolver(field.reference?.filter ? JSON.parse(field.reference.filter) : undefined, {
       currentPosition: path,
    });
    const resolvedFilter = useMemo(
        () => dropFallbackConditions ? withoutFallbackConditions(resolvedFilterRaw, fallbackPaths) : resolvedFilterRaw,
        [dropFallbackConditions, resolvedFilterRaw, fallbackPaths],
    );
    // A filter pill without a value holds only its "Could not resolve …"
    // placeholder: like an `error:` pill it blocks the options request (and
    // the check of the selected value) until it resolves.
    const filterWaitsFor = describeUnresolved(unresolvedFilter);
    const filterBlocked = !!resolveError || filterWaitsFor.length > 0;
    const {resolved: resolvedLocalFilter, error: resolveLocalFilterError} = useDataContextResolver(widget?.configuration?.localFilter ? JSON.parse(widget?.configuration?.localFilter) : undefined, {
       currentPosition: path,
    });


    // `valueKey` switches the STORED value from the item's hid to the
    // referenced BC's `values[valueKey]` (e.g. the workflow bundle/entity
    // NAME bindings); display and selection still resolve through the BC.
    const valueKey = field.options?.valueKey;

    // Load the currently selected content on its own (independently of the
    // capped/searched options list) so the selection stays displayable and is
    // never dropped just because it sits outside the fetched page. Falls back to
    // the initial value; also surfaces deleted infos. Hid storage only:
    // valueKey-stored values are plain BC values the by-id endpoints cannot
    // resolve — their display resolves from the options list / raw value.
    const selectedContentHid = !valueKey && (value || initialValue) ? getHid(value || initialValue) : undefined;
    // The label override names the records. The reference chains its pills walk
    // (`referencedContent:/company.name`) are populated for the selected record and the options.
    const labelTemplate = widgetLabelTemplate(widget);
    const labelOf = useReferenceLabeller(labelTemplate);
    const populate = useMemo(() => derivePopulatePaths(labelTemplate), [labelTemplate]);
    const {data: content, isFetching, error: contentError} = useContentById(selectedContentHid, populate.length > 0 ? { populate } : undefined);
    const referenceMissing = isNotFoundError(contentError);

    // Where to load all options
    let contentUrl = field.reference?.type ? getRestPath(field.reference.type) : undefined;

    // Load options list — only once the picker opens (or a search term is
    // active). The selected value displays through its own by-id fetch above,
    // so a form with many reference fields no longer fires one list request
    // per field the moment its schema arrives.
    const optionsWanted = open || !!debouncedSearchTerm;

    // Merge the reference filter with a server-side label search so typing
    // reaches items beyond the fetch cap (portable `$regex`/`$options` form —
    // see buildReferenceSearchFilter). The search looks at the direct (not
    // nested) fields the label template names: the widget's label override,
    // else the entity's default reference label (read only once the picker is
    // wanted). Nested paths stay on client-side filtering of the capped list.
    //
    // Without such fields the search had NO field to `$regex` on, so the term
    // was dropped from the filter, the query key never changed and the list
    // was only ever fetched ONCE — typing could not reach items beyond the
    // first page. Derive the field(s) from the loaded items instead: the same
    // auto label keys getLabel guesses. Latched only while NO term is active,
    // so a zero-hit search (empty page → nothing derivable) cannot un-derive
    // the field and oscillate between searched and unsearched fetches.
    const referenceType = field.reference?.type;
    const entityTypes = useMemo(() => (optionsWanted && referenceType ? [referenceType] : []), [optionsWanted, referenceType]);
    const entityTemplate = useReferenceEntities(entityTypes)[referenceType ?? '']?.template;
    const templateFields = referenceSearchFields({ widgetTemplate: labelTemplate, entityTemplate });
    const [autoLabelField, setAutoLabelField] = React.useState<string | undefined>(undefined);
    const searchFields = templateFields ?? autoLabelField;
    const requestFilter = useMemo<IFilter | undefined>(() => buildReferenceSearchFilter({
        base: resolvedFilter && !filterBlocked ? resolvedFilter as IFilter : undefined,
        term: debouncedSearchTerm,
        searchFields,
    }), [resolvedFilter, filterBlocked, debouncedSearchTerm, searchFields]);
    const {data: optionsList, refetch: reloadReferenceList, isFetching: optionsFetching} = useContent(
        (!filterBlocked && contentUrl) ? contentUrl  : undefined,
        {
            filter: requestFilter,
            populate: populate.length > 0 ? populate : undefined,
        },
        { enabled: !!contentUrl && !filterBlocked && optionsWanted },
    );
    const loading = isFetching || optionsFetching;

    // Derive/refresh the auto search field from the unsearched option page
    // (see the requestFilter comment above for why it is latched).
    React.useEffect(() => {
        if (templateFields || debouncedSearchTerm) {
            return;
        }
        const derived = autoSearchLabelFields(optionsList?.data);
        if (derived && derived !== autoLabelField) {
            setAutoLabelField(derived);
        }
    }, [templateFields, debouncedSearchTerm, optionsList, autoLabelField]);

    // Transform optionList to options array
    const [fieldValue, options, hasInvisibleOptions] = useMemo(() => {
        const localFilterQuery = new Query(resolvedLocalFilter ? resolvedLocalFilter : {});
        let visibleOptions = 0;
        // map options list to ReferenceOption type
        let options: Array<ReferenceOption> = [];
        if (optionsList?.data) {
            options = optionsList.data.map((item) => {
                const name: string = labelOf(item);

                let visible = true;
                if (widget?.configuration?.localFilter && !resolveLocalFilterError) {
                    visible = localFilterQuery.find([item]).count() > 0;
                    if (visible) {
                        visibleOptions++;
                    }
                }

                // The persisted option value: `values[valueKey]` when a
                // valueKey is configured (hid fallback), plain hid otherwise.
                return {name, value: referenceOptionValue(item, valueKey), key: getHid(item._hid), visible};
            });
        }

        // Keep the currently selected value present & displayable even when it
        // falls outside the fetched page (capped by the default limit or
        // narrowed by an active search term). Its content is loaded by id above,
        // independently of the list. A value whose content still satisfies the
        // reference filter is valid; deleted content is kept too (shown with a
        // "deleted" prefix).
        // A loaded record has its references as objects, the filter names them by hid.
        const referenceFilterFields = (!filterBlocked ? (resolvedFilter as IFilter | undefined)?.fields : undefined) ?? {};
        const selectedContentMatchesValue = !!(content && value && getHid(content) === value);
        const selectedValueValid = selectedContentMatchesValue &&
            (!!content!.deleted || matchesReferenceFilter(referenceFilterFields, content!));

        if (selectedValueValid && !options.some(o => o.value === getHid(content!))) {
            let name: string = labelOf(content!);
            if (content!.deleted) {
                name = t("deleted") + ": " + name;
            }
            options.push({name, value: getHid(content!._hid), key: getHid(content!._hid), visible: true});
        }

        // The stored reference points to a record that no longer exists (404):
        // keep it displayable with a "not found" prefix so the user sees what
        // was selected and can pick something else; never wipe it silently.
        if (referenceMissing && value && !valueKey) {
            const missingHid = getHid(value);
            if (missingHid && !options.some(o => o.value === missingHid)) {
                options.push({name: t("not found") + ": " + missingHid, value: missingHid, key: missingHid, visible: true});
            }
        }

        // valueKey mode: a stored value the loaded options do not contain
        // (legacy/unknown value, narrowed or still-loading list) stays
        // displayable as a raw synthetic option and is never wiped.
        options = withRawValueOption(options, value, valueKey);

        let fieldValue = null;
        if (value) {
            // In valueKey mode the stored value IS the option value (a plain
            // BC value like a name); getHid passes plain strings through, so
            // hid mode keeps its unwrapping.
            const storedValue = valueKey ? value : getHid(value);
            const foundOption = storedValue ? options.find(item => item.value === storedValue) : undefined;
            if (foundOption) {
                fieldValue = {name: foundOption.name, value: storedValue, key: storedValue, visible: true};
            } else if (!debouncedSearchTerm && selectedContentMatchesValue && !selectedValueValid) {
                // The value's own content loaded but no longer satisfies the
                // reference filter (e.g. a dependent filter changed) → clear it.
                // Deliberately narrow: never clear on missing/loading content or
                // while a search is only narrowing the visible options, so a valid
                // selection is never dropped. Never reached in valueKey mode
                // (no by-id content there — legacy values must survive).
                // Silent: no user emptied it, so a save does not send it as a clear (an
                // opened record must not lose a stored link without anyone touching it).
                setTimeout(() => {
                    formActions.setValue({ fieldPath: path, value: null, silent: true });
                }, 100);
            }
        }

        return [fieldValue, options, visibleOptions > 0];
    }, [content, referenceMissing, value, optionsList, labelOf, formActions, path, resolveLocalFilterError, resolvedLocalFilter, widget?.configuration?.localFilter, resolvedFilter, filterBlocked, debouncedSearchTerm, t, valueKey]);



    // LIsten to content update
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (updateEvent && updateEvent.payload?.content.startsWith(field.reference.type) && optionsList) {
            reloadReferenceList();
      }
    })

    const label = externalLabel ? undefined : t(field.label);
    const hideLabel = externalLabel || textFieldOverrides.props.hideLabel || props.hideLabel;
    const labelVisible = !!label && !hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";
    const invalid = !!(errorShow && error);
    const message = invalid && error ? t(error) : field.description && !compact ? t(field.description) : "";
    const helperText = referenceMissing || message || hasInvisibleOptions
        ? <Stack component="span" spacing={0}>
            {referenceMissing && <Text variant="caption" color="warning" component="span"><T>The referenced record no longer exists.</T></Text>}
            {message && <span>{message}</span>}
            {hasInvisibleOptions && <span>
                <Button size="small" onClick={() => setShowInvisible(inv => !inv)}><T>{showInvisible ? "Show preselected options" : "Show all options"}</T></Button>
            </span>}
        </Stack>
        : undefined;
    const storedValue = (option: ReferenceOption | null): string | null => option ? (valueKey ? option.value : getHid(option.value)) : null;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Autocomplete<ReferenceOption>
            id={getHid(field._hid)}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={hideLabel}
            placeholder={textFieldOverrides.props.placeholder}
            size={compact ? "small" : undefined}
            required={!field.optional}
            locked={isFieldInputDisabled(field, formConfiguration)}
            error={invalid}
            helperText={helperText}
            onOpen={() => {
                setOpen(true);
            }}
            onClose={() => {
                setOpen(false);
                // Drop the search term so the next open shows the full (capped)
                // list again; the selected value stays displayed via `value`.
                setSearchTerm("");
            }}
            onInputChange={(newInputValue, reason) => {
                // Only actual typing drives the server-side search. 'reset' fires
                // when a selection sets the input to its label, 'clear' on clear.
                if (reason === "input") {
                    setSearchTerm(newInputValue);
                } else if (reason === "clear") {
                    setSearchTerm("");
                }
            }}
            value={fieldValue}
            isOptionEqualToValue={(option, selected) => option.value === selected.value}
            getOptionLabel={(option) => option.name}
            getOptionKey={(option) => option.value}
            noOptionsText={resolveError ? resolveError
                : filterWaitsFor.length > 0 ? t("The filter of this list uses $values, which has no value here.", {"$values": filterWaitsFor.join(", ")})
                : t("No $reference to select.", {"$reference": field.label})}
            options={showInvisible ? options : hasInvisibleOptions ? options.filter(o => o.visible) : options}
            loading={loading}
            loadingText={t("Loading…")}
            startAdornment={prefix}
            endAdornment={<>
                {suffix}
                <FieldFocusingUsers focusing={focusingUsers} />
                {actions}
            </>}
            onBlur={() => { onBlur(storedValue(fieldValue)); }}
            onFocus={onFocus}
            // valueKey mode stores the option value as-is (the BC's
            // `values[valueKey]`, e.g. a name); hid mode keeps unwrapping
            // through getHid.
            onChange={(newValue) => { onBlur(newValue ? newValue.value : null); onChange(storedValue(newValue)); onPicked?.(storedValue(newValue)); }}
            openLabel={t("Show options")}
            clearLabel={t("Clear")}
        />
        {below}
    </FieldEditedUsersDefaultWrapper>
}

// Can drop its own label for a left label row: the container decides.
FieldReferenceDefault.labelPlacement = 'inherit' as const;

export default FieldReferenceDefault;