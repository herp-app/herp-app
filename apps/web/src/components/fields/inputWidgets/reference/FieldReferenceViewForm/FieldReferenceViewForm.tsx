import type { IEntity, IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { FieldHighlight, Icon, IconButton, Tooltip } from "herp-ui";
import { parseContentType } from 'herp-types';
import React, { useEffect, useMemo, useRef } from 'react';
import { useT } from '../../../../translation/Translation';
import ReferenceSelectionModal from './ReferenceSelectionModal';
import InlineRecordForm from './InlineRecordForm';
import { useRecordFormPlacement } from './useRecordFormPlacement';
import { useMultipleList } from '../../multiple/multipleListContext';
import DisplayLoader from '../../../../displays/DisplayLoader';
import FieldReferenceDefault from '../FieldReferenceDefault';
import styles from './FieldReferenceViewForm.module.css';
import { getHid } from '../../../../../utils/helper';
import useConfiguration from '../../../../../utils/useConfiguration';
import { QUIET_FORBIDDEN } from '../../../../../utils/quietStatuses';
import useContentById, { isNotFoundError } from '../../../../../utils/useContentById';
import useSystemEvents from '../../../../../utils/socket/useSystemEvents';
import useDataContextResolver from '../../../../../app/dataContext/useDataContextResolver';
import { describeUnresolved } from '../../../../../app/dataContext/unresolvedContext';
import { fillValuesFromItem, parseFillFields, withoutFallbackConditions } from '../referenceWidgetHelpers';
import { isFieldInputDisabled } from '../../../FieldUtils';
import { useRecordDock } from '../../../../../app/modal/RecordWindow';
import { useInCentredModal } from '../../../../../app/modal/centredModalContext';
import { derivePopulatePaths } from '../../../../../utils/referenceTemplate';
import { useReferenceLabeller, widgetLabelTemplate } from '../../../../../utils/useReferenceLabel';

/**
 * @file Reference input widget with a list window: the search field every reference uses
 * (FieldReferenceDefault — type to search, pick a suggestion), with icon buttons at its end that open
 * the full list, editing the chosen record or creating a new one (not in a row of a list that creates
 * new records itself, `MultipleListContext`). Creating and editing with a small
 * form (`isCompactForm`: a few input fields, nothing nested) open the form right below the field
 * (`InlineRecordForm`); the full list and bigger forms open the record window, which on a page in a
 * tab docks as a column beside the page; the field is then ringed and says so below itself. A
 * configured display of the chosen record shows below the field. A pick, from the suggestions or the
 * window, fills the configured sibling fields (`fillFields`). The search field resolves the prefix and
 * suffix (context pills) and names the record by the label override (`template`), else by its own
 * label.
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
    /** Label override with pills of the referenced record; empty shows the record's own label. */
    template?: string;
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
    // The window docks as a column beside the page (RecordWindow): the field then says so while it is open.
    const recordDock = useRecordDock();
    const inCentredModal = useInCentredModal();
    const docked = recordDock !== null && !inCentredModal;
    // In a list that creates new records itself (its button below the rows), a row does not.
    const createsHere = !useMultipleList()?.createsNewItems;

    // Creating or editing: the action's form decides where it opens. A small form opens below the
    // field, a bigger one in the window; while it loads neither shows. A form that cannot be loaded
    // goes to the window, which says so.
    const formAction = openAction === "createForm" || openAction === "editForm" ? openAction : undefined;
    const actionFormId = formAction ? widget?.configuration?.[formAction] : undefined;
    const placement = useRecordFormPlacement(actionFormId, formAction === "editForm");
    const inlineOpen = placement.inline;
    const windowOpen = openAction === "selectView" || placement.window;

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
    // The label override names the picked record; the reference chains its pills walk are populated.
    const labelTemplate = widgetLabelTemplate(widget);
    const labelOf = useReferenceLabeller(labelTemplate);
    const populate = useMemo(() => derivePopulatePaths(labelTemplate), [labelTemplate]);
    const {data: loadedOption, refetch: reloadOption, isLoading, error: loadError} = useContentById(value ? value : undefined, populate.length > 0 ? {populate} : undefined);
    // The stored reference points to a record that no longer exists (404).
    const referenceMissing = isNotFoundError(loadError);
    const fieldValue: ReferenceOption | null = useMemo(() => loadedOption ? {
        name: labelOf(loadedOption),
        value: getHid(loadedOption), 
        values: loadedOption
    } : null, [loadedOption, labelOf]);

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


    if (!widget?.configuration) {
        return <>Widget configuration is missing</>
    }

    const previewDisplay = field.defaultInputWidget?.configuration.display as string | undefined;
    const entityName = t(entityLabel);
    const openWindow = (action: "selectView" | "createForm" | "editForm") => {
        setOpenAction(action);
        onFocus();
    };
    // A record saved in the window or below the field: it goes into the field and fills the siblings.
    const takeRecord = (val: string) => {
        setOpenAction(undefined);
        onBlur(val ? val : null);
        pendingFill.current = val && fillMappings.length > 0 ? val : undefined;
        onChange(val);
    };
    const closeWithout = () => {
        setOpenAction(undefined);
        onBlur(value);
    };
    // The field the docked window works for is ringed, so the way back to it is plain.
    const ringed = docked && windowOpen;

    const searchField = <FieldReferenceDefault
            {...(props as unknown as React.ComponentProps<typeof FieldReferenceDefault>)}
            hideLabel={!!widget.configuration.hideLabel}
            dropFallbackConditions
            onPicked={(picked) => {
                pendingFill.current = picked && fillMappings.length > 0 ? picked : undefined;
            }}
            actions={<span className={styles.actions}>
                {!disabled && widget.configuration.selectView && <Tooltip title={t("Choose $title from the full list", {"$title": entityName})}>
                    <IconButton size="small" onClick={() => openWindow("selectView")}><Icon name="manage_search" size="md" /></IconButton>
                </Tooltip>}
                {value && widget.configuration.editForm && <Tooltip title={t("Edit $title", {"$title": entityName})}>
                    <IconButton size="small" onClick={() => openWindow("editForm")}><Icon name="edit" size="md" /></IconButton>
                </Tooltip>}
                {!disabled && createsHere && widget.configuration.createForm && <Tooltip title={t("Create new $title", {"$title": entityName})}>
                    <IconButton size="small" onClick={() => openWindow("createForm")}><Icon name="add" size="md" /></IconButton>
                </Tooltip>}
            </span>}
            below={<>
                {ringed && <div className={styles.docked}>
                    <Icon name="vertical_split" size="sm" />
                    {openAction === "createForm"
                        ? t("Being created in the column on the right; saving fills this field.")
                        : openAction === "editForm"
                            ? t("Being edited in the column on the right.")
                            : t("Choose in the column on the right.")}
                </div>}
                {inlineOpen && actionFormId && <InlineRecordForm
                    key={formAction}
                    formId={actionFormId}
                    contentId={formAction === "editForm" && value ? value : undefined}
                    recordLabel={entityName}
                    onSaved={takeRecord}
                    onCancel={closeWithout}
                />}
                {!referenceMissing && previewDisplay && fieldValue?.values
                    ? <div className={styles.preview}><DisplayLoader displayId={previewDisplay} values={fieldValue.values} /></div>
                    : null}
            </>}
        />;

    return <>
        {ringed ? <FieldHighlight color="primary">{searchField}</FieldHighlight> : searchField}
        <ReferenceSelectionModal
            open={windowOpen}
            initialAction={openAction}
            title={t(`Select a {{t(${field.label})}}`)}
            recordLabel={entityName}
            handleClose={closeWithout}
            configuration={widget.configuration}
            onChange={takeRecord}
            value={value ? value : undefined}
            referenceFilter={field.reference?.filter && !referenceFilterError && referenceFilterWaitsFor.length === 0 ? effectiveReferenceFilter : undefined}
            referenceFilterError={referenceFilterError}
            referenceFilterWaitsFor={referenceFilterWaitsFor}
        />
    </>
}

// Can drop its own label for a left label row, like the search field it builds on.
FieldReferenceViewForm.labelPlacement = 'inherit' as const;

export default FieldReferenceViewForm;