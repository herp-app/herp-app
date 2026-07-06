import type { IFilter, IFilterFields, IValues } from "herp-types";
import { useCallback, useEffect, useRef } from "react";

// "filters" (not "fields") because the FilterFormSchema generates a "multiple" field named "filters"
// where each array item is a single filter condition. This matches the backend schema structure.
export interface IFilterFormValues extends IValues {
    _hid: "";
    filters: Array<IFilterFields>;
}

/**
 * Converts FilterWidget form values into an IFilter object.
 * Handles path delimiter conversion (/ -> .) and empty value cleanup.
 */
export function buildFilterFromFormValues(formValues: IFilterFormValues): IFilter | undefined {
    const fields: IFilterFields = {};

    for (const filterObject of formValues.filters) {
        fieldToFilterLoop: for (const [fieldPath, field] of Object.entries(filterObject)) {
            if (!field) continue;
            if (typeof field === "object" && Object.keys(field).length <= 0) continue;

            if (typeof field === "object" && !Array.isArray(field)) {
                for (const [, conditionValue] of Object.entries(field)) {
                    if (
                        conditionValue === undefined
                        || conditionValue === null
                        || (Array.isArray(conditionValue) && conditionValue.filter(item => item !== "").length === 0)
                    ) {
                        continue fieldToFilterLoop;
                    }
                }
            }

            const normalizedPath = fieldPath.replaceAll("/", ".");
            fields[normalizedPath] = {
                ...fields[normalizedPath] as object,
                ...field as object,
            };
        }
    }

    if (Object.keys(fields).length <= 0) {
        return undefined;
    }

    return {_hid: "", fields};
}

/**
 * Converts an IFilter back to IFilterFormValues for the FilterWidget form.
 */
export function buildFormValuesFromFilter(filter: IFilter | undefined): IFilterFormValues {
    if (!filter?.fields) {
        return {_hid: "", filters: []};
    }

    const filters: Array<IFilterFields> = [];
    for (const [fieldPath, value] of Object.entries(filter.fields)) {
        if (value !== undefined && fieldPath !== "$and" && fieldPath !== "$or") {
            filters.push({[fieldPath]: value});
        }
    }

    return {_hid: "", filters};
}

export interface UseFilterStateOptions {
    onChange?: (filter: IFilter | undefined) => void;
    debounceMs?: number;
}

/**
 * Core filter state management hook.
 * Handles debounced filter changes and conversion between form values and IFilter.
 */
export function useFilterState(options: UseFilterStateOptions = {}) {
    const {onChange, debounceMs = 800} = options;
    const changeTimeout = useRef<ReturnType<typeof setTimeout>>();
    const currentFilter = useRef<IFilter | undefined>();

    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    }, []);

    const handleFormChange = useCallback((values: IValues) => {
        const filterFormValues = values as IFilterFormValues;
        const filter = buildFilterFromFormValues(filterFormValues);
        currentFilter.current = filter;

        if (changeTimeout.current) clearTimeout(changeTimeout.current);
        changeTimeout.current = setTimeout(() => {
            if (onChange) onChange(currentFilter.current);
        }, debounceMs);
    }, [onChange, debounceMs]);

    return {
        currentFilter,
        handleFormChange,
    };
}
