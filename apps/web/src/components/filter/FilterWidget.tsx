import type { IDataInputScope, IFilter } from "herp-types";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { DndContext, DragOverlay } from "@dnd-kit/core";
import { Box, Chip } from "@mui/material";
import { FilterWidgetProvider } from "./filterWidget/FilterWidgetContext";
import FilterGroup from "./filterWidget/FilterGroup";
import FilterConditionRow from "./filterWidget/FilterConditionRow";
import { useFilterSchema } from "./filterWidget/useFilterSchema";
import { createFilterWidgetReducer } from "./filterWidget/filterWidgetReducer";
import { buildIFilterFromState, buildStateFromIFilter } from "./filterWidget/filterWidgetConverter";
import { useFilterWidgetDnd } from "./filterWidget/useFilterWidgetDnd";
import { createGroup, isFilterCondition, isFilterGroup } from "./filterWidget/types";

/**
 * @file The filter builder: groups of conditions on the fields of a filter schema, with drag and
 * drop. It loads a stored filter once and emits the changed filter debounced.
 */

type FilterWidgetProps = {
    filterSchema: IFilter;
    value?: IFilter;
    onChange?: (filter: IFilter | undefined) => void;
    allowDataInput?: boolean;
    /** Scopes the data-input pill picker for condition values. */
    dataInputScope?: IDataInputScope;
    /** Field side accepts arbitrary typed paths besides the schema's options
     *  (workflow conditions: context paths / `{{…}}` computed keys). Pair it
     *  with a `__default__` wildcard block in the schema so free paths get
     *  operators and a value editor (see FILTER_DEFAULT_FIELD_KEY). */
    freeSoloFields?: boolean;
    debounceMs?: number;
};

export default function FilterWidget({filterSchema, value, onChange, allowDataInput = false, dataInputScope, freeSoloFields = false, debounceMs = 800}: FilterWidgetProps) {
    const schema = useFilterSchema(filterSchema);

    const initialState = useMemo(
        () => value ? buildStateFromIFilter(value, schema.schemaPathOf) : createGroup("and"),
        // Only compute initial state once
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    );

    const reducer = useMemo(() => createFilterWidgetReducer(schema), [schema]);
    const [state, dispatch] = useReducer(reducer, initialState);

    // Debounced onChange emission -- only fires on user-driven state changes
    const changeTimeout = useRef<ReturnType<typeof setTimeout>>();
    const lastEmittedFilter = useRef<string | undefined>(undefined);
    const isInitialRender = useRef(true);
    useEffect(() => {
        // Skip the initial render to avoid feedback loop with parent
        if (isInitialRender.current) {
            isInitialRender.current = false;
            lastEmittedFilter.current = JSON.stringify(buildIFilterFromState(state));
            return;
        }

        if (changeTimeout.current) clearTimeout(changeTimeout.current);
        changeTimeout.current = setTimeout(() => {
            const filter = buildIFilterFromState(state);
            const serialized = JSON.stringify(filter ?? null);
            if (serialized === lastEmittedFilter.current) return;

            const hadFilter = lastEmittedFilter.current !== undefined && lastEmittedFilter.current !== "null";
            lastEmittedFilter.current = serialized;

            // Emit filter when valid, or undefined only if we previously had a valid filter
            if (filter || hadFilter) {
                if (onChange) onChange(filter);
            }
        }, debounceMs);

        return () => {
            if (changeTimeout.current) clearTimeout(changeTimeout.current);
        };
    }, [state, onChange, debounceMs]);

    const {sensors, activeNode, handleDragStart, handleDragOver, handleDragEnd} = useFilterWidgetDnd(state, dispatch);

    return (
        <FilterWidgetProvider state={state} dispatch={dispatch} schema={schema} allowDataInput={allowDataInput} dataInputScope={dataInputScope} freeSoloFields={freeSoloFields}>
            <DndContext sensors={sensors} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
                <FilterGroup group={state} isRoot />
                <DragOverlay>
                    {activeNode && isFilterCondition(activeNode) && (
                        <Box sx={{opacity: 0.8, bgcolor: "background.paper", boxShadow: 3, borderRadius: 1, p: 1}}>
                            <Chip label={activeNode.fieldPath ?? "..."} size="small" />
                        </Box>
                    )}
                    {activeNode && isFilterGroup(activeNode) && (
                        <Box sx={{opacity: 0.8, bgcolor: "background.paper", boxShadow: 3, borderRadius: 1, p: 1}}>
                            <Chip label={`${activeNode.operator.toUpperCase()} (${activeNode.children.length})`} size="small" />
                        </Box>
                    )}
                </DragOverlay>
            </DndContext>
        </FilterWidgetProvider>
    );
}

export type { FilterWidgetProps };
