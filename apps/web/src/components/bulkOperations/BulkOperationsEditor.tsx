import type { BulkOperationKey, IBulkFieldOperation } from "herp-types";
import { BULK_OPERATIONS } from "herp-types";
import { Autocomplete, Button, IconButton, MenuItem, Select, TextField, Typography } from "@mui/material";
import { Box } from "@mui/system";
import { Close } from "@mui/icons-material";
import AddIcon from "@mui/icons-material/Add";
import { useCallback } from "react";
import FilterConditionValue from "../filter/filterWidget/FilterConditionValue";
import { useT } from "../translation/Translation";
import type { BulkFieldOption, BulkSchemaInfo } from "./useBulkSchema";

/** One editor row — complete once field, operation and (where needed) value are set. */
export interface BulkOperationRow {
    id: string;
    field?: string;
    operation?: BulkOperationKey;
    value?: unknown;
}

export function createBulkOperationRow(): BulkOperationRow {
    return { id: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}` };
}

/** True when the row can be sent: a value-less operation needs no value. */
export function isBulkOperationRowComplete(row: BulkOperationRow): boolean {
    if (!row.field || !row.operation) return false;
    const descriptor = BULK_OPERATIONS[row.operation];
    if (!descriptor) return false;
    if (descriptor.valueShape === "none") return true;
    return row.value !== undefined && row.value !== null && row.value !== "";
}

/** The request payload of the complete rows. */
export function toBulkFieldOperations(rows: BulkOperationRow[]): IBulkFieldOperation[] {
    return rows.filter(isBulkOperationRowComplete).map(row => ({
        field: row.field as string,
        operation: row.operation as BulkOperationKey,
        ...(BULK_OPERATIONS[row.operation as BulkOperationKey].valueShape === "none" ? {} : { value: row.value }),
    }));
}

type Props = {
    schema: BulkSchemaInfo;
    rows: BulkOperationRow[];
    onChange: (rows: BulkOperationRow[]) => void;
};

/**
 * Repeatable "field → operation → value" rows, built like the filter widget's
 * condition rows: the field comes from the served bulk schema, the operation
 * from the field's block, the value renders through the field's own widget
 * (mini form), so references, enumerations and multiples work unchanged.
 */
export default function BulkOperationsEditor({ schema, rows, onChange }: Props) {
    const t = useT();

    const update = useCallback((id: string, patch: Partial<BulkOperationRow>) => {
        onChange(rows.map(row => row.id === id ? { ...row, ...patch } : row));
    }, [rows, onChange]);

    const remove = useCallback((id: string) => {
        onChange(rows.filter(row => row.id !== id));
    }, [rows, onChange]);

    return <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        {schema.fieldOptions.length === 0 && <Typography variant="body2" color="text.secondary">
            {t("No field of this entity can be edited in bulk.")}
        </Typography>}

        {rows.map(row => {
            const operations = row.field ? schema.getOperationsForField(row.field) : [];
            const descriptor = row.operation ? BULK_OPERATIONS[row.operation] : undefined;
            const valueField = row.field && row.operation && descriptor?.valueShape !== "none"
                ? schema.getValueField(row.field, row.operation)
                : undefined;
            const selectedField = schema.fieldOptions.find(option => option.path === row.field) ?? null;

            return <Box key={row.id} sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
                <Autocomplete
                    size="small"
                    sx={{ minWidth: 220, flex: 1 }}
                    options={schema.fieldOptions}
                    groupBy={(option) => option.group}
                    getOptionLabel={(option) => option.label}
                    value={selectedField}
                    onChange={(_, option: BulkFieldOption | null) => {
                        // A new field resets operation and value — they are typed by the field.
                        update(row.id, { field: option?.path, operation: undefined, value: undefined });
                    }}
                    isOptionEqualToValue={(option, value) => option.path === value.path}
                    renderInput={(params) => <TextField {...params} variant="outlined" placeholder={t("Field")} size="small" />}
                    renderOption={(props, option) => <li {...props} key={option.path}>{option.label}</li>}
                />

                <Select
                    size="small"
                    sx={{ minWidth: 160 }}
                    value={row.operation ?? ""}
                    onChange={(e) => update(row.id, { operation: e.target.value as BulkOperationKey, value: undefined })}
                    displayEmpty
                    disabled={!row.field}
                    variant="outlined"
                >
                    <MenuItem value="" disabled><em>{t("Operation")}</em></MenuItem>
                    {operations.map(op => <MenuItem key={op.key} value={op.key}>{op.label}</MenuItem>)}
                </Select>

                <Box sx={{ flex: 1, minWidth: 220 }}>
                    {valueField
                        ? <FilterConditionValue
                            field={valueField}
                            value={row.value}
                            onChange={(value) => update(row.id, { value })}
                        />
                        : <TextField
                            size="small"
                            variant="outlined"
                            placeholder={descriptor?.valueShape === "none" ? t("No value needed") : t("Value")}
                            disabled
                            fullWidth
                        />}
                </Box>

                <IconButton size="small" onClick={() => remove(row.id)} sx={{ mt: 0.5 }} aria-label="remove operation">
                    <Close fontSize="small" />
                </IconButton>
            </Box>;
        })}

        <Box>
            <Button size="small" startIcon={<AddIcon />} onClick={() => onChange([...rows, createBulkOperationRow()])} disabled={schema.fieldOptions.length === 0}>
                {t("Add operation")}
            </Button>
        </Box>
    </Box>;
}
