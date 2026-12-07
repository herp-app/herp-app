import type { IView } from 'herp-types';
import { Select } from "herp-ui";
import { useMemo } from 'react';
import T from '../../../../../components/translation/Translation';
import styles from './DefaultSortSetting.module.css';

/** @file The view's default sort: a field and a direction, as kit Selects (herp-ui, handover 10.10). */

type SortDirection = 1 | -1;

const DIRECTION_OPTIONS = [
    { value: '1', label: <T>Ascending</T>, textLabel: 'Ascending' },
    { value: '-1', label: <T>Descending</T>, textLabel: 'Descending' },
];

/**
 * Picks the view's default sort — a single entity field + direction — and
 * emits it as a JSON-serialized IListSort (`{"<field>":-1}`) or '' for none.
 * Sort keys are field NAMES (they match the content paths the runtime query
 * sorts on), so the options come straight from the entity's field map.
 */
export function DefaultSortSetting({
    view, value, onChange,
}: {
    view: IView;
    /** Serialized IListSort or '' */
    value: string;
    onChange: (next: string) => void;
}) {
    const fields = useMemo(() => {
        const f = view.entity?.fields as Record<string, { name?: string; label?: string }> | undefined;
        if (!f) return [] as Array<{ name: string; label: string }>;
        return Object.entries(f).map(([key, fld]) => ({
            name: fld?.name ?? key,
            label: fld?.label ?? fld?.name ?? key,
        }));
    }, [view.entity]);

    const { field, direction } = useMemo<{ field: string; direction: SortDirection }>(() => {
        if (!value) return { field: '', direction: -1 };
        try {
            const parsed = JSON.parse(value) as Record<string, SortDirection>;
            const key = Object.keys(parsed)[0];
            return key ? { field: key, direction: parsed[key] === 1 ? 1 : -1 } : { field: '', direction: -1 };
        } catch {
            return { field: '', direction: -1 };
        }
    }, [value]);

    const emit = (nextField: string, nextDir: SortDirection) => {
        if (!nextField) { onChange(''); return; }
        onChange(JSON.stringify({ [nextField]: nextDir }));
    };

    return (
        <div className={styles.row}>
            <Select
                size="small"
                className={styles.field}
                label={<T>Sort field</T>}
                emptyOption={<T>None</T>}
                options={fields.map((f) => ({ value: f.name, label: <T>{f.label}</T>, textLabel: f.label }))}
                value={field || null}
                onValueChange={(next) => emit(next ?? '', direction)}
            />
            <Select
                size="small"
                className={styles.direction}
                label={<T>Direction</T>}
                options={DIRECTION_OPTIONS}
                value={String(direction)}
                disabled={!field}
                onValueChange={(next) => emit(field, next === '1' ? 1 : -1)}
            />
        </div>
    );
}
