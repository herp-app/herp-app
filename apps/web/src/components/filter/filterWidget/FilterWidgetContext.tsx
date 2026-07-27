import { createContext, useContext } from "react";
import type { IDataInputScope } from "herp-types";
import type { FilterAction, FilterGroup } from "./types";
import type { FilterSchemaInfo } from "./useFilterSchema";

interface FilterWidgetContextValue {
    state: FilterGroup;
    dispatch: React.Dispatch<FilterAction>;
    schema: FilterSchemaInfo;
    allowDataInput: boolean;
    /** Scopes the data-input pill picker for condition values (e.g. limit to
     *  contentId / contentValues / formValues context keys). */
    dataInputScope?: IDataInputScope;
    /** Field side accepts arbitrary typed paths (freeSolo autocomplete). */
    freeSoloFields: boolean;
}

const FilterWidgetContext = createContext<FilterWidgetContextValue | null>(null);

export function FilterWidgetProvider(props: FilterWidgetContextValue & {children: React.ReactNode}) {
    const {children, ...value} = props;
    return <FilterWidgetContext.Provider value={value}>{children}</FilterWidgetContext.Provider>;
}

export function useFilterWidgetContext(): FilterWidgetContextValue {
    const ctx = useContext(FilterWidgetContext);
    if (!ctx) throw new Error("useFilterWidgetContext must be used within FilterWidgetProvider");
    return ctx;
}
