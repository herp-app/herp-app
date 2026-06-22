import type { DateTypes } from "../nodes/DateNode";
import type { PillSelectorProps } from "./PillSelector";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { Box, Typography } from "@mui/material";
import { TreeItem, TreeView } from "@mui/x-tree-view";
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import LabelIcon from '@mui/icons-material/Label';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import { INSERT_DATE_COMMAND } from "../plugins/DatePlugin";
import { DEFAULT_RELATIVE_DATE } from "../nodes/DateNode";

type DateOption = { label: string; type: DateTypes; group: string };

const dateOptions: DateOption[] = [
    // Absolute dates
    { label: "Today (now)", type: "now", group: "Dates" },
    { label: "Yesterday", type: "yesterday", group: "Dates" },
    { label: "Tomorrow", type: "tomorrow", group: "Dates" },
    // Relative offset (now±<n><unit>) — inserts a pill with structured
    // direction / amount / unit inputs (adjust after insertion).
    { label: "Relative (e.g. 7 days ago)", type: DEFAULT_RELATIVE_DATE, group: "Relative" },
    // Format strings (date-fns)
    { label: "Year (yyyy)", type: "yyyy", group: "Format" },
    { label: "Year short (yy)", type: "yy", group: "Format" },
    { label: "Month (MM)", type: "MM", group: "Format" },
    { label: "Day (dd)", type: "dd", group: "Format" },
    { label: "Week (ww)", type: "ww", group: "Format" },
    { label: "Hour (HH)", type: "HH", group: "Format" },
    { label: "Minute (mm)", type: "mm", group: "Format" },
    { label: "Date (yyyy-MM-dd)", type: "yyyy-MM-dd", group: "Format" },
    { label: "Date+Time (yyyy-MM-dd HH:mm)", type: "yyyy-MM-dd HH:mm", group: "Format" },
];

export default function PillDateSelect(props: PillSelectorProps) {
    const { query } = props;
    const [editor] = useLexicalComposerContext();
    const queryLower = query?.toLowerCase() ?? '';

    const onClickAddDate = (dateType: DateTypes) => {
        editor.dispatchCommand(INSERT_DATE_COMMAND, { dateType });
    };

    const filtered = queryLower
        ? dateOptions.filter(({ label, type }) => label.toLowerCase().includes(queryLower) || type.toLowerCase().includes(queryLower))
        : dateOptions;

    if (filtered.length === 0) return null;

    const groups = [...new Set(filtered.map(o => o.group))];

    return (
        <TreeView
            aria-label="date options"
            defaultCollapseIcon={<ExpandMoreIcon />}
            defaultExpandIcon={<ChevronRightIcon />}
            defaultExpanded={groups}
        >
            {groups.map(group => (
                <TreeItem
                    key={group}
                    nodeId={group}
                    label={<Typography variant="body2" sx={{ fontWeight: 600 }}>{group}</Typography>}
                >
                    {filtered.filter(o => o.group === group).map(({ label, type }) => (
                        <TreeItem
                            key={type}
                            nodeId={`date-${type}`}
                            onClick={() => onClickAddDate(type)}
                            label={
                                <Box sx={{ display: 'flex', alignItems: 'center', p: 0.5, pr: 0 }}>
                                    <Box component={group === 'Format' ? LabelIcon : CalendarMonthIcon} color="inherit" sx={{ mr: 1, fontSize: '1.2em' }} />
                                    <Typography variant="body2" sx={{ fontWeight: 'inherit', flexGrow: 1 }}>
                                        {label}
                                    </Typography>
                                </Box>
                            }
                        />
                    ))}
                </TreeItem>
            ))}
        </TreeView>
    );
}
