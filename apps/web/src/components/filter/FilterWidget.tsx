import { memo, useEffect, useMemo, useRef } from "react";
import { getUntrackedObject } from "react-tracked";
import { useDataContextById } from "../../app/dataContext/DataContext";
import Form from "../forms/Form";
import { FormActionRef } from "../forms/FormAction";
import { FormValidationModes, IFilter, ISchema, IValues } from "herp-types";

interface IFilterFormSubmit extends IValues {
    filters: Array<IFilter["fields"]>
}

type Props = {
    filterSchema: IFilter;
    onChange?: (filter: IFilter | undefined) => void;
    values?: IFilterFormSubmit
}

let didInit = false;

function FilterWidget(props: Props) {
    // Context is used here to remove or set filter values from other parts in the system like menus
    const contextFilterValues = useDataContextById<IFilterFormSubmit>("filterValues");
    const initialValues = useRef<IFilterFormSubmit>();

    const values = useMemo(() => {
        if (initialValues.current) return initialValues.current ;

        const untracked = getUntrackedObject(contextFilterValues);
        initialValues.current = untracked ? untracked : {_hid: "", filters: []};
        
        // console.log("Values combination", contextFilterValues, initialValues.current, props.values);
        return {
            ...initialValues.current , 
            ...props.values,
            filters: [
                ...initialValues.current?.filters && Array.isArray(initialValues.current.filters) ? initialValues.current.filters : [],
                ...props?.values?.filters && Array.isArray(props.values.filters) ? props.values.filters : [],
            ]
        } as IFilterFormSubmit;
    }, [contextFilterValues, props.values]);

    console.log("Values", values);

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
        const filterSubmit = values as IFilterFormSubmit;
        let filter: IFilter = {_hid: "", fields: {}};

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

                if (!filter.fields[fieldPath.replaceAll("/", ".")]) {
                    filter.fields[fieldPath.replaceAll("/", ".")] = field;
                }

                filter.fields[fieldPath.replaceAll("/", ".")] = {
                    ...filter.fields[fieldPath.replaceAll("/", ".")],
                    ...field,
                }
            }
        }

        currentFilter.current = filter;
        
        if (Object.keys(filter.fields).length <= 0) {
            currentFilter.current = undefined;
        }

        console.log("Current Filter", currentFilter.current);
        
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
    console.log("Values in form", values);
    return <>
        <Form
            hid={"Filter"}
            schema={{filters: filterSchema.filters} as ISchema}
            name={"Filter"}
            actionRef={actionRef}
            values={values ? values as IValues : undefined}
            onChange={handleOnChange}
            onSubmit={async (values, dispatch) => {
                const filterSubmit = values as  IFilterFormSubmit;
                let filter: IFilter = {_hid: "", fields: {}};
                for (const filterObject of filterSubmit.filters) {
                    for (const [fieldPath, field] of Object.entries(filterObject)) {
                        filter.fields[fieldPath.replaceAll("/", ".")] = field;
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