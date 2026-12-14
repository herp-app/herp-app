import type { FieldPath, IField, IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { InputAdornment, Grid, IconButton, FormGroup, FormHelperText } from '@mui/material';
import { Button, Icon } from 'herp-ui';
import OutlinedFieldset from "../../../forms/fieldsLayer/OutlinedFieldset";

import red from '@mui/material/colors/red';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import { useFormActions } from '../../../forms/formContext/FormContext';
import RemoveIcon from '@mui/icons-material/Remove';
import T,  { useT } from '../../../translation/Translation';
import { useCallback, useMemo, useState } from 'react';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import HtmlComment from '../../../../utils/HtmlComment';
import { Masonry } from '@mui/lab';
import { getHid } from '../../../../utils/helper';
import useFieldAffixes from '../../useFieldAffixes';
import type { IFieldReferenceViewFormConfiguration } from '../reference/FieldReferenceViewForm/FieldReferenceViewForm';
import ReferenceListCreate from '../reference/FieldReferenceViewForm/ReferenceListCreate';
import { MultipleListContext, type MultipleListInfo } from './multipleListContext';
import styles from './FieldMultipleDefault.module.css';

/**
 * @file Default input widget of a multiple field: the items with add, reorder and remove.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them. A list of references
 * whose item widget has a create form (a customer's addresses) creates new records itself: a
 * "Create new Address" button (new-record icon) beside "Add a Address" (list icon: pick an existing
 * one) — `ReferenceListCreate`, the form below the list or in the record window — adds the saved
 * record as a new item, and the rows leave out their own create button (`MultipleListContext`).
 * While the form is open below the list the add button stays, below the form.
 */

interface IFieldMultipleDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    hideItemsLabel?: boolean;
    sortable?: boolean;
    columns?: number;
    /** Override the input widget used for each item (FieldWidget hid or object).
     *  Empty → each item falls back to its own default input widget. */
    itemWidget?: IFieldWidget | string;
}

export default function FieldMultipleDefault (props: IFieldsInputWidgetProps<Array<unknown>, IFieldMultiple, IFieldWidget<IFieldMultipleDefaultConfiguration>>) {
    const t = useT();
    const { field, path, value, schemaPath, error, errorShow, overrides, widget, formConfiguration } = props;
    // A read-only list keeps its items; they are read-only themselves (FieldReadOnlyContext).
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const items = field.items as IField;
    const numberOfElements = useMemo(() => value ? value.length : 0, [value]);
    const formActions = useFormActions();
    const overrideProps = getOverrides("TextField", overrides, path);

    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    const columns = widget?.configuration?.columns ? widget.configuration.columns : 1;

    // A list of references whose item widget can create a record creates new items itself.
    const itemWidgetSetting = widget?.configuration?.itemWidget ?? items.defaultInputWidget;
    const itemWidgetConfiguration = typeof itemWidgetSetting === 'object' ? itemWidgetSetting.configuration as IFieldReferenceViewFormConfiguration | undefined : undefined;
    const createsNewItems = items.fieldType === 'reference' && !!itemWidgetConfiguration?.createForm;
    const listInfo = useMemo<MultipleListInfo>(() => ({ createsNewItems }), [createsNewItems]);
    const [creating, setCreating] = useState(false);
    const addCreated = useCallback((hid: string) => {
        formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: hid });
    }, [schemaPath, path, formActions]);

    const addElement = useCallback(() => {
        formActions.addValueToMultiple({ schemaPath, fieldPath: [...path] });
    }, [schemaPath, path, formActions]);

    const removeElement = (path: FieldPath) => {
        formActions.removeValueFromMultiple({ schemaPath, fieldPath: path });
    };

    const isItemRemovable = (index: number): boolean => {
        if (disabled) {
            return false;
        }
        if (field?.options?.min && index < field.options.min) {
            return false;
        }

        return true;
    }

    const isAddable = (): boolean => {
        if (disabled) {
            return false;
        }
        if (field?.options?.max && field.options.max === numberOfElements) {
            return false;
        }
        return true;
    }

    // Per-item input-widget override. When set, inject it as the items' default
    // input widget so each rendered item picks it up; when empty, items keep
    // their own default widget.
    const itemWidget = props.widget?.configuration?.itemWidget;
    const multipleSchema = useMemo<ISchema>(() => {
        let newMultipleSchema: ISchema = {};
        const itemField = itemWidget
            ? { ...(field.items as IField), defaultInputWidget: itemWidget } as IField
            : (field.items as IField);
        for (let index: number = 0; index < numberOfElements; index++) {
            newMultipleSchema[index.toString()] = itemField;
        }
        return newMultipleSchema;
    }, [numberOfElements, field.items, itemWidget]);

    const ListWrapper = useMemo(() => (props: {children: React.ReactElement}) => {
        return <Masonry columns={columns}>{props.children}</Masonry>
    }, [columns]);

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
                    <MultipleListContext.Provider value={listInfo}>
                    <FieldsLayer 
                        schema={multipleSchema} 
                        layoutElementId={field._hid} 
                        path={path} 
                        listWrapper={ListWrapper}
                        fieldWrapper={(props: {children: React.ReactElement, path: FieldPath}) => {
                            const {children, path} = props;
                            const index: number = Number(path[path.length - 1]);

                            return <Grid container>
                                        <HtmlComment text="Input Widget: FieldMultipleDefault FieldWrapper above" />

                                    <Grid item xs={12} sx={{
                                        position: "relative",
                                        "&:hover > button": {
                                            opacity: 1,
                                            transition: "opacity 300ms ease-in"
                                        }
                                    }}>
                                        {children}

                                        {isItemRemovable(index) && <IconButton 
                                            data-testid="button-remove" 
                                            aria-label="Remove"
                                            onClick={() => { removeElement(path)}}
                                            sx={{
                                                position: "absolute",
                                                fontSize: 2,
                                                width:  "25px",
                                                height: "25px",
                                                minHeight: "25px",
                                                minWidth: "25px",
                                                backgroundColor: red[700],
                                                color: "#fff",
                                                top: 0,
                                                right: 0,
                                                transform: `translate(12px, -12px)`,
                                                opacity: 0,
                                                transition: "opacity 300ms ease-out"
                                            }}
                                        >
                                            <RemoveIcon />
                                        </IconButton>}
                                    </Grid>
                                        
                            </Grid>
                        }}
                        overrides={overrides}    
                    />
                    </MultipleListContext.Provider>
                {isAddable() && <div className={styles.actions} data-creating={creating ? '' : undefined}>
                    <Button
                        variant="outlined"
                        className={styles.add}
                        startIcon={<Icon name={createsNewItems ? "playlist_add_check" : "add"} size="md" />}
                        onClick={addElement}
                    >
                        {t("Add a $item$", { "$item$": t(items.label) })}
                    </Button>
                    {createsNewItems && itemWidgetConfiguration && <ReferenceListCreate
                        configuration={itemWidgetConfiguration}
                        recordLabel={t(items.label)}
                        onCreated={addCreated}
                        onOpenChange={setCreating}
                    />}
                </div>}
                
                {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                { errorShow && <FormHelperText>{error ? t(error, {"$min": field?.options?.min ? field.options.min : field.optional ? 0 : 1, "$max": field?.options?.max ? field.options.max : 9999999999}) : ""}</FormHelperText>}
                <FormHelperText>
                    { field?.options?.max && numberOfElements === field.options.max && <T replace={{"$max": field.options.max}}>You reached the maximum of $max entries</T>}
                    { field?.options?.max && numberOfElements < field.options.max && <T replace={{"$num": numberOfElements, "$max": field.options.max}}>$num of $max entries</T>}
                </FormHelperText>
            </FormGroup>
        </OutlinedFieldset>
    </>;
}