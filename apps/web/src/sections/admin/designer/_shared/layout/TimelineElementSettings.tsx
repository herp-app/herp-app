import type { IElementTimelineVariant, ITimeline } from 'herp-types';
import { Text } from "herp-ui";
import { Box, MenuItem, TextField } from '@mui/material';
import type IDataContextAdmin from '../../../IDataContextAdmin';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid, isHidOrTempId } from '../../../../../utils/helper';
import { useDataContextById } from '../../../../../app/dataContext/DataContext';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file Settings panel of a placed timeline element. It picks the timeline from the timelines of the
 * designed entity. Without an entity it lists all timelines.
 */

/**
 * Settings panel for the `timeline` slot-element variant. Unlike View/Display
 * (plain reference fields), a timeline is bound to an entity via its `target`,
 * so we offer a Select filtered to timelines whose target is the entity being
 * designed (read from the admin context). Without an entity context we fall back
 * to listing all timelines.
 */
export function TimelineElementSettings({
    value, onChange,
}: {
    value: IElementTimelineVariant;
    onChange: (next: IElementTimelineVariant) => void;
}) {
    const adminContext = useDataContextById<IDataContextAdmin>('admin');
    const entityHid = adminContext?.entity ? getHid(adminContext.entity._hid ?? adminContext.entity) : '';

    // Filter timelines to the current entity's target when known.
    const filter = isHidOrTempId(entityHid)
        ? JSON.stringify({ _hid: '', fields: { target: { $eq: entityHid } } })
        : undefined;
    const { data: timelines } = useConfiguration<{ data: ITimeline[]; length: number }>(
        filter ? `/timelines?filter=${encodeURIComponent(filter)}` : '/timelines',
    );

    const current = getHid(value.timelineReference) || String(value.timelineReference ?? '');
    const options = timelines?.data ?? [];

    return (
        <Box sx={{ p: 1 }}>
            <Text className={`${u.px1} ${u.pt1}`} variant="subtitle2">Timeline Element</Text>
            <Box sx={{ p: 1 }}>
                <TextField
                    select
                    fullWidth
                    size="small"
                    label="Timeline"
                    value={options.some((t) => String(t._hid) === current) ? current : ''}
                    onChange={(e) => onChange({ ...value, timelineReference: e.target.value as IElementTimelineVariant['timelineReference'] })}
                    helperText={isHidOrTempId(entityHid)
                        ? 'Timelines targeting this entity'
                        : 'All timelines (no entity context)'}
                >
                    {options.length === 0 && <MenuItem value="" disabled>No timelines</MenuItem>}
                    {options.map((t) => (
                        <MenuItem key={String(t._hid)} value={String(t._hid)}>{t.label || t.name}</MenuItem>
                    ))}
                </TextField>
            </Box>
        </Box>
    );
}
