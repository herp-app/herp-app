import type { IFieldReferenceViewFormConfiguration } from '../FieldReferenceViewForm/FieldReferenceViewForm';
import { Button } from "herp-ui";
import type { FieldPath, IEntity, IField, IFieldMultiple, IFieldReference, IFieldsInputWidgetProps, IFieldWidget } from 'herp-types';
import { parseContentType } from 'herp-types';
import { InputAdornment, FormGroup, FormHelperText, Box } from '@mui/material';
import OutlinedFieldset from "../../../../forms/fieldsLayer/OutlinedFieldset";

import { useState } from 'react';
import { useFormActions } from '../../../../forms/formContext/FormContext';
import NoteAddIcon from "@mui/icons-material/NoteAdd";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import T,  { useT } from '../../../../translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { QUIET_FORBIDDEN } from '../../../../../utils/quietStatuses';
import { useCallback } from 'react';
import { useMemo } from 'react';
import { getOverrides, isFieldInputDisabled } from '../../../FieldUtils';
import HtmlComment from '../../../../../utils/HtmlComment';
import FieldEditedUsers from '../../../../forms/fieldsLayer/FieldEditedUsers';
import FieldMultipleReferenceViewFormItem from './FieldMultipleReferenceViewFormItem';
import ReferenceSelectionModal from '../FieldReferenceViewForm/ReferenceSelectionModal';
import { getHid } from '../../../../../utils/helper';
import useFieldAffixes from '../../../useFieldAffixes';

/**
 * @file Input widget of a multiple field of references: selects the referenced records through a view
 * and creates or edits them through forms, each in a modal.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */


export default function FieldMultipleReferencesViewForm (props: IFieldsInputWidgetProps<string[], IFieldMultiple, IFieldWidget<IFieldReferenceViewFormConfiguration>>) {
    const t = useT();
    const { field, path, value, schemaPath, error, errorShow, overrides, widget, editedUsers, formConfiguration } = props;
    // A read-only list keeps its records, which still open for editing; adding, replacing and
    // removing go.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const items = field.items as IField;
    const numberOfElements = useMemo(() => value ? value.length : 0, [value]);
    const formActions = useFormActions();
    const overrideProps = getOverrides("TextField", overrides, path);
    // Which configured action the modal opens on; undefined keeps it closed.
    // Set directly by the per-action buttons so the modal's chooser step is skipped.
    const [openAction, setOpenAction] = useState<"selectView" | "createForm" | "editForm" | undefined>(undefined);
    const [editHid, setEditHid] = useState<string | undefined>(undefined);

    // The action buttons name the referenced entity, not this field's label —
    // resolve it from the item field's `reference.type`, falling back to the
    // item label for non-Content reference types.
    const itemsReferenceType = (items as IFieldReference).reference?.type;
    const referenceRef = itemsReferenceType ? parseContentType(itemsReferenceType) : undefined;
    const entityUrl = referenceRef
        ? `/entities/${referenceRef.bundle}/${referenceRef.entity}`
        : undefined;
    const { data: referencedEntity } = useConfiguration<IEntity>(entityUrl, QUIET_FORBIDDEN);
    const entityLabel = referencedEntity?.label ?? items.label;

    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    const addElement = useCallback((hidToAdd: string) => {
        setEditHid(undefined);
        if (value?.find(v => v === hidToAdd)) {
            return;
        }
        formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: hidToAdd });
    }, [schemaPath, path, formActions, value]);

    const editElement = useCallback((hidToEdit: string) => {
        const index = value?.findIndex(v => v === editHid);
        // `index && …` used to drop the FIRST entry (index 0 is falsy).
        if (index !== undefined && index >= 0) {
            setEditHid(undefined);
            formActions.setValue({ fieldPath: [...path, index.toString()], value: hidToEdit });
        }
    }, [path, formActions, value, editHid]);

    // Multi pick: the modal hands over the NEW full set. Apply it as a diff —
    // removals from the highest index down (so indexes stay valid), then the
    // additions — which keeps the collaboration patches granular.
    const applySelection = useCallback((hids: string[]) => {
        const current = value ?? [];
        const removals = current
            .map((hid, index) => ({ hid, index }))
            .filter(({ hid }) => !hids.includes(hid))
            .sort((a, b) => b.index - a.index);
        for (const { index } of removals) {
            formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
        }
        for (const hid of hids) {
            if (!current.includes(hid)) {
                formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: hid });
            }
        }
    }, [value, formActions, schemaPath, path]);

    const removeElement = (path: FieldPath) => {
        formActions.removeValueFromMultiple({ schemaPath, fieldPath: path });
    };

    const isItemRemovable = (index: number): boolean => {
        if (field?.options?.min && index < field.options.min) {
            return false;
        }

        return true;
    }

    const isAddable = (): boolean => {
        if (field?.options?.max && field.options.max === numberOfElements) {
            return false;
        }
        return true;
    }

    return <>
        <HtmlComment text="Input Widget: FieldMultipleDefault" />
        <OutlinedFieldset variant="group"
            id={getHid(field._hid)}
            error={errorShow && error ? true : false}
            required={!field.optional}
            label={!widget?.configuration?.hideLabel
                ? (overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>)
                : undefined}
        >
            <FormGroup aria-label="position" row>
                    <Box sx={{width: "100%"}}>
                        {value?.map((item, index) => (
                            <FieldMultipleReferenceViewFormItem
                                key={index}
                                hid={item}
                                widget={widget}
                                field={field.items as IFieldReference}
                                isRemovable={!disabled && isItemRemovable(index)}
                                onEdit={disabled && !widget.configuration.editForm ? undefined : (hid) => {
                                    setEditHid(hid);
                                    // Editing an entry means changing it in place — open the
                                    // edit form when configured, otherwise pick a replacement.
                                    setOpenAction(widget.configuration.editForm ? "editForm" : "selectView");
                                }}
                                onRemove={(hid) => {
                                    removeElement([...path, index.toString()]);
                                }}
                            />
                        ))}
                    </Box>

                {!disabled && isAddable() && <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    {widget.configuration.selectView && <Button
                        variant="outlined"
                        size="small"
                        startIcon={<PlaylistAddCheckIcon />}
                        onClick={() => setOpenAction("selectView")}
                    >
                        {numberOfElements > 0
                            ? <T replace={{"%title%": t(entityLabel)}}>Select another %title% from the list</T>
                            : <T replace={{"%title%": t(entityLabel)}}>Select %title% from the list</T>}
                    </Button>}
                    {widget.configuration.createForm && <Button
                        variant="outlined"
                        size="small"
                        startIcon={<NoteAddIcon />}
                        onClick={() => setOpenAction("createForm")}
                    >
                        <T replace={{"%title%": t(entityLabel)}}>Create new %title%</T>
                    </Button>}
                </Box>}
                
                {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                { errorShow && <FormHelperText>{error ? t(error, {"$min": field?.options?.min ? field.options.min : field.optional ? 0 : 1, "$max": field?.options?.max ? field.options.max : 9999999999}) : ""}</FormHelperText>}
                <FormHelperText>
                    { field?.options?.max && numberOfElements === field.options.max && <T replace={{"$max": field.options.max}}>You reached the maximum of $max entries</T>}
                    { field?.options?.max && numberOfElements < field.options.max && <T replace={{"$num": numberOfElements, "$max": field.options.max}}>$num of $max entries</T>}
                </FormHelperText>
            </FormGroup>
        </OutlinedFieldset>
        <FieldEditedUsers editors={editedUsers} />
        <ReferenceSelectionModal
            open={openAction !== undefined}
            initialAction={openAction}
            title={t(`Select a {{t(${field.label})}}`)}
            handleClose={() => {
                setOpenAction(undefined);
                setEditHid(undefined);
            }}
            configuration={widget.configuration}
            // Picking from the list selects MANY at once (the field's own
            // min/max bound the selection); replacing one entry stays single.
            multiple={!editHid}
            selection={{ min: field?.options?.min, max: field?.options?.max }}
            initialSelection={value ?? []}
            onApply={(hids) => {
                applySelection(hids);
                setOpenAction(undefined);
            }}
            onChange={(val) => {
                //Add
                if (!editHid) {
                    addElement(val);
                }
                // edit
                if (editHid) {
                    editElement(val);
                }
                setOpenAction(undefined);
            }}
            value={editHid}
        />
    </>;
}