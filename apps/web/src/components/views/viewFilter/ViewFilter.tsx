import type { IFilter, IFilterFields, IValuesFilter, ISavedViewFilter } from "herp-types";
import { CONTENT_TYPE_ROOT, hidType, typeFamilyOf } from "herp-types";
import { ArrowDropDown, Close, FilterList, Search } from "@mui/icons-material";
import { Badge, Button, ButtonGroup, Collapse, IconButton, InputAdornment, TextField } from "@mui/material";
import { Box } from "@mui/system";
import { omit } from "lodash";
import { useEffect, useMemo, useRef, useState } from "react";
import FilterWidgetComponent from "../../filter/FilterWidget";
import SavedFiltersMenu from "./SavedFiltersMenu";
import { useAtomValue, useSetAtom } from "jotai";
import {
    viewQueryAtom, setViewQueryAtom, viewConfigAtom, viewUserFiltersAtom,
    activeFilterLabelAtom, setActiveFilterLabelAtom, addViewUserFilterAtom, removeViewUserFilterAtom,
    viewResolvedBaseFilterAtom, viewRequestPathAtom,
} from "../ViewContext";
import useConfiguration from "../../../utils/useConfiguration";
import { getHid } from "../../../utils/helper";

/**
 * @file The filter bar of a view. It has a full text search, a filter form that opens and closes
 * and a menu of saved and predefined filters. The host can add more controls, like sort,
 * selection and pagination. In a narrow column the bar wraps. The scoped filter schema of a pinned
 * source record is a sibling endpoint of the view's request path, so it carries the bundle name.
 */

type Props = {
    filterSchema: IFilter;
    filterAddons?: React.ReactNode;
    /** When true, hide the search input + filter-toggle button but
     *  still render any `filterAddons`. Lets a host (e.g. kanban) keep
     *  sort/pagination toggles visible while honouring the view's
     *  `disableFilter` block setting. */
    disableFilter?: boolean;
}

const EMPTY_FILTER: IFilter = { _hid: "", fields: {} };

/** Count of active conditions (excluding the free-text `$text` marker). */
function conditionCount(filter: IFilter | undefined): number {
    return filter ? Object.keys(filter.fields ?? {}).filter((k) => k !== "$text").length : 0;
}

/**
 * Generic view filter bar — full-text search + collapsible filter form +
 * a saved-filter menu (author-defined `predefinedFilters` and the user's own
 * localStorage filters). Driven by the view's `viewQueryAtom`; shared by every
 * view type (table, kanban, …).
 */
export default function ViewFilter(props: Props) {
    const {filterSchema, filterAddons, disableFilter} = props;
    const setQuery = useSetAtom(setViewQueryAtom);
    const query = useAtomValue(viewQueryAtom);
    const config = useAtomValue(viewConfigAtom);
    const resolvedBase = useAtomValue(viewResolvedBaseFilterAtom);

    // A base filter pinning THE source record a values field reads its schema
    // from (e.g. a variant view scoped to one product) switches the
    // runtime-attribute filter offer from the type-level aggregate (embedded
    // in the served view) to the record's OWN effective schema — including
    // its product-specific extras. Detected generically: an $eq on the
    // sibling reference any dynamicDocumentValues field declares.
    const scopeSource = useMemo<string | undefined>(() => {
        const entityFields = config?.entity?.fields as Record<string, { fieldType?: string; schemaSource?: { referenceField?: string } }> | undefined;
        const conditions = resolvedBase?.fields as Record<string, unknown> | undefined;
        if (!entityFields || !conditions) return undefined;
        for (const field of Object.values(entityFields)) {
            const referenceField = field?.fieldType === "dynamicDocumentValues" ? field.schemaSource?.referenceField : undefined;
            if (!referenceField) continue;
            const condition = conditions[referenceField];
            const value = condition && typeof condition === "object" ? (condition as { $eq?: unknown }).$eq : condition;
            const hid = getHid(value) || (typeof value === "string" ? value : "");
            if (typeFamilyOf(hidType(hid)) === CONTENT_TYPE_ROOT) return hid;
        }
        return undefined;
    }, [config, resolvedBase]);

    // A sibling of the list endpoint: `content/<bundle name>/<entity>` (see contentPathOf). A view
    // with static rows has no path and no scoped offer.
    const requestPath = useAtomValue(viewRequestPathAtom);
    const { data: scopedFilterSchema } = useConfiguration<IFilter>(
        scopeSource && requestPath
            ? `/${requestPath}/filter-schema?source=${scopeSource}`
            : undefined,
        // The scoped offer must mirror the record as it is NOW — but a filter
        // bar remounts on every view→edit→back, so a half-minute is fresh enough.
        { staleTime: 30_000 },
    );
    const effectiveFilterSchema = scopedFilterSchema ?? filterSchema;
    const userFilters = useAtomValue(viewUserFiltersAtom);
    const activeLabel = useAtomValue(activeFilterLabelAtom);
    const setActiveLabel = useSetAtom(setActiveFilterLabelAtom);
    const addUserFilter = useSetAtom(addViewUserFilterAtom);
    const removeUserFilter = useSetAtom(removeViewUserFilterAtom);
    const filterDefault = query.filter;
    // Free-text now flows through `query.q` (routed to the search engine for indexed
    // entities, with a Mongo $text fallback otherwise). Seed from q, falling back to a
    // legacy persisted $text filter for backward compatibility.
    //@ts-ignore // legacy $text shape
    const [search, setSearch] = useState(query.q ?? (filterDefault?.fields?.$text?.$search ?? ""));
    const changeTimeout = useRef<ReturnType<typeof setTimeout>>();
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [filter, setFilter] = useState<IFilter>(filterDefault ? filterDefault : EMPTY_FILTER);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    // Bumped only when a saved filter is applied, to remount the (uncontrolled)
    // FilterWidget so the open form re-seeds from the new filter. NOT bumped on
    // manual edits, so typing in the form doesn't remount mid-edit.
    const [appliedVersion, setAppliedVersion] = useState(0);

    const predefined = useMemo<Array<ISavedViewFilter>>(() => config?.predefinedFilters ?? [], [config]);

    const loadedFilters: Omit<IFilter, "fields.$text"> = useMemo(() => {
        return filterDefault && filterDefault.fields ? omit(filterDefault, ["fields.$text"]) : EMPTY_FILTER;
    }, [filterDefault]);

    const setSearchDelayed = (value: string, filter: IFilter) => {
        // Free-text goes to `q` (search engine / Mongo $text fallback); the
        // structured filter stays separate and always runs on Mongo.
        const hasFilter = filter && Object.keys(filter.fields ?? {}).length > 0;
        setQuery({
            skip: 0,
            q: value || undefined,
            filter: hasFilter ? filter : undefined,
        });
    }

    // Clear timeout when unmounting
    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    }, []);


    const onFilterChange = (filter: IFilter | undefined) => {
        // A manual edit diverges from any applied saved filter → drop the label.
        setActiveLabel(undefined);
        setFilter(filter ? filter : EMPTY_FILTER);
        setSearchDelayed(search, filter ? filter : EMPTY_FILTER);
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

    /** Apply a saved filter: its (possibly expression-carrying) IFilter becomes
     *  the live filter — resolved at fetch time by the ViewProvider — and the
     *  badge shows its label until the user edits the filter. */
    const applySavedFilter = (saved: ISavedViewFilter) => {
        let parsed: IFilter | undefined;
        try { parsed = saved.filter ? (JSON.parse(saved.filter) as IFilter) : undefined; } catch { parsed = undefined; }
        const next = parsed && parsed.fields ? parsed : EMPTY_FILTER;
        setFilter(next);
        setActiveLabel(saved.label);
        setSearchDelayed(search, next);
        setAppliedVersion((v) => v + 1);
    };

    /** Save the current structured filter (minus free-text) under a label. */
    const saveCurrentFilter = (label: string) => {
        const fields = omit(filter.fields ?? {}, ["$text"]) as IFilterFields<IValuesFilter>;
        addUserFilter({ label, filter: JSON.stringify({ _hid: "", fields }) });
        setActiveLabel(label);
    };

    /** Clear the structured filter (and any active saved-filter label); keeps
     *  the free-text search, which has its own clear affordance. */
    const clearAllFilters = () => {
        setFilter(EMPTY_FILTER);
        setActiveLabel(undefined);
        setSearchDelayed(search, EMPTY_FILTER);
        setAppliedVersion((v) => v + 1);
    };

    const count = conditionCount(filter);
    const hasActiveFilter = count > 0 || !!activeLabel;

    return <Box>

        {/* Wraps in a narrow column (a list beside its detail pane) instead of overflowing it. */}
        <Box
            sx={{
                display: "flex",
                flexWrap: "wrap",
                gap: 2,
                rowGap: 1,
            }}
        >
            {!disableFilter && <TextField
                id="fulltextSearch"
                variant="outlined"
                value={search}
                onChange={onSearchChange}
                sx={{
                    width: "40%",
                    minWidth: "min(350px, 100%)",
                }}
                InputProps={{
                    startAdornment: <InputAdornment position="start"><Search /> </InputAdornment>,
                    endAdornment: search ? <InputAdornment position="end"><IconButton onClick={resetSearch}><Close /></IconButton></InputAdornment> : null,
                }}
                size="small"
            />}

            {!disableFilter && <Badge
                badgeContent={hasActiveFilter ? (
                    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.25 }}>
                        {activeLabel ? (activeLabel.length > 16 ? activeLabel.slice(0, 15) + "…" : activeLabel) : count}
                        <Close
                            sx={{ fontSize: 12, cursor: "pointer" }}
                            onClick={(e) => { e.stopPropagation(); clearAllFilters(); }}
                        />
                    </Box>
                ) : 0}
                color="error"
                max={999}
                sx={{ "& .MuiBadge-badge": {
                    whiteSpace: "nowrap",
                    maxWidth: 160,
                    // Anchor the badge's right edge to the corner so it grows to
                    // the LEFT (over the button) instead of overflowing right.
                    right: 0,
                    transform: "scale(1) translate(0, -50%)",
                    transformOrigin: "100% 0%",
                } }}
            >
                <ButtonGroup variant="outlined">
                    <Button
                        aria-label="toggle filter"
                        sx={{
                            backgroundColor: filtersOpen ? "primary.main" : "inherit",
                            color: filtersOpen ? "primary.contrastText" : "primary.main",
                            "&:hover": { color: "primary.main" },
                        }}
                        onClick={toggleFilter}
                    >
                        <FilterList />
                    </Button>
                    <Button
                        aria-label="saved filters"
                        sx={{ px: 0.5, minWidth: 0 }}
                        onClick={(e) => setMenuAnchor(e.currentTarget)}
                    >
                        <ArrowDropDown />
                    </Button>
                </ButtonGroup>
            </Badge>}

            {filterAddons}
        </Box>

        <SavedFiltersMenu
            anchorEl={menuAnchor}
            open={!!menuAnchor}
            onClose={() => setMenuAnchor(null)}
            predefined={predefined}
            userFilters={userFilters}
            activeLabel={activeLabel}
            onApply={applySavedFilter}
            onDelete={removeUserFilter}
            canSave={count > 0}
            onSave={saveCurrentFilter}
        />


        <Collapse
            in={filtersOpen && !disableFilter}
            sx={{
                marginTop: 2,
                marginBottom: 2,
            }}
        >
            <FilterWidgetComponent key={appliedVersion} filterSchema={effectiveFilterSchema} onChange={onFilterChange} value={{_hid: "", fields: loadedFilters.fields as IFilterFields<IValuesFilter>}} />
        </Collapse>

    </Box>
}
