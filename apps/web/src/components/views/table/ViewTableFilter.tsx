import type { IFilterFormValues } from "../../filter/FilterWidget";
import type { IFilter } from "herp-types";
import { Close, FilterList, Search } from "@mui/icons-material";
import { Badge, Button, Collapse, IconButton, InputAdornment, TextField } from "@mui/material";
import { Box } from "@mui/system";
import { omit } from "lodash";
import { useEffect, useRef, useState } from "react";
import { getUntrackedObject } from "react-tracked";
import FilterWidgetComponent from "../../filter/FilterWidget";
import { useViewDispatch, useViewState } from "../ViewContext";

type Props = {
    filterSchema: IFilter;
    filterAddons?: React.ReactNode;
}

export default function ViewTableFilter(props: Props) {
    const {filterSchema, filterAddons} = props;
    const dispatchViewState = useViewDispatch();
    const viewState = useViewState();
    const filterDefault = getUntrackedObject(viewState.query.filter);
    //@ts-ignore // do not know hot wo proper type this in IFilter
    const [search, setSearch] = useState(filterDefault?.fields?.$text?.$search ? filterDefault.fields.$text.$search : "");
    const changeTimeout = useRef<NodeJS.Timeout>();
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [filter, setFilter] = useState<IFilter>(filterDefault ? filterDefault : {_hid: "", fields: {}});
    const loadedFilters: Omit<IFilter, "fields.$text"> = filterDefault && filterDefault.fields ? omit(filterDefault, ["fields.$text"]) : {_hid: "", fields: {}};
    const loadedFiltersInArrays: IFilterFormValues["filters"] = loadedFilters.fields && Object.keys(loadedFilters.fields).length > 0 
        ? Object.entries(loadedFilters.fields).map(([fieldName, field]) => ({[fieldName]: field})) 
        : [{}]; // this value is to display the first row in the filters to select an field
    
    const setSearchDelayed = (value: string, filter: IFilter) => {
        let filterToSet: IFilter = filter ? structuredClone(filter) : {_hid: "", fields: {}};
        
        // add search to query when set but not in the newFilter
        if (value) {
            filterToSet.fields = {
                ...{},
                ...filterToSet.fields,
                $text: {
                    // @ts-ignore
                    $search: value,
                    $language: "de",
                    $diacriticSensitive: false,
                    $caseSensitive: false,
                }
            }
        } else {
            if (filterToSet.fields.$text) {
                delete filterToSet.fields.$text;
            }
        }
        
        dispatchViewState({
            type: "SET_QUERY",
            query: {
                skip: 0,
                filter: (Object.keys(filterToSet).length > 0) ? filterToSet : undefined,
            }
        });
    }

    // Clear timeout when unmounting
    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    }, []);


    const onFilterChange = (filter: IFilter | undefined) => {
        setFilter(filter ? filter : {_hid: "", fields: {}});
        setSearchDelayed(search, filter ? filter : {_hid: "", fields: {}});
    };

    const onSearchChange = (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => {
        const value = e.currentTarget.value;
        setSearch(value);

        if (changeTimeout.current) clearTimeout(changeTimeout.current);
        changeTimeout.current = setTimeout(() => {
            setSearchDelayed(value, filter);
        }, 800);
    }

    const resetSearch = () => {
        setSearchDelayed("", filter); 
        setSearch("");
    }

    const toggleFilter = () => {
        setFiltersOpen(open => !open);
    }

    return <Box>

        <Box
            sx={{
                display: "flex",
                gap: 2,
            }}
        >
            <TextField 
                id="fulltextSearch" 
                variant="outlined" 
                value={search}
                onChange={onSearchChange}
                sx={{
                    width: "40%",
                    minWidth: "350px",
                }}
                InputProps={{
                    startAdornment: <InputAdornment position="start"><Search /> </InputAdornment>,
                    endAdornment: search ? <InputAdornment position="end"><IconButton onClick={resetSearch}><Close /></IconButton></InputAdornment> : null,
                }}
                size="small"
            />

            <Badge badgeContent={filter ? Object.keys(filter.fields).filter(key => key !== "$text").length : 0} color="error">
                <Button 
                    aria-label="search"
                    sx={{
                        backgroundColor: filtersOpen ? "primary.main" : "inherit",
                        color: filtersOpen ? "primary.contrastText" : "primary.main",
                        "&:hover": {
                            color: "primary.main",
                        }
                    }}
                    onClick={() => toggleFilter()}
                    variant="outlined"
                >
                    <FilterList />
                </Button>
            </Badge>

            {filterAddons}
        </Box>

        
        <Collapse
            in={filtersOpen}
            sx={{
                marginTop: 2,
                marginLeft: -2,
                marginRight: -2,
                marginBottom: 2,
            }}
        >
            <FilterWidgetComponent filterSchema={filterSchema} onChange={onFilterChange} values={{_hid: "", filters: loadedFiltersInArrays}} />
        </Collapse>
        
    </Box>
}