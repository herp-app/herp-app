import type { ISavedViewFilter } from 'herp-types';
import { Button, Icon, IconButton, Text, TextField, Tooltip } from "herp-ui";
import T from '../../../../components/translation/Translation';
import { DefaultFilterSetting } from '../_shared/DefaultFilterSetting';
import u from "../../../../ui/layout/utils.module.css";
import panel from '../_shared/panel/DesignerPanel.module.css';

/** @file The view designer's editor of predefined filters (herp-ui, handover 10.10). */

/**
 * Author-defined reusable view filters (`IView.predefinedFilters`). Each row is
 * a label + a filter (the standard `DefaultFilterSetting` editor, so values can
 * reference the surrounding context via data-input pills, e.g.
 * `{{context(currentUser:/currentUser)}}`). These run server-side at fetch, so
 * no condition `contextFields` — only value expressions.
 *
 * Rows are keyed by index + list length so add/remove remounts them (re-seeding
 * the uncommitted label default and the filter editor), while in-place edits
 * don't churn.
 */
export function PredefinedFiltersSetting({ contentType, value, onChange }: {
    contentType: string | undefined;
    value: ISavedViewFilter[] | undefined;
    onChange: (next: ISavedViewFilter[]) => void;
}) {
    const filters = value ?? [];

    const patch = (index: number, p: Partial<ISavedViewFilter>) =>
        onChange(filters.map((f, i) => (i === index ? { ...f, ...p } : f)));
    const add = () => onChange([...filters, { label: `Filter ${filters.length + 1}`, filter: '' }]);
    const remove = (index: number) => onChange(filters.filter((_, i) => i !== index));

    return (
        <div>
            <Text className={`${u.block} ${u.mb1}`} variant="caption" color="muted">
                <T>Reusable filters shown in the filter bar's saved-filter menu (not user-deletable). Values may reference the context, e.g. the current user.</T>
            </Text>

            {filters.map((f, i) => (
                <div key={`${i}-${filters.length}`} className={panel.entryBox}>
                    <div className={`${panel.row} ${panel.headerGap}`}>
                        <TextField
                            size="small"
                            className={panel.rowGrow}
                            label={<T>Label</T>}
                            defaultValue={f.label}
                            onBlur={(e) => patch(i, { label: e.currentTarget.value })}
                        />
                        <Tooltip title={<T>Delete</T>}>
                            <IconButton size="small" color="error" onClick={() => remove(i)}>
                                <Icon name="delete_outline" size="md" />
                            </IconButton>
                        </Tooltip>
                    </div>
                    <DefaultFilterSetting
                        contentType={contentType}
                        value={f.filter ?? ''}
                        onChange={(filter) => patch(i, { filter })}
                    />
                </div>
            ))}

            <Button size="small" startIcon={<Icon name="add" size="md" />} onClick={add}>
                <T>Add filter</T>
            </Button>
        </div>
    );
}
