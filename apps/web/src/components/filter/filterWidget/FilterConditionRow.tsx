import type { FilterCondition } from "./types";
import { memo, useCallback, useMemo } from "react";
import { Autocomplete, IconButton, MenuItem, Select, TextField } from "@mui/material";
import { Box } from "@mui/system";
import { Close } from "@mui/icons-material";
import DragIndicatorIcon from "@mui/icons-material/DragIndicator";
import { useFilterWidgetContext } from "./FilterWidgetContext";
import FilterConditionValue from "./FilterConditionValue";
import type { FieldOption } from "./useFilterSchema";

type Props = {
    condition: FilterCondition;
    dragHandleProps?: Record<string, unknown>;
};

const FilterConditionRow = memo(function FilterConditionRow({condition, dragHandleProps}: Props) {
    const {dispatch, schema, allowDataInput, dataInputScope, freeSoloFields} = useFilterWidgetContext();

    const operators = useMemo(
        () => condition.fieldPath ? schema.getOperatorsForField(condition.fieldPath) : [],
        [condition.fieldPath, schema]
    );

    const valueField = useMemo(
        () => condition.fieldPath && condition.operator ? schema.getValueField(condition.fieldPath, condition.operator) : undefined,
        [condition.fieldPath, condition.operator, schema]
    );

    // freeSolo: paths outside the schema's options stay visible as their raw
    // string value instead of collapsing to an empty input.
    const selectedFieldOption = useMemo<FieldOption | string | null>(() => {
        if (!condition.fieldPath) return null;
        const option = schema.fieldOptions.find(f => f.path === condition.fieldPath);
        if (option) return option;
        return freeSoloFields ? condition.fieldPath : null;
    }, [condition.fieldPath, schema, freeSoloFields]);

    const handleFieldChange = useCallback((_: unknown, option: FieldOption | string | null) => {
        let fieldPath = typeof option === "string" ? option.trim() : option?.path;
        if (typeof option === "string" && fieldPath) {
            // freeSolo + autoSelect re-commits the visible INPUT TEXT on blur
            // — that is the option's LABEL, which may differ from its stored
            // path (e.g. "count(nodes.n4.items)" labels a `{{…}}` computed
            // key). Map label matches back to the option's real path so the
            // blur commit never overwrites a picked option with its label.
            const match = schema.fieldOptions.find(f => f.path === fieldPath || f.label === fieldPath);
            if (match) fieldPath = match.path;
        }
        if (fieldPath) {
            dispatch({type: "SET_FIELD", conditionId: condition.id, fieldPath});
        }
    }, [dispatch, condition.id, schema]);

    const handleOperatorChange = useCallback((e: { target: { value: string } }) => {
        dispatch({type: "SET_OPERATOR", conditionId: condition.id, operator: e.target.value});
    }, [dispatch, condition.id]);

    const handleValueChange = useCallback((value: unknown) => {
        dispatch({type: "SET_VALUE", conditionId: condition.id, value});
    }, [dispatch, condition.id]);

    const handleRemove = useCallback(() => {
        dispatch({type: "REMOVE_NODE", nodeId: condition.id});
    }, [dispatch, condition.id]);

    return (
        <Box sx={{display: "flex", alignItems: "flex-start", gap: 1}}>
            <Box {...dragHandleProps} sx={{cursor: "grab", display: "flex", alignItems: "center", pt: 1, color: "action.active"}}>
                <DragIndicatorIcon fontSize="small" />
            </Box>

            <Autocomplete
                size="small"
                sx={{minWidth: 200, flex: 1}}
                options={schema.fieldOptions}
                groupBy={(option) => option.group}
                getOptionLabel={(option) => typeof option === "string" ? option : option.label}
                value={selectedFieldOption}
                onChange={handleFieldChange}
                // freeSolo: arbitrary typed paths are committed on blur/Enter
                // (autoSelect), not only picked options.
                freeSolo={freeSoloFields}
                autoSelect={freeSoloFields}
                isOptionEqualToValue={(option, value) =>
                    option.path === (typeof value === "string" ? value : value.path)}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        variant="outlined"
                        placeholder="Field"
                        size="small"
                    />
                )}
                renderOption={(props, option) => (
                    <li {...props} key={option.path}>
                        {option.label}
                    </li>
                )}
            />

            <Select
                size="small"
                sx={{minWidth: 140}}
                value={condition.operator ?? ""}
                onChange={handleOperatorChange}
                displayEmpty
                disabled={!condition.fieldPath}
                variant="outlined"
            >
                <MenuItem value="" disabled><em>Operator</em></MenuItem>
                {operators.map(op => (
                    <MenuItem key={op.key} value={op.key}>
                        {op.label}
                    </MenuItem>
                ))}
            </Select>

            <Box sx={{flex: 1, minWidth: 200}}>
                {valueField ? (
                    <FilterConditionValue
                        field={valueField}
                        value={condition.value}
                        onChange={handleValueChange}
                        allowDataInput={allowDataInput}
                        dataInputScope={dataInputScope}
                    />
                ) : (
                    <TextField
                        size="small"
                        variant="outlined"
                        placeholder="Value"
                        disabled
                        fullWidth
                    />
                )}
            </Box>

            <IconButton size="small" onClick={handleRemove} sx={{mt: 0.5}}>
                <Close fontSize="small" />
            </IconButton>
        </Box>
    );
});

export default FilterConditionRow;
