import type { SelectChangeEvent } from "@mui/material";
import { FormControl, IconButton, InputLabel, MenuItem, Select } from "@mui/material";
import T, { useT } from "../../translation/Translation";
import { useViewDispatch, useViewState } from "../ViewContext";
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';

export default function ViewKanbanSort(props: {orderFieldKey?: string}) {
    const t = useT();
    const {orderFieldKey} = props;
    const {configuration, query} = useViewState();
    const dispatchViewState = useViewDispatch();
    const selected = query.sort ? Object.keys(query.sort)[0] : "";
    const direction = query.sort && query.sort[selected] ? query.sort[selected] : 1;

    const fields = Object.entries(configuration.entity.fields).map(([fieldName, field]) => ({
        value: fieldName,
        label: field.label,
    }));

    const handleChange = (event: SelectChangeEvent) => {
        const value = event.target.value as string;

        let directionToSet  = direction;
        // when custom ordering is set only one direction is allowed to prevent ordering confusion
        if (value === orderFieldKey) {
            directionToSet = -1;
        }

        dispatchViewState({
            type: "SET_QUERY",
            query: {
                skip: 0,
                sort: {
                    [event.target.value]: directionToSet,
                }
            }
        });
    };

    const handleDirection = () => {
            const newDirection = direction === 1 ? -1 : 1
            
            if (selected) {
                dispatchViewState({
                    type: "SET_QUERY",
                    query: {
                        skip: 0,
                        sort: {
                            [selected]: newDirection,
                        }
                    }
                });
            }

            return newDirection;
    }

    return <>
    <FormControl>
        <InputLabel id="sort-by-label"><T>Sort by</T></InputLabel>
        <Select
            labelId="sort-by-label"
            id="sort-by-select"
            value={selected}
            label={t("Sort by")}
            onChange={handleChange}
            sx={{minWidth: "200px"}}
            startAdornment={<IconButton
                sx={{ml: -1.6}}
                onClick={handleDirection}
                disabled={selected === orderFieldKey}
            >
                {direction === 1 ? <ArrowDownwardIcon /> : <ArrowUpwardIcon />}
            </IconButton>}
        >
            {fields.find(field => field.value === orderFieldKey) && <MenuItem value={orderFieldKey} key={orderFieldKey}><strong><T>Custom Order</T></strong></MenuItem>}
            {fields.filter(field => field.value !== orderFieldKey).map(field => <MenuItem value={field.value} key={field.value}><T>{field.label}</T></MenuItem>)}
        </Select>
    </FormControl>
    {/* To prevent confusion in custom ordering to the users only one direction is allowed */}
    
    </>
}