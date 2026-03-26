import type { IFieldsInputWidgetProps, IBundle, IEntity } from 'herp-types';
import { useMemo, useCallback } from 'react';
import { Box, ListSubheader, MenuItem, TextField, Typography } from '@mui/material';
import T from '../../../../../components/translation/Translation';
import useContent from '../../../../../utils/useContent';
import { useFormState } from '../../../../../components/forms/formContext/FormContext';

interface ReferenceValue {
    type: string;
    filter?: string;
}

/**
 * Custom editor for the `reference` field on reference-type fields.
 * Shows a select for entity type and a text field for filter.
 */
export default function ReferenceEditor(props: IFieldsInputWidgetProps<ReferenceValue>) {
    const { onChange, field, path } = props;
    const { renderedFields } = useFormState();

    // Read sub-field values from form state (document fields store children separately)
    const typePath = [...path, 'type'].join('.');
    const filterPath = [...path, 'filter'].join('.');
    const typeValue = (renderedFields[typePath]?.value as string) ?? '';
    const filterValue = (renderedFields[filterPath]?.value as string) ?? '';

    const { data: entitiesResponse } = useContent<IEntity>('/entities', {populate: ["bundle"]});
    const entities = useMemo(() => entitiesResponse?.data ?? [], [entitiesResponse]);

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
        // Sort groups by label, sort entities within each group
        const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
        for (const [, items] of sorted) {
            items.sort((a, b) => a.label.localeCompare(b.label));
        }
        return sorted;
    }, [entities]);

    const handleTypeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        // Set sub-field value via path to work with the form's document field state
        onChange(e.target.value, [...path, 'type']);
    }, [onChange, path]);

    const handleFilterChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        onChange(e.target.value || undefined, [...path, 'filter']);
    }, [onChange, path]);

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

            {/* TODO: Replace with FieldFilter component once it exists */}
            <TextField
                size="small"
                fullWidth
                label={<T>Filter</T>}
                value={filterValue ?? ''}
                onChange={handleFilterChange}
                placeholder="Filter expression..."
            />
        </Box>
    );
}
