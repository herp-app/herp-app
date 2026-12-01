import type { IEntity, IFieldMultiple, IFieldReferenceBackwards, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Button, CircularProgress } from "herp-ui";
import { parseContentType } from 'herp-types';
import { FormGroup, FormHelperText } from '@mui/material';
import OutlinedFieldset from "../../../../forms/fieldsLayer/OutlinedFieldset";
import FieldFrame from "../../../FieldFrame";

import { Box } from '@mui/system';
import axios from 'axios';
import { useMemo, useState } from 'react';
import T, { useT } from '../../../../translation/Translation';
import NoteAddIcon from "@mui/icons-material/NoteAdd";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import ReferenceBackwardsSelectionModal from './ReferenceBackwardsSelectionModal';
import { getHid, getLabel, isOfType } from '../../../../../utils/helper';
import useConfiguration from '../../../../../utils/useConfiguration';
import { QUIET_FORBIDDEN } from '../../../../../utils/quietStatuses';
import { useFormInitialValues, useFormConfiguration } from '../../../../forms/formContext/FormContext';
import useContent from '../../../../../utils/useContent';
import ReferenceBackwardsItem from './ReferenceBackwardsItem';
import Config from '../../../../../Config';
import { useSystemLogMessage } from '../../../../systemLogMessages/SystemLogMessagesContext';
import { randomId } from '../../../../systemLogMessages/utils';
import HtmlComment from '../../../../../utils/HtmlComment';
import useSystemEvents from '../../../../../utils/socket/useSystemEvents';
import useDataContextResolver from '../../../../../app/dataContext/useDataContextResolver';
import { withoutUnresolved } from '../../../../../app/dataContext/unresolvedContext';
import { isFieldInputDisabled } from '../../../FieldUtils';
import { derivePopulatePaths } from '../../../../../utils/referenceTemplate';
import { useReferenceLabeller, widgetLabelTemplate } from '../../../../../utils/useReferenceLabel';

/**
 * @file Backwards-reference input widget that lists the referencing records and adds, removes, creates
 * or edits them through a view and forms in modals. Each record is named by the label override
 * (`labelTemplate`), else by its own label (`_label`); the list loads with the references its pills walk.
 */



export interface IReferenceBackwardsItem {
    name: string;
    value: string;
    values?: IValues;
}

export interface IFieldReferenceBackwardsViewFormConfiguration extends IValues {
    selectView?: string;
    createForm?: string;
    editForm?: string;
    /** Label override with pills of the referencing record; empty shows the record's own label. */
    template?: string;
    hideLabel?: boolean;
    /** Each referenced record as a plain row (default) or as a card. */
    itemDesign?: "plain" | "card";
    /** Hides the select-from-list action — the widget then offers only create/edit. */
    /** Seed values for the create form (field name → value/expression), resolved
     *  in the hosting form's data-context scope. */
    createDefaults?: IValues;
}

function FieldReferenceBackwardsViewForm(props: IFieldsInputWidgetProps<string | Array<string>, IFieldReferenceBackwards | IFieldMultiple<IFieldReferenceBackwards>, IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>>) {
    const t = useT();
    const {field, error, errorShow, widget, path } = props;
    // Which modal tab the per-action buttons open; undefined keeps it closed.
    const [openAction, setOpenAction] = useState<"select" | "create" | "edit" | undefined>(undefined);
    // The item whose edit button opened the modal's edit tab.
    const [editId, setEditId] = useState<string | undefined>(undefined);
    const { addMessage } = useSystemLogMessage();
    const initialValues = useFormInitialValues();
    const formConfiguration = useFormConfiguration();
    // A read-only list keeps the records that refer here, which still open for editing; adding,
    // creating and removing go.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const hid = initialValues._hid;
    const multipleField = isOfType<IFieldMultiple>(field, "items") ? field : undefined;
    const referenceField = isOfType<IFieldMultiple>(field, "items") ? field.items : field;

    // Resolve the configured create defaults HERE, not in the modal: the modal
    // opens its own data-context scope, and the expressions (e.g.
    // `{{context(formValues:/product)}}`) must resolve against the HOSTING
    // form's scope — mirroring how the forward widget resolves its filter.
    const { resolved: resolvedCreateDefaults, unresolved: unresolvedCreateDefaults } = useDataContextResolver(
        widget?.configuration.createDefaults,
        { currentPosition: path },
    );

    // Seed for the create form: the forward reference field always gets the
    // hosting record, plus any configured (resolved) create defaults. This way
    // a freshly created record is linked already while the form is being
    // filled — in-form consumers (filters, conditions) see the link live.
    const createSeedValues = useMemo<IValues>(() => {
        const seed: IValues = {
            _hid: "",
            [referenceField.reference.fieldKey]: referenceField.reference.field.startsWith("Field__multiple") ? [hid] : hid,
        };
        // A pill without a value seeds nothing (never its "Could not resolve …" placeholder).
        for (const [key, value] of Object.entries(withoutUnresolved(resolvedCreateDefaults, unresolvedCreateDefaults) ?? {})) {
            if (key === "_hid" || value === undefined || value === null || value === "") continue;
            seed[key] = value;
        }
        return seed;
    }, [referenceField.reference.fieldKey, referenceField.reference.field, hid, resolvedCreateDefaults, unresolvedCreateDefaults]);
    
    const referenceRef = parseContentType(referenceField.reference.type);
    const bundle = referenceRef?.bundle;
    const entity = referenceRef?.entity;
    // The action buttons name the referenced entity, not this field's label —
    // resolve it from the entity config, falling back to the field label.
    const { data: referencedEntity } = useConfiguration<IEntity>(bundle && entity ? `/entities/${bundle}/${entity}` : undefined, QUIET_FORBIDDEN);
    const entityLabel = referencedEntity?.label ?? field.label;
    // The label override names each record; the reference chains its pills walk are populated.
    const labelTemplate = widgetLabelTemplate(widget);
    const labelOf = useReferenceLabeller(labelTemplate);
    const populate = useMemo(() => derivePopulatePaths(labelTemplate), [labelTemplate]);
    const {data: values, refetch: reloadValues, isLoading} = useContent(
        hid ? `/content/${bundle}/${entity}` : undefined,
        {
            populate: populate.length > 0 ? populate : undefined,
            filter: {
                _hid: "",
                fields: {
                    [referenceField.reference.fieldKey]: {
                        $in: [hid]
                    },
                }
            }
        }
    );

    // Reload the values when items updated to keep the list up to date
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (updateEvent?.payload?.content.startsWith(referenceField.reference.type)) {
            reloadValues();
        }
    });
    
    const isAddable = (): boolean => {
        if (multipleField?.options?.max && multipleField.options.max === values?.length) {
            return false;
        }
        if (!multipleField && values && values?.length > 0) {
            return false;
        }

        return true;
    }

    /**
     * Adds the id of this content to the selected hid.
     * @param contentHid 
     */
    const saveContent = async (contentHid: string, mode: "add" | "remove" = "add") => {
        const fieldKey = referenceField.reference.fieldKey;
        
        try {
            const existingContent = await axios.get<IValues>(`${Config.backend_uri}/content/${bundle}/${entity}/${contentHid}`);
            let value: unknown = multipleField ? [] : undefined;

            if(existingContent.data[fieldKey]) {
                value = existingContent.data[fieldKey];
            }

            if (mode === "add") {
                if (Array.isArray(value)) {
                    // A record created through the seeded create form already
                    // carries the reference — never append the host hid twice.
                    value = value.includes(hid) ? value : [...value, hid];
                }

                if (!Array.isArray(value)) {
                    value = hid;
                }
            }

            if (mode === "remove") {
                if (Array.isArray(value)) {
                    value = value.filter(item => item !== hid);
                }
    
                // null empties the link; an absent key would keep it.
                if (!Array.isArray(value)) {
                    value = null;
                }
            }

            let toSave = {
                [referenceField.reference.fieldKey]: value,
            }
            
            const result = await axios.put(`${Config.backend_uri}/content/${bundle}/${entity}/${contentHid}`, toSave);

            addMessage({
                id: randomId(),
                title: t(mode === "add" ? "Add Reference" : "Remove Reference"),
                message: `${t(mode === "add" ? "Added reference to" : "Removed reference from")} ${getLabel(result.data)}`,
                category: "data",
                variant: "success",
                readableOnUi: true,
                source: "client",
                timestamp: new Date().toISOString(),
            });

        } catch (e: any) {
            // Error handled by global interceptor
        }
    }
    
    if (!(formConfiguration && formConfiguration.mode === "edit")) {
        // Same group and label as the ready state — a bare sentence without the
        // field's label is confusing.
        return <OutlinedFieldset
            id={getHid(field._hid)}
            required={!field.optional}
            label={!(widget && widget.configuration.hideLabel) ? <T>{field.label}</T> : undefined}
        >
            <FormHelperText><T>Save this Form first to add references here.</T></FormHelperText>
        </OutlinedFieldset>
    }

    return <div>
        <HtmlComment text="Input Widget: FieldReferenceBackwardsViewForm" />
        <FieldFrame
            mode="fieldset"
            id={getHid(field._hid)}
            error={errorShow && error ? true : false}
            required={!field.optional}
            label={!(widget && widget.configuration.hideLabel) ? field.label : undefined}
        >
            <Box sx={{display: "flex", alignItems: "center"}}>
                <Box sx={{flexGrow: 1 }}>
                    <>                    
                        {values?.data.map(item => <ReferenceBackwardsItem
                            key={getHid(item)} 
                            item={{
                                name: labelOf(item),
                                value: getHid(item), 
                                values: item,
                            }}
                            field={referenceField}
                            widget={widget}
                            onRemove={disabled ? undefined : (id) => {
                                saveContent(id, "remove");
                            }}
                            onEdit={widget?.configuration.editForm ? (id) => {
                                setEditId(id);
                                setOpenAction("edit");
                            } : undefined}
                        />)}
                    </>
                </Box>
                {isLoading ? <CircularProgress color="inherit" size={20} /> : null}
            </Box>
            <FormGroup aria-label="position" row>
                {!disabled && isAddable() && <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    {widget?.configuration.selectView && <Button
                        variant="outlined"
                        size="small"
                        startIcon={<PlaylistAddCheckIcon />}
                        onClick={() => setOpenAction("select")}
                    >
                        {values?.data.length
                            ? <T replace={{"%title%": t(entityLabel)}}>Select another %title% from the list</T>
                            : <T replace={{"%title%": t(entityLabel)}}>Select %title% from the list</T>}
                    </Button>}
                    {widget?.configuration.createForm && <Button
                        variant="outlined"
                        size="small"
                        startIcon={<NoteAddIcon />}
                        onClick={() => setOpenAction("create")}
                    >
                        <T replace={{"%title%": t(entityLabel)}}>Create new %title%</T>
                    </Button>}
                </Box>}
                { errorShow && <FormHelperText>{error ? <T>{error}</T> : ""}</FormHelperText>}
            </FormGroup>
        </FieldFrame>

        <ReferenceBackwardsSelectionModal
            open={openAction !== undefined}
            initialAction={openAction}
            title={`Select a ${field.label}`}
            handleClose={() => {
                setOpenAction(undefined);
                setEditId(undefined);
            }}
            configuration={widget ? widget.configuration : {_hid: ""}}
            onSelect={async (val) => {
                await saveContent(val);
                setOpenAction(undefined);
                setEditId(undefined);
                reloadValues();
            }}
            onEdited={() => {
                // The edited record already references the host — no re-link.
                setOpenAction(undefined);
                setEditId(undefined);
                reloadValues();
            }}
            editContentId={editId}
            seedValues={createSeedValues}
            referenceBackwardsField={referenceField}
        />
    </div>

}

export default FieldReferenceBackwardsViewForm;