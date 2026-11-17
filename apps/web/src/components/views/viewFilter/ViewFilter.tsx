import type { IFilter, IFilterFields, IValuesFilter, ISavedViewFilter } from "herp-types";
import { CONTENT_TYPE_ROOT, hidType, typeFamilyOf } from "herp-types";
import { Button, Chip, Collapse, Icon, IconButton, TextField, Tooltip } from "herp-ui";
import { omit } from "lodash";
import { useEffect, useMemo, useRef, useState } from "react";
import FilterWidgetComponent from "../../filter/FilterWidget";
import SavedFiltersMenu from "./SavedFiltersMenu";
import { useAtomValue, useSetAtom } from "jotai";
import {
    viewQueryAtom, setViewQueryAtom, viewConfigAtom, viewUserFiltersAtom,
    activeFilterLabelAtom, setActiveFilterLabelAtom, addViewUserFilterAtom, removeViewUserFilterAtom,
    viewResolvedBaseFilterAtom,
} from "../ViewContext";
import useConfiguration from "../../../utils/useConfiguration";
import { getHid } from "../../../utils/helper";
import { useT } from "../../translation/Translation";
import styles from "./ViewFilter.module.css";

/**
 * @file The filter bar of a view on herp-ui (board Main): the active filter as a chip that clears it
 * on the left; on the right the full text search, the "Filter" text button that opens the filter
 * form, a menu of saved and predefined filters, and the host's controls (sort, selection,
 * pagination). In a narrow column the bar wraps.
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
    const t = useT();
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

    const { data: scopedFilterSchema } = useConfiguration<IFilter>(
        scopeSource && config?.entity
            ? `/content/${config.entity.bundle}/${config.entity.name}/filter-schema?source=${scopeSource}`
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

    const onSearchChange = (value: string) => {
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

    return <div>

        {/* Wraps in a narrow column (a list beside its detail pane) instead of overflowing it. */}
        <div className={styles.bar}>
            {!disableFilter && hasActiveFilter && <Chip
                size="medium"
                color="primary"
                label={activeLabel ?? t("$count$ filter conditions", { "$count$": count })}
                onDelete={clearAllFilters}
                deleteLabel={t("Clear filter")}
                className={styles.activeFilter}
            />}

            <div className={styles.spacer} />

            {!disableFilter && <TextField
                id="fulltextSearch"
                type="search"
                size="small"
                label={t("Search")}
                hideLabel
                placeholder={t("Search…")}
                value={search}
                onValueChange={onSearchChange}
                className={styles.search}
                startAdornment={<Icon name="search" size="md" />}
                endAdornment={search ? <IconButton size="small" aria-label={t("Clear search")} onClick={resetSearch}><Icon name="close" size="sm" /></IconButton> : null}
            />}

            {!disableFilter && <div className={styles.filterButtons}>
                <Button
                    startIcon={<Icon name="filter_list" size="md" />}
                    aria-expanded={filtersOpen}
                    data-open={filtersOpen ? "" : undefined}
                    className={styles.filterButton}
                    onClick={toggleFilter}
                >
                    {t("Filter")}
                </Button>
                <Tooltip title={t("Saved filters")}>
                    <IconButton
                        size="small"
                        aria-label={t("Saved filters")}
                        aria-haspopup="menu"
                        onClick={(e) => setMenuAnchor(e.currentTarget)}
                    >
                        <Icon name="arrow_drop_down" size="md" />
                    </IconButton>
                </Tooltip>
            </div>}

            {filterAddons}
        </div>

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

        <Collapse in={filtersOpen && !disableFilter}>
            <div className={styles.form}>
                <FilterWidgetComponent key={appliedVersion} filterSchema={effectiveFilterSchema} onChange={onFilterChange} value={{_hid: "", fields: loadedFilters.fields as IFilterFields<IValuesFilter>}} />
            </div>
        </Collapse>

    </div>
}
