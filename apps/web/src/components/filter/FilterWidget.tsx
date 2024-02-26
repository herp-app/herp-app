import { memo, useEffect, useMemo, useRef } from "react";
import { getUntrackedObject } from "react-tracked";
import { useDataContextById } from "../../app/dataContext/DataContext";
import { IValues } from "../../app/IApp";
import { ISchema } from "../fields/ISchema";
import Form from "../forms/Form";
import { FormActionRef } from "../forms/FormAction";
import { IFilter } from "./IFilter";
import { FormValidationModes } from "../forms/IForm";

interface IFilterFormSubmit extends IValues {
    filters: Array<IFilter>
}

type Props = {
    filterSchema: ISchema;
    onChange?: (filter: IFilter | undefined) => void;
    values?: IValues
}

let didInit = false;

function FilterWidget(props: Props) {
    const contextFilterValues = useDataContextById("filterValues");
    const initialValues = useRef<IValues>();
    const values = useMemo(() => {
        if (initialValues.current) return initialValues.current ;

        const untracked = getUntrackedObject(contextFilterValues);
        initialValues.current = untracked ? untracked : {_hid: ""};

        return {
            ...initialValues.current , 
            ...props.values,
            filters: [
                ...initialValues.current?.filters && Array.isArray(initialValues.current.filters) ? initialValues.current.filters : [],
                ...props?.values?.filters && Array.isArray(props.values.filters) ? props.values.filters : [],
            ]
        };
    }, [contextFilterValues, props.values]);
    return <FilterWidgetComponent {...props} values={values} />;
}

const FilterWidgetComponent = memo((props: Props) => {
    const {filterSchema, onChange, values} = props;
    const actionRef = useRef<FormActionRef>(null);
    const changeTimeout = useRef<NodeJS.Timeout>();
    const currentFilter = useRef<IFilter>();

    // Clear timeout when unmounting
    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    });

    const handleOnChange = (values: IValues) => {
        const filterSubmit = values as  IFilterFormSubmit;
        let filter: IFilter = {};

        // tackle all filters inside the array
        for (const filterObject of filterSubmit.filters) {

            // go through each field to filter
            fieldToFilterLoop: for (const [fieldPath, field] of Object.entries(filterObject)) {
                if (!field) {
                    continue;
                }

                if (Object.keys(field).length <= 0) {
                    continue;
                }

                for(const [, conditionValue] of Object.entries(field)) {
                    if (
                        conditionValue === undefined 
                        || conditionValue === null 
                        || (Array.isArray(conditionValue) && conditionValue.filter(item => item !== "").length === 0)
                    ) {
                        continue fieldToFilterLoop;
                    }
                }

                if (!filter[fieldPath.replaceAll("/", ".")]) {
                    filter[fieldPath.replaceAll("/", ".")] = field;
                }

                filter[fieldPath.replaceAll("/", ".")] = {
                    ...filter[fieldPath.replaceAll("/", ".")],
                    ...field,
                }
            }
        }

        currentFilter.current = filter;
        
        if (Object.keys(filter).length <= 0) {
            currentFilter.current = undefined;
        }
        
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
        changeTimeout.current = setTimeout(() => {
            if (onChange) onChange(currentFilter.current);
        }, 800);
    }

    if (!didInit) {
        didInit = true;
        if (values) {
            handleOnChange(values);
        }
    }


    return <>
        <Form
            hid={"Filter"}
            schema={{filters: filterSchema.filters}}
            name={"Filter"}
            actionRef={actionRef}
            values={values}
            onChange={handleOnChange}
            onSubmit={async (values, dispatch) => {
                const filterSubmit = values as  IFilterFormSubmit;
                let filter: IFilter = {};
                for (const filterObject of filterSubmit.filters) {
                    for (const [fieldPath, field] of Object.entries(filterObject)) {
                        filter[fieldPath.replaceAll("/", ".")] = field;
                    }
                }
                if (onChange) onChange(filter);
            }}

            configuration={{
                mode: FormValidationModes.search,
            }}

            overrides={{
                props: {
                    TextField: {
                        variant: "outlined",
                        label: undefined,
                        size: "small",
                    },
                    SelectField: {
                        variant: "outlined",
                        label: undefined,
                        size: "small",
                    }
                },
                propsByPath: [
                    [
                        /^filters\.[\d]*$/,
                        {
                            label: undefined,
                            placeholder: "Field",
                            variant: "outlined",
                            size: "small",
                        }
                    ],
                    [
                        /^filters\.[\d]*.[a-zA-Z]*[^.]$/,
                        {
                            label: undefined,
                            placeholder: "Operator",
                            variant: "outlined",
                            size: "small",
                        }
                    ],
                    // [
                    //     /^filters\.[\d]*\.[a-zA-Z]*\.[\$a-zA-z]*$/,
                    //     {
                    //         label: "Value",
                    //         variant: "outlined",
                    //         size: "small",
                    //     }
                    // ],
                ]
            }}
            contextKey={"filterValues"}
        />
    </>;
});

export default FilterWidget;