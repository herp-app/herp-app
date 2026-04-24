import type { IFieldsInputWidgetProps, IBundle, IEntity, IFilter } from 'herp-types';
import { useMemo, useCallback, useState } from 'react';
import { Box, Chip, Dialog, DialogContent, DialogTitle, IconButton, ListSubheader, MenuItem, TextField, Typography } from '@mui/material';
import { Edit } from '@mui/icons-material';
import T, { useT } from '../../../../../components/translation/Translation';
import { parseContentType } from '../../../../../utils/helper';
import useContent from '../../../../../utils/useContent';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useFormField } from '../../../../../components/forms/formContext/FormContext';
import FilterWidgetSimple from '../../../../../components/filter/FilterWidgetSimple';
import { buildFormValuesFromFilter } from '../../../../../components/filter/useFilterState';

interface ReferenceValue {
    type: string;
    filter?: string;
}

/**
 * Custom editor for the `reference` field on reference-type fields.
 * Shows a select for entity type and a filter chips editor.
 */
export default function ReferenceEditor(props: IFieldsInputWidgetProps<ReferenceValue>) {
    const { onChange, field, path } = props;
    const t = useT();

    // Read sub-field values from form state (document fields store children separately)
    const typePath = [...path, 'type'].join('.');
    const filterPath = [...path, 'filter'].join('.');
    const typeField = useFormField(typePath);
    const filterField = useFormField(filterPath);
    const typeValue = (typeField?.value as string) ?? '';
    const filterValue = (filterField?.value as string) ?? '';

    const { data: entitiesResponse } = useContent<IEntity>('/entities', {populate: ["bundle"]});
    const entities = useMemo(() => entitiesResponse?.data ?? [], [entitiesResponse]);

    // Load filter schema for selected entity type
    const contentType = typeValue ? parseContentType(typeValue) : undefined;
    const contentPath = contentType ? `/content/${contentType.bundle}/${contentType.entity}/filter-schema` : undefined;
    const {data: filterSchema} = useConfiguration<IFilter>(contentPath);

    const [dialogOpen, setDialogOpen] = useState(false);

    const filter: IFilter | undefined = useMemo(() => {
        if (!filterValue) return undefined;
        try {
            return JSON.parse(filterValue) as IFilter;
        } catch {
            return undefined;
        }
    }, [filterValue]);

    const chips = useMemo(() => {
        if (!filter?.fields) return [];
        const entries: Array<{key: string; label: string}> = [];
        for (const [fieldPath, condition] of Object.entries(filter.fields)) {
            if (fieldPath === "$and" || fieldPath === "$or" || !condition || typeof condition !== "object") continue;
            for (const [operator, operatorValue] of Object.entries(condition)) {
                const displayValue = Array.isArray(operatorValue) ? operatorValue.join(", ") : String(operatorValue ?? "");
                entries.push({
                    key: `${fieldPath}.${operator}`,
                    label: `${fieldPath} ${operator} ${displayValue}`,
                });
            }
        }
        return entries;
    }, [filter]);

    // Build select options grouped by bundle
    const groupedOptions = useMemo(() => {
        const groups = new Map<string, Array<{ value: string; label: string }>>();
        for (const entity of entities) {
            const bundle = entity.bundle as string | IBundle;
            const bundleName = typeof bundle === 'object' ? bundle.name : bundle;
            const bundleLabel = typeof bundle === 'object' ? bundle.label : bundle;
            const list = groups.get(bundleLabel) ?? [];
            list.push({
                value: `Content__${bundleName}__${entity.name}`,
                label: entity.label || entity.name,
            });
            groups.set(bundleLabel, list);
        }
        const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
        for (const [, items] of sorted) {
            items.sort((a, b) => a.label.localeCompare(b.label));
        }
        return sorted;
    }, [entities]);

    const handleTypeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        onChange(e.target.value, [...path, 'type']);
    }, [onChange, path]);

    const handleFilterChange = useCallback((newFilter: IFilter | undefined) => {
        if (!newFilter) {
            onChange(undefined, [...path, 'filter']);
        } else {
            onChange(JSON.stringify(newFilter), [...path, 'filter']);
        }
    }, [onChange, path]);

    const formValues = useMemo(() => buildFormValuesFromFilter(filter), [filter]);
    
    return (
        <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                <T>{field.label}</T>
            </Typography>

            <TextField
                select
                size="small"
                fullWidth
                label={<T>Entity Type</T>}
                value={typeValue ?? ''}
                onChange={handleTypeChange}
                sx={{ mb: 1.5 }}
            >
                <MenuItem value="">
                    <em><T>None</T></em>
                </MenuItem>
                {groupedOptions.flatMap(([bundleLabel, items]) => [
                    <ListSubheader key={`header-${bundleLabel}`}>{bundleLabel}</ListSubheader>,
                    ...items.map(opt => (
                        <MenuItem key={opt.value} value={opt.value}>
                            {opt.label}
                        </MenuItem>
                    )),
                ])}
            </TextField>
            
            {typeValue && (
                <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.5, minHeight: 32 }}>
                    {chips.map((chip) => (
                        <Chip key={chip.key} label={chip.label} size="small" />
                    ))}
                    {chips.length === 0 && (
                        <Chip label={<T>{"No filters"}</T>} size="small" variant="outlined" />
                    )}
                    <IconButton size="small" onClick={() => setDialogOpen(true)} disabled={!filterSchema}>
                        <Edit fontSize="small" />
                    </IconButton>

                    <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
                        <DialogTitle>{t("Filter")}</DialogTitle>
                        <DialogContent>
                            {filterSchema ? (
                                <FilterWidgetSimple
                                    filterSchema={filterSchema}
                                    onChange={handleFilterChange}
                                    values={formValues}
                                    allowDataInput
                                />
                            ) : (
                                <T>{"Loading filter schema..."}</T>
                            )}
                        </DialogContent>
                    </Dialog>
                </Box>
            )}
        </Box>
    );
}
