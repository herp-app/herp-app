import type { FormActionRef } from "../forms/FormAction";
import type { IFilter, ISchema, IValues } from "herp-types";
import { memo, useMemo, useRef, useState } from "react";
import { getUntrackedObject } from "react-tracked";
import { useDataContextById } from "../../app/dataContext/DataContext";
import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import { Box } from "@mui/system";
import Form from "../forms/Form";
import { FormValidationModes } from "herp-types";
import { buildFilterFromFormValues, useFilterState, type IFilterFormValues } from "./useFilterState";

type Props = {
    filterSchema: IFilter;
    onChange?: (filter: IFilter | undefined) => void;
    values?: IFilterFormValues;
    /** Show the AND/OR operator toggle */
    showOperatorToggle?: boolean;
    /** Enable DataInput expressions in filter value fields */
    allowDataInput?: boolean;
}


function FilterWidgetSimple(props: Props) {
    // Context is used here to remove or set filter values from other parts in the system like menus
    const contextFilterValues = useDataContextById<IFilterFormValues>("filterValues");
    const initialValues = useRef<IFilterFormValues>();

    const values = useMemo(() => {
        if (initialValues.current) return initialValues.current;

        const untracked = getUntrackedObject(contextFilterValues);
        initialValues.current = untracked ? untracked : {_hid: "", filters: []};

        return {
            ...initialValues.current,
            ...props.values,
            filters: [
                ...initialValues.current?.filters && Array.isArray(initialValues.current.filters) ? initialValues.current.filters : [],
                ...props?.values?.filters && Array.isArray(props.values.filters) ? props.values.filters : [],
            ]
        } as IFilterFormValues;
    }, [contextFilterValues, props.values]);

    return <FilterWidgetSimpleComponent {...props} values={values} />;
}

const FilterWidgetSimpleComponent = memo((props: Props) => {
    const {filterSchema, onChange, values, showOperatorToggle, allowDataInput} = props;
    const actionRef = useRef<FormActionRef>(null);
    const didInit = useRef(false);
    const [operator, setOperator] = useState<"and" | "or">("and");
    const latestFormValues = useRef<IFilterFormValues | undefined>(values);

    const handleFilterEmit = (filter: IFilter | undefined) => {
        if (!filter) {
            if (onChange) onChange(undefined);
            return;
        }

        // Wrap field conditions with the selected operator when there are multiple fields
        const fieldKeys = Object.keys(filter.fields).filter(k => k !== "$and" && k !== "$or");
        if (operator === "or" && fieldKeys.length > 1) {
            const orConditions = fieldKeys.map(key => ({[key]: filter.fields[key]}));
            if (onChange) onChange({_hid: "", fields: {$or: orConditions}});
        } else {
            if (onChange) onChange(filter);
        }
    };

    const {handleFormChange} = useFilterState({onChange: handleFilterEmit});

    const onOperatorChange = (_: unknown, newOperator: "and" | "or" | null) => {
        if (!newOperator) return;
        setOperator(newOperator);

        // Re-emit current filter with new operator
        if (latestFormValues.current) {
            const filter = buildFilterFromFormValues(latestFormValues.current);
            if (!filter) {
                if (onChange) onChange(undefined);
                return;
            }
            const fieldKeys = Object.keys(filter.fields).filter(k => k !== "$and" && k !== "$or");
            if (newOperator === "or" && fieldKeys.length > 1) {
                const orConditions = fieldKeys.map(key => ({[key]: filter.fields[key]}));
                if (onChange) onChange({_hid: "", fields: {$or: orConditions}});
            } else {
                if (onChange) onChange(filter);
            }
        }
    };

    const onFormChange = (formValues: IValues) => {
        latestFormValues.current = formValues as IFilterFormValues;
        handleFormChange(formValues);
    };

    if (!didInit.current) {
        if (values) {
            console.log("Values", values);
            didInit.current = true;
            onFormChange(values);
        }
    }

    console.log("Filter schema", filterSchema);

    return <>
        {showOperatorToggle && (
            <Box sx={{mb: 1, display: "flex", alignItems: "center", gap: 1}}>
                <ToggleButtonGroup
                    value={operator}
                    exclusive
                    onChange={onOperatorChange}
                    size="small"
                >
                    <ToggleButton value="and">AND</ToggleButton>
                    <ToggleButton value="or">OR</ToggleButton>
                </ToggleButtonGroup>
            </Box>
        )}
        <Form
            hid={"Filter"}
            schema={{filters: filterSchema.filters} as ISchema}
            name={"Filter"}
            actionRef={actionRef}
            values={values ? values as IValues : undefined}
            onChange={onFormChange}
            onSubmit={async (values) => {
                const filterSubmit = values as IFilterFormValues;
                const filter = buildFilterFromFormValues(filterSubmit);
                if (onChange) onChange(filter);
            }}

            configuration={{
                mode: FormValidationModes.search,
            }}
            allowDataInput={allowDataInput}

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
                ]
            }}
            contextKey={"filterValues"}
        />
    </>;
});

export default FilterWidgetSimple;
export type { Props as FilterWidgetSimpleProps };
