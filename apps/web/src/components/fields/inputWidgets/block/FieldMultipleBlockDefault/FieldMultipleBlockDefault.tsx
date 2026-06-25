import type { IField, IFieldBlock, IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { InputAdornment, FormControl, FormLabel, FormGroup, FormHelperText, Box } from '@mui/material';
import { useFormActions } from '../../../../forms/formContext/FormContext';
import T,  { useT } from '../../../../translation/Translation';
import { useMemo } from 'react';
import { getOverrides } from '../../../FieldUtils';
import FieldMultipleBlockDefaultItem from './FieldMultipleBlockDefaultItem';
import FieldMultipleBlockDefaultSelector from './FieldMultipleBlockDefaultSelector';
import { Masonry } from '@mui/lab';
import HtmlComment from '../../../../../utils/HtmlComment';
import defaultValuesFromSchema from '../../../../../utils/defaultValuesFromSchema';
import { isOfType } from '../../../../../utils/helper';
import { applyBlockVariantInputWidgets } from '../blockVariantOverrides';

interface IFieldMultipleBlockDefaultConfiguration extends IValues {
    columns?: number;
    hideLabel?: boolean;
    /** Per-variant input-widget override. See `blockVariantOverrides.ts`. */
    variants?: Array<{ element: string; widget: string }>;
}

export default function FieldMultipleBlockDefault (props: IFieldsInputWidgetProps<Array<IValues>, IFieldMultiple, IFieldWidget<IFieldMultipleBlockDefaultConfiguration>>) {
    const t = useT();
    const { field, path, value, schemaPath, error, errorShow, overrides, widget } = props;
    const numberOfElements = useMemo(() => value ? value.length : 0, [value]);
    const formActions = useFormActions();
    const overrideProps = getOverrides("TextField", overrides, path);

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const columns = widget?.configuration?.columns ? widget.configuration.columns : 1;

    const addBlock = (selectedBlock: string) => {
        formActions.addValueToMultiple({ schemaPath, fieldPath: [...path] });

        formActions.setBlock({
            fieldPath: [...path, Object.keys(multipleSchema).length.toString()],
            selectedKey: selectedBlock,
        });

        let itemField = field.items;
        if (isOfType<IFieldBlock>(itemField, "fieldType", "block")) {
            const blockField = itemField.fields?.[selectedBlock];
            if (blockField && typeof blockField === 'object') {
                const defaultBlockValues = defaultValuesFromSchema({default: blockField} as ISchema);
                formActions.setValue({
                    fieldPath: [...path, Object.keys(multipleSchema).length.toString(), selectedBlock],
                    value: defaultBlockValues.default,
                });
            }
        }
    };

    const multipleSchema = useMemo<ISchema>(() => {
        let newMultipleSchema: ISchema = {}; 
        for (let index: number = 0; index < numberOfElements; index++) {
            newMultipleSchema[index.toString()] = field.items as IField;
        }
        return newMultipleSchema;
    }, [numberOfElements, field.items])

    return <>
        <HtmlComment text="Input Widget: FieldMultipleBlockDefault" />
        <FormControl 
                component="fieldset" 
                id={field._hid.toString()}  
                error={errorShow && error ? true : false} 
                sx={{
                    width: "100%",
                    mt: 2,
                    mb: 1,
                }}
            >
            {!widget?.configuration?.hideLabel && <FormLabel 
                component="legend" 
                required={field.optional ? false : true}
            >
                {overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
            </FormLabel>}
            <FormGroup aria-label="position" row>

                    <FieldMultipleBlockDefaultSelector
                        field={field}
                        numberOfElements={numberOfElements}
                        onBlockAdd={addBlock}
                    >
                        <Masonry columns={columns} spacing={2}>
                            {Object.keys(multipleSchema).map(indexNumber => {
                                const itemField = multipleSchema[indexNumber];
                                if (!itemField || typeof itemField !== 'object') return null;
                                const pathOfItem = [...path, indexNumber].join(".");
                                const blockSchema = applyBlockVariantInputWidgets(
                                    (itemField as IField & { fields?: ISchema }).fields ?? {},
                                    widget?.configuration?.variants,
                                );

                                return <Box
                                    key={indexNumber}
                                >
                                    <FieldMultipleBlockDefaultItem
                                        blockSchema={blockSchema}
                                        pathOfItem={pathOfItem}
                                        overrides={overrides}
                                        field={field}
                                        schemaPath={schemaPath.join(".")}
                                    />
                                </Box>
                            })}
                        </Masonry>
                    </FieldMultipleBlockDefaultSelector>



                {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}


                { errorShow && <FormHelperText>{error ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999}) : ""}</FormHelperText>}
                
                <FormHelperText>
                    { field?.options?.max && numberOfElements === field.options.max && <T replace={{"$max": field.options.max}}>You reached the maximum of $max entries</T>}
                    { field?.options?.max && numberOfElements < field.options.max && <T replace={{"$num": numberOfElements, "$max": field.options.max}}>$num of $max entries</T>}
                </FormHelperText>
            </FormGroup>

        </FormControl>
    </>;
}