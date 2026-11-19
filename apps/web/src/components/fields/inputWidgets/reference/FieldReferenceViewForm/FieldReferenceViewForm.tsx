import type { IEntity, IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Button, CircularProgress } from "herp-ui";
import { parseContentType } from 'herp-types';
import { InputAdornment, FormGroup, FormHelperText, Typography } from '@mui/material';
import OutlinedFieldset from "../../../../forms/fieldsLayer/OutlinedFieldset";

import { Box } from '@mui/system';
import React, { useEffect, useMemo, useRef } from 'react';
import FieldEditedUsers from '../../../../forms/fieldsLayer/FieldEditedUsers';
import T, { useT } from '../../../../translation/Translation';
import EditIcon from '@mui/icons-material/Edit';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import ReferenceSelectionModal from './ReferenceSelectionModal';
import FieldFocusingUsers from '../../../../forms/fieldsLayer/FieldFocusingUsers';
import DisplayLoader from '../../../../displays/DisplayLoader';
import { getHid, getLabel } from '../../../../../utils/helper';
import useConfiguration from '../../../../../utils/useConfiguration';
import { QUIET_FORBIDDEN } from '../../../../../utils/quietStatuses';
import useContentById, { isNotFoundError } from '../../../../../utils/useContentById';
import { has } from 'lodash';
import useSystemEvents from '../../../../../utils/socket/useSystemEvents';
import useDataContextResolver from '../../../../../app/dataContext/useDataContextResolver';
import { describeUnresolved } from '../../../../../app/dataContext/unresolvedContext';
import { fillValuesFromItem, parseFillFields, withoutFallbackConditions } from '../referenceWidgetHelpers';
import { isFieldInputDisabled } from '../../../FieldUtils';

/**
 * @file Reference input widget that selects the referenced record through a view and creates or edits
 * it through forms, each in a modal.
 */

export interface ReferenceOption {
    name: string;
    value: string;
    values?: IValues;
}

export interface IFieldReferenceViewFormConfiguration extends IValues {
    selectView?: string;
    createForm?: string;
    editForm?: string;
    labelField?: string;
    hideLabel?: boolean;
    /** `target=source` pairs (line/comma separated): sibling fields filled
     *  from the selected item, e.g. `product=product` on a variant picker. */
    fillFields?: string;
}

function FieldReferenceViewForm(props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget<IFieldReferenceViewFormConfiguration>>) {
    const t = useT();
    const {value, field, onChange, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, widget, path, formConfiguration } = props;
    // A read-only reference keeps its record, which still opens for editing; picking another or
    // creating one goes.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    // Which configured action the modal opens on; undefined keeps it closed.
    // Set directly by the per-action buttons so the modal's chooser step is skipped.
    const [openAction, setOpenAction] = React.useState<"selectView" | "createForm" | "editForm" | undefined>(undefined);

    // The action buttons name the referenced entity ("Select a Product from the
    // list"), not this field's label — resolve it from `reference.type`. Only
    // `Content__<bundle>__<entity>` types have an entity endpoint; anything else
    // falls back to the field label.
    const referenceRef = field.reference?.type ? parseContentType(field.reference.type) : undefined;
    const entityUrl = referenceRef
        ? `/entities/${referenceRef.bundle}/${referenceRef.entity}`
        : undefined;
    const { data: referencedEntity } = useConfiguration<IEntity>(entityUrl, QUIET_FORBIDDEN);
    const entityLabel = referencedEntity?.label ?? field.label;

    // The reference filter resolves HERE, not in the modal: the modal opens its
    // own data-context scope, and a relative path (e.g. `../product` on an
    // embedded position) needs this field's own position. The resolved filter
    // goes into the select view as an always-appended base filter; while it
    // cannot resolve (the pill's `error:` case, e.g. no product picked yet) the
    // list is BLOCKED instead of silently unfiltered. A pill with an EMPTY
    // `defaultValue:` instead drops just its condition — the list is then
    // unfiltered on purpose (pick a variant without choosing the product).
    const {resolved: resolvedReferenceFilter, error: referenceFilterError, fallbackPaths, unresolved: unresolvedReferenceFilter} = useDataContextResolver(
        field.reference?.filter ? JSON.parse(field.reference.filter) : undefined,
        { currentPosition: path },
    );
    // A pill without any fallback of its own (only the "Could not resolve …"
    // placeholder) blocks the list as well — the placeholder is no value.
    const referenceFilterWaitsFor = useMemo(() => describeUnresolved(unresolvedReferenceFilter), [unresolvedReferenceFilter]);
    const effectiveReferenceFilter = useMemo(
        () => withoutFallbackConditions(resolvedReferenceFilter, fallbackPaths),
        [resolvedReferenceFilter, fallbackPaths],
    );
    const [populate, setPopulate] = React.useState<string[]>([]);
    const {data: loadedOption, refetch: reloadOption, isLoading, error: loadError} = useContentById(value ? value : undefined, {populate});
    // The stored reference points to a record that no longer exists (404).
    const referenceMissing = isNotFoundError(loadError);
    const fieldValue: ReferenceOption | null = useMemo(() => loadedOption ? {
        name: getLabel(loadedOption, widget.configuration.labelField), 
        value: getHid(loadedOption), 
        values: loadedOption
    } : null, [loadedOption, widget.configuration.labelField]);

    // try auto populate based on strings from labelField
    if (widget?.configuration?.labelField){
        for (const label of widget?.configuration?.labelField.split(",")) {
            if (!has(loadedOption, label)) {
                const populateToAdd = label.split(".").slice(0, -1).join(".").trim();
                if (populateToAdd && !populate.includes(populateToAdd)) {
                    setPopulate(populate => ([...populate, populateToAdd]));
                }
            }
        }
    }

    // When value changes reload
    useEffect(() => {
        if ((fieldValue && fieldValue.value === value) || referenceMissing) {
            return;
        }
        reloadOption();
    }, [value, reloadOption, fieldValue, referenceMissing]);

    // `fillFields`: after a selection in the modal, once the selected item is
    // loaded, its configured values go to the sibling fields (the variant's
    // product fills the position's product). Only user selections fill —
    // never a value that merely arrived with the record.
    const fillMappings = useMemo(() => parseFillFields(widget?.configuration?.fillFields), [widget?.configuration?.fillFields]);
    const pendingFill = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (!pendingFill.current || !loadedOption || getHid(loadedOption) !== pendingFill.current) return;
        pendingFill.current = undefined;
        for (const write of fillValuesFromItem(loadedOption, fillMappings, path)) {
            onChange(write.value, write.fieldPath);
        }
    }, [loadedOption, fillMappings, path, onChange]);

    // When content updates then reload new values
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (updateEvent && updateEvent.payload?.content !== value) {
            return;
        }
        reloadOption();
    });


    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    if (!widget?.configuration) {
        return <>Widget configuration is missing</>
    }

    return <>
        <OutlinedFieldset
            id={getHid(field._hid)}
            error={errorShow && error ? true : false}
            required={!field.optional}
            label={!widget.configuration.hideLabel ? <T>{field.label}</T> : undefined}
        >
            <Box sx={{display: "flex", alignItems: "center"}}>
                <Box sx={{flexGrow: 1 }}>
                    <>
                    {referenceMissing && <Typography color="warning.main"><T>The referenced record no longer exists.</T> ({value})</Typography>}
                    {!referenceMissing && field.defaultInputWidget?.configuration.display &&  fieldValue?.values && <DisplayLoader displayId={ field.defaultInputWidget.configuration.display as string} values={fieldValue.values} />}
                    {!referenceMissing && !field.defaultInputWidget?.configuration.display && <Typography>{fieldValue?.name}</Typography>}
                    </>
                </Box>
                {isLoading && value ? <CircularProgress color="inherit" size={20} /> : null}
                <FieldFocusingUsers focusing={focusingUsers} />
            </Box>

            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
                {!disabled && widget.configuration.selectView && <Button
                    variant="outlined"
                    size="small"
                    startIcon={<PlaylistAddCheckIcon />}
                    onClick={() => {setOpenAction("selectView"); onFocus();}}
                >
                    {value
                        ? <T replace={{"%title%": t(entityLabel)}}>Select another %title% from the list</T>
                        : <T replace={{"%title%": t(entityLabel)}}>Select %title% from the list</T>}
                </Button>}
                {value && widget.configuration.editForm && <Button
                    variant="outlined"
                    size="small"
                    startIcon={<EditIcon />}
                    onClick={() => {setOpenAction("editForm"); onFocus();}}
                >
                    <T replace={{"%title%": t(entityLabel)}}>Edit %title%</T>
                </Button>}
                {!disabled && widget.configuration.createForm && <Button
                    variant="outlined"
                    size="small"
                    startIcon={<NoteAddIcon />}
                    onClick={() => {setOpenAction("createForm"); onFocus();}}
                >
                    <T replace={{"%title%": t(entityLabel)}}>Create new %title%</T>
                </Button>}
            </Box>
            <FormGroup aria-label="position" row>
                {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                { errorShow && <FormHelperText>{error ? <T>{error}</T> : ""}</FormHelperText>}
            </FormGroup>
        </OutlinedFieldset>
        <FieldEditedUsers editors={editedUsers} />
        <ReferenceSelectionModal
            open={openAction !== undefined}
            initialAction={openAction}
            title={t(`Select a {{t(${field.label})}}`)}
            handleClose={() => {
                setOpenAction(undefined);
                onBlur(value);
            }}
            configuration={widget.configuration}
            onChange={(val) => {
                setOpenAction(undefined);
                onBlur(val ? val : null);
                pendingFill.current = val && fillMappings.length > 0 ? val : undefined;
                onChange(val);
            }}
            value={value ? value : undefined}
            referenceFilter={field.reference?.filter && !referenceFilterError && referenceFilterWaitsFor.length === 0 ? effectiveReferenceFilter : undefined}
            referenceFilterError={referenceFilterError}
            referenceFilterWaitsFor={referenceFilterWaitsFor}
        />
    </>
}

export default FieldReferenceViewForm;