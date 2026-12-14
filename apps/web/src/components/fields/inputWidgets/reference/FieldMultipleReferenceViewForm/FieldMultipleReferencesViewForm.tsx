import type { IFieldReferenceViewFormConfiguration } from '../FieldReferenceViewForm/FieldReferenceViewForm';
import { Button, Icon } from "herp-ui";
import type { FieldPath, IEntity, IField, IFieldMultiple, IFieldReference, IFieldsInputWidgetProps, IFieldWidget } from 'herp-types';
import { parseContentType } from 'herp-types';
import { InputAdornment, FormGroup, FormHelperText, Box } from '@mui/material';
import OutlinedFieldset from "../../../../forms/fieldsLayer/OutlinedFieldset";

import { Fragment, useState } from 'react';
import { useFormActions } from '../../../../forms/formContext/FormContext';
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
import ReferenceListCreate from '../FieldReferenceViewForm/ReferenceListCreate';
import InlineRecordForm from '../FieldReferenceViewForm/InlineRecordForm';
import { useRecordFormPlacement } from '../FieldReferenceViewForm/useRecordFormPlacement';
import { useRecordDock } from '../../../../../app/modal/RecordWindow';
import { useInCentredModal } from '../../../../../app/modal/centredModalContext';
import styles from './FieldMultipleReferencesViewForm.module.css';
import { getHid } from '../../../../../utils/helper';
import useFieldAffixes from '../../../useFieldAffixes';

/**
 * @file Input widget of a multiple field of references: selects the referenced records through a view
 * and creates or edits them through forms. Choosing from the full list (several at once) opens the
 * record window (docked as a column beside the page in a tab), titled by what it does. Creating and
 * editing with a small form (`isCompactForm`) open the form right where the person works: a new record
 * below the list (`ReferenceListCreate`, "Create new …" beside "Select … from the list"), an edited
 * one right below its entry; bigger forms open the record window. While the window is docked the
 * list says so below itself. The prefix and suffix may hold context pills: useFieldAffixes resolves
 * them.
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
    const [openAction, setOpenAction] = useState<"selectView" | "editForm" | undefined>(undefined);
    // A new record's form is open below the list (its select button then stands below the form).
    const [creating, setCreating] = useState(false);
    const [editHid, setEditHid] = useState<string | undefined>(undefined);
    // Editing: a small edit form opens below its entry, a bigger one (and choosing) in the window.
    const editForm = widget.configuration.editForm;
    const placement = useRecordFormPlacement(openAction === "editForm" ? editForm : undefined, true);
    const editingBelow = openAction === "editForm" && placement.inline;
    const windowOpen = openAction === "selectView" || (openAction === "editForm" && placement.window);
    const recordDock = useRecordDock();
    const inCentredModal = useInCentredModal();
    const docked = recordDock !== null && !inCentredModal;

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
    const recordLabel = t(entityLabel);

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
                            <Fragment key={index}>
                            <FieldMultipleReferenceViewFormItem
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
                            {editingBelow && editForm && editHid === item && <InlineRecordForm
                                formId={editForm}
                                contentId={item}
                                recordLabel={recordLabel}
                                onSaved={(hid) => {
                                    editElement(hid);
                                    setOpenAction(undefined);
                                }}
                                onCancel={() => {
                                    setOpenAction(undefined);
                                    setEditHid(undefined);
                                }}
                            />}
                            </Fragment>
                        ))}
                    </Box>

                {!disabled && isAddable() && <div className={styles.actions} data-creating={creating ? '' : undefined}>
                    {widget.configuration.selectView && <Button
                        variant="outlined"
                        size="small"
                        className={styles.select}
                        startIcon={<Icon name="playlist_add_check" size="md" />}
                        onClick={() => setOpenAction("selectView")}
                    >
                        {numberOfElements > 0
                            ? t("Select another %title% from the list", {"%title%": recordLabel})
                            : t("Select %title% from the list", {"%title%": recordLabel})}
                    </Button>}
                    {widget.configuration.createForm && <ReferenceListCreate
                        configuration={widget.configuration}
                        recordLabel={recordLabel}
                        onCreated={addElement}
                        onOpenChange={setCreating}
                    />}
                </div>}
                {docked && windowOpen && <div className={styles.docked}>
                    <Icon name="vertical_split" size="sm" />
                    {openAction === "editForm" ? t("Being edited in the column on the right.") : t("Choose in the column on the right.")}
                </div>}
                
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
            open={windowOpen}
            initialAction={openAction}
            title={t(`Select a {{t(${field.label})}}`)}
            recordLabel={recordLabel}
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