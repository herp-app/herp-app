import type { ComponentProps, ReactNode, UIEvent } from "react";
import { Alert } from "herp-ui";
import type { IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, IFilter, IListResponse } from "herp-types";
import type { CellState, DirectState, ICellSource, IMatrixRow, IRegisteredPermission, IRolePermission, IVisibleGroup, IVisibleRow, RowSort } from "./permissionMatrix";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Box,
    Chip,
    FormControlLabel,
    IconButton,
    InputAdornment,
    MenuItem,
    Stack,
    Switch,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CheckIcon from "@mui/icons-material/Check";
import CheckBoxIcon from "@mui/icons-material/CheckBox";
import CheckBoxOutlineBlankIcon from "@mui/icons-material/CheckBoxOutlineBlank";
import IndeterminateCheckBoxIcon from "@mui/icons-material/IndeterminateCheckBox";
import FilterAltIcon from "@mui/icons-material/FilterAlt";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import BlockIcon from "@mui/icons-material/Block";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditIcon from "@mui/icons-material/Edit";
import OutlinedFieldset from "../../../forms/fieldsLayer/OutlinedFieldset";
import FieldMultipleDefault from "../multiple/FieldMultipleDefault";
import FilterWidget from "../../../filter/FilterWidget";
import { Modal } from "../../../../app/modal/Modal";
import T, { useT } from "../../../translation/Translation";
import useConfiguration from "../../../../utils/useConfiguration";
import useDebouncedValue from "../../../../utils/useDebouncedValue";
import HtmlComment from "../../../../utils/HtmlComment";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";
import { isFieldInputDisabled } from "../../FieldUtils";
import {
    actionLabel, buildMatrix, canFilter, cycleAction, cycleColumn, cycleRow, directOf, filterConditions,
    removeRowFilter, rowFilters, rowStatesCached, rowSummaryActions, setRowFilter, visibleGroups,
} from "./permissionMatrix";

/**
 * @file Input widget of a role's permissions as a matrix: one row per entity and field, one column
 * per action, cells that grant, deny or inherit, filter lines for grants that hold for matching
 * records only, and a windowed list so only the visible lines are rendered.
 */

type Props = IFieldsInputWidgetProps<Array<IRolePermission>, IFieldMultiple, IFieldWidget>;

const TITLE_COLUMN_WIDTH = 360;
const SHOWN_CONDITIONS = 3;
/** Every line has this height, so the window can be placed by arithmetic. */
const LINE_HEIGHT = 36;
/** Lines rendered above and below the viewport, so a scroll step never shows a gap. */
const OVERSCAN = 8;

/** A filter line being edited: the row and its current filter (`""` for a new line). */
interface IFilterEditing {
    row: IMatrixRow;
    filter: string;
}

/** One rendered line of the table, flattened from the visible groups. */
type Line =
    | { kind: "group"; key: string; group: IVisibleGroup; grantedRows: number; collapsed: boolean }
    | { kind: "row"; key: string; entry: IVisibleRow; expanded: boolean }
    | { kind: "filter"; key: string; row: IMatrixRow; filter: string }
    | { kind: "field"; key: string; row: IMatrixRow };

/** What a cell or summary toggle shows. */
type ToggleFace = "unsupported" | "none" | "allow" | "deny" | "inherited" | "inheritedDenied" | "partial";

function faceOfCell(state: CellState): ToggleFace {
    if (state === "direct") return "allow";
    if (state === "denied") return "deny";
    if (state === "inherited") return "inherited";
    if (state === "inheritedDenied") return "inheritedDenied";
    return "none";
}

/** The face of a set of cells: all allowed, all denied, mixed or empty. */
function summaryFace(states: Array<DirectState>): ToggleFace {
    const allow = states.filter((state) => state === "allow").length;
    const deny = states.filter((state) => state === "disallow").length;
    if (states.length > 0 && allow === states.length) return "allow";
    if (states.length > 0 && deny === states.length) return "deny";
    return allow + deny > 0 ? "partial" : "none";
}

function lineHeld(states: ReturnType<typeof rowStatesCached>): boolean {
    return Object.values(states).some((cell) => cell.state === "direct" || cell.state === "denied");
}

/**
 * Input widget for a role's `permissions` list: the permissions the server has
 * registered, as a matrix of schema rows (grouped by the `__` segments) and
 * action columns. A click on a cell cycles grant → deny → clear; a broader
 * permission that already covers the cell shows as inherited. The own actions
 * (Read own, Update own, Delete own) are columns of content rows that cycle
 * grant → clear only, inherited from the base action or `all` and denied by a
 * deny of either that the core reads after the own grant; a base cell an own
 * grant narrows says so in its tooltip. A content row can carry filter lines
 * — one per filter, each with its own cells — for grants that hold for
 * matching records only. Permissions naming a schema nobody registered (regex
 * wildcards, stale schemas) are rows of their own in the group of their first
 * segment; their schema text is edited in the advanced mode, the plain list
 * editor over the same value.
 *
 * The table is long (every entity, every field) so only the lines inside the
 * scroll viewport are rendered, and the cells are plain buttons, not form
 * controls.
 */
export default function FieldPermissionMatrix(props: Props) {
    const { value, onChange, field, error, errorShow, formConfiguration } = props;
    // A read-only role still shows its grants: the table stays searchable, its cells take no click.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const t = useT();
    const { data: registered, isLoading, error: loadError } = useConfiguration<IListResponse<IRegisteredPermission>>("/permissions");

    const permissions = useMemo<Array<IRolePermission>>(() => (Array.isArray(value) ? value : []), [value]);
    const matrix = useMemo(() => buildMatrix(registered?.data ?? []), [registered]);
    const columns = matrix.columns;

    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedValue(search, 150);
    const [group, setGroup] = useState("");
    const [onlyGranted, setOnlyGranted] = useState(false);
    const [sort, setSort] = useState<RowSort>("schema");
    const [advanced, setAdvanced] = useState(false);
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
    const [expandedRows, setExpandedRows] = useState<Set<string>>(() => new Set());
    // Filter lines that exist only in the widget until their first cell is set
    // (a permission needs an action). Keyed by row.
    const [pendingFilters, setPendingFilters] = useState<Record<string, Array<string>>>({});
    const [editing, setEditing] = useState<IFilterEditing | undefined>(undefined);

    const groups = useMemo(
        () => visibleGroups(matrix, permissions, { search: debouncedSearch, group, onlyGranted }, sort, t),
        [matrix, permissions, debouncedSearch, group, onlyGranted, sort, t],
    );
    // Column cycling reaches registered rows only: a wildcard's actions are its author's call.
    const visibleRows = useMemo(
        () => groups.flatMap((visibleGroup) => visibleGroup.rows.map((entry) => entry.row)).filter((row) => !row.unregistered),
        [groups],
    );

    const lines = useMemo<Array<Line>>(() => {
        const result: Array<Line> = [];
        for (const visibleGroup of groups) {
            const collapsed = collapsedGroups.has(visibleGroup.key);
            const grantedRows = visibleGroup.rows.filter((entry) =>
                lineHeld(rowStatesCached(permissions, entry.row, columns)) || rowFilters(permissions, entry.row).length > 0).length;
            result.push({ kind: "group", key: `g|${visibleGroup.key}`, group: visibleGroup, grantedRows, collapsed });
            if (collapsed) continue;
            for (const entry of visibleGroup.rows) {
                const expanded = entry.expandForSearch || expandedRows.has(entry.row.key);
                result.push({ kind: "row", key: entry.row.key, entry, expanded });
                const held = rowFilters(permissions, entry.row);
                const pending = (pendingFilters[entry.row.key] ?? []).filter((filter) => !held.includes(filter));
                for (const filter of [...held, ...pending]) {
                    result.push({ kind: "filter", key: `${entry.row.key}|${filter}`, row: entry.row, filter });
                }
                if (expanded) {
                    for (const fieldRow of entry.fieldRows) result.push({ kind: "field", key: fieldRow.key, row: fieldRow });
                }
            }
        }
        return result;
    }, [groups, collapsedGroups, expandedRows, pendingFilters, permissions, columns]);

    // The column summaries walk every visible row once per permission change, not per render.
    const columnFaces = useMemo(() => columns.map((action) => {
        const supporting = visibleRows.filter((row) => row.actions.includes(action));
        return {
            action,
            enabled: supporting.length > 0,
            face: summaryFace(supporting.map((row) => directOf(rowStatesCached(permissions, row, columns)[action].state))),
        };
    }), [columns, visibleRows, permissions]);

    const commit = useCallback((next: Array<IRolePermission>) => {
        if (!disabled) onChange(next);
    }, [onChange, disabled]);

    const cycleCell = useCallback((row: IMatrixRow, action: string, filter: string) => {
        commit(cycleAction(permissions, row, action, filter));
    }, [commit, permissions]);

    const cycleLine = useCallback((row: IMatrixRow, filter: string) => {
        commit(cycleRow(permissions, row, filter));
    }, [commit, permissions]);

    const cycleVisibleColumn = useCallback((action: string) => {
        commit(cycleColumn(permissions, visibleRows, action, columns));
    }, [commit, permissions, visibleRows, columns]);

    const removeFilter = useCallback((row: IMatrixRow, filter: string) => {
        commit(removeRowFilter(permissions, row, filter));
        setPendingFilters((current) => ({ ...current, [row.key]: (current[row.key] ?? []).filter((candidate) => candidate !== filter) }));
    }, [commit, permissions]);

    const applyFilter = useCallback((row: IMatrixRow, oldFilter: string, newFilter: string) => {
        setEditing(undefined);
        if (!newFilter || newFilter === oldFilter) return;
        if (oldFilter) commit(setRowFilter(permissions, row, oldFilter, newFilter));
        setPendingFilters((current) => {
            const held = (current[row.key] ?? []).filter((candidate) => candidate !== oldFilter);
            // A moved line that still has no permission stays pending under its new filter.
            const stillPending = !oldFilter || !permissions.some((permission) => permission.filter === oldFilter);
            return { ...current, [row.key]: stillPending && !held.includes(newFilter) ? [...held, newFilter] : held };
        });
    }, [commit, permissions]);

    const toggleGroup = useCallback((key: string) => setCollapsedGroups((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    }), []);
    const toggleExpanded = useCallback((key: string) => setExpandedRows((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    }), []);
    const addFilter = useCallback((row: IMatrixRow) => setEditing({ row, filter: "" }), []);
    const editFilter = useCallback((row: IMatrixRow, filter: string) => setEditing({ row, filter }), []);

    // The window: which lines sit inside the scroll viewport. The sticky head
    // takes the top of the container, so the first line starts below it.
    const containerRef = useRef<HTMLDivElement>(null);
    const headRef = useRef<HTMLTableSectionElement>(null);
    const [viewportHeight, setViewportHeight] = useState(0);
    const [scrollTop, setScrollTop] = useState(0);
    useEffect(() => {
        const element = containerRef.current;
        if (!element) return;
        const measure = () => setViewportHeight(element.clientHeight);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [registered, advanced]);
    const onScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
        const top = event.currentTarget.scrollTop;
        // One state change per line scrolled, not per pixel.
        setScrollTop((current) => (Math.abs(current - top) >= LINE_HEIGHT / 2 ? top : current));
    }, []);
    const headHeight = headRef.current?.offsetHeight ?? 0;
    const firstVisible = Math.max(0, Math.floor((scrollTop - headHeight) / LINE_HEIGHT));
    const visibleCount = Math.ceil((viewportHeight || 480) / LINE_HEIGHT);
    const start = Math.max(0, firstVisible - OVERSCAN);
    const end = Math.min(lines.length, firstVisible + visibleCount + OVERSCAN);
    const windowLines = lines.slice(start, end);

    const grantedCount = permissions.filter((permission) => permission.type === "allow").length;
    const deniedCount = permissions.filter((permission) => permission.type === "disallow").length;
    const label = field.label ? t(field.label) : undefined;

    if (advanced) {
        return <>
            <HtmlComment text="Input Widget: FieldPermissionMatrix (advanced)" />
            <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1 }}>
                <FormControlLabel
                    control={<Switch size="small" checked onChange={() => setAdvanced(false)} />}
                    label={t("Advanced")}
                />
            </Box>
            <FieldMultipleDefault {...(props as unknown as ComponentProps<typeof FieldMultipleDefault>)} />
        </>;
    }

    return <OutlinedFieldset variant="group" label={label} required={!field.optional} error={!!error && errorShow}>
        <HtmlComment text="Input Widget: FieldPermissionMatrix" />

        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center" sx={{ my: 1 }}>
            <TextField
                size="small"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("Search schema, field or label")}
                sx={{ minWidth: 260 }}
                InputProps={{
                    startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
                    endAdornment: search
                        ? <InputAdornment position="end">
                            <IconButton size="small" onClick={() => setSearch("")} aria-label={t("Clear search")}>
                                <ClearIcon fontSize="small" />
                            </IconButton>
                        </InputAdornment>
                        : undefined,
                }}
            />
            <TextField
                select
                size="small"
                value={group}
                onChange={(event) => setGroup(event.target.value)}
                sx={{ minWidth: 160 }}
                SelectProps={{ displayEmpty: true }}
            >
                <MenuItem value="">{t("All groups")}</MenuItem>
                {matrix.groups.map((matrixGroup) =>
                    <MenuItem key={matrixGroup.key} value={matrixGroup.key}>{t(matrixGroup.key)} ({matrixGroup.rows.length})</MenuItem>)}
            </TextField>
            <ToggleButtonGroup
                size="small"
                exclusive
                value={onlyGranted ? "granted" : "all"}
                onChange={(_event, next: string | null) => { if (next) setOnlyGranted(next === "granted"); }}
            >
                <ToggleButton value="all">{t("All")}</ToggleButton>
                <ToggleButton value="granted">{t("Granted")}</ToggleButton>
            </ToggleButtonGroup>
            <TextField
                select
                size="small"
                value={sort}
                onChange={(event) => setSort(event.target.value as RowSort)}
                sx={{ minWidth: 150 }}
            >
                <MenuItem value="schema">{t("Sort by schema")}</MenuItem>
                <MenuItem value="granted">{t("Granted first")}</MenuItem>
            </TextField>
            <Box sx={{ flexGrow: 1 }} />
            <Chip size="small" variant="outlined" label={`${grantedCount} ${t("granted")}`} />
            {deniedCount > 0 && <Chip size="small" variant="outlined" color="error" label={`${deniedCount} ${t("denied")}`} />}
            <FormControlLabel
                control={<Switch size="small" checked={false} onChange={() => setAdvanced(true)} />}
                label={t("Advanced")}
            />
        </Stack>

        {loadError && <Alert severity="warning" variant="outlined">{t("The registered permissions could not be loaded.")}</Alert>}
        {isLoading && <LoadingConfiguration />}

        {registered && <TableContainer
            ref={containerRef}
            onScroll={onScroll}
            sx={{ maxHeight: "60vh", border: 1, borderColor: "divider", borderRadius: 1 }}
        >
            <Table
                size="small"
                stickyHeader
                sx={{
                    "& td, & th": { whiteSpace: "nowrap" },
                    // The theme strips the head background; a sticky header needs one so
                    // the rows scrolling beneath it do not shine through.
                    "& th.MuiTableCell-head": { bgcolor: "background.paper" },
                    // Uniform lines: the window is placed by line count.
                    "& tbody tr": { height: LINE_HEIGHT },
                    "& tbody td": { py: 0, height: LINE_HEIGHT, boxSizing: "border-box" },
                }}
            >
                <TableHead ref={headRef}>
                    <TableRow>
                        <TableCell sx={{ minWidth: TITLE_COLUMN_WIDTH }}>{t("Permission")}</TableCell>
                        <TableCell align="center" padding="checkbox">
                            <span title={t("Every action of the row")}>{t("Row")}</span>
                        </TableCell>
                        {columnFaces.map((column) =>
                            <TableCell key={column.action} align="center" padding="checkbox">
                                <Stack alignItems="center" spacing={0}>
                                    <Typography variant="caption" sx={{ fontWeight: 500 }}>{t(actionLabel(column.action))}</Typography>
                                    <MatrixToggle
                                        face={column.face}
                                        disabled={disabled || !column.enabled}
                                        title={t("Apply to all visible rows")}
                                        ariaLabel={`${t(actionLabel(column.action))}: ${t("Apply to all visible rows")}`}
                                        onClick={() => cycleVisibleColumn(column.action)}
                                    />
                                </Stack>
                            </TableCell>)}
                    </TableRow>
                </TableHead>
                <TableBody>
                    {lines.length === 0 && <TableRow>
                        <TableCell colSpan={columns.length + 2}>
                            <Typography variant="body2" color="text.secondary">{t("No permissions match the current filter.")}</Typography>
                        </TableCell>
                    </TableRow>}
                    {start > 0 && <tr style={{ height: start * LINE_HEIGHT }} aria-hidden><td colSpan={columns.length + 2} style={{ padding: 0, border: 0, height: start * LINE_HEIGHT }} /></tr>}
                    {windowLines.map((line) => {
                        if (line.kind === "group") {
                            return <GroupLine key={line.key} line={line} columnCount={columns.length} onToggle={toggleGroup} />;
                        }
                        if (line.kind === "row") {
                            const { row } = line.entry;
                            return <MatrixLine
                                key={line.key}
                                row={row}
                                filter=""
                                columns={columns}
                                states={rowStatesCached(permissions, row, columns)}
                                onCycleCell={cycleCell}
                                onCycleLine={cycleLine}
                                disabled={disabled}
                                title={<RowTitle
                                    row={row}
                                    expanded={line.expanded}
                                    fieldCount={row.fieldRows.length}
                                    visibleFieldCount={line.entry.fieldRows.length}
                                    onToggleExpanded={toggleExpanded}
                                    onAddFilter={disabled ? undefined : addFilter}
                                />}
                            />;
                        }
                        if (line.kind === "filter") {
                            return <MatrixLine
                                key={line.key}
                                row={line.row}
                                filter={line.filter}
                                columns={columns}
                                states={rowStatesCached(permissions, line.row, columns, line.filter)}
                                onCycleCell={cycleCell}
                                onCycleLine={cycleLine}
                                disabled={disabled}
                                title={<FilterTitle row={line.row} filter={line.filter} onEdit={disabled ? undefined : editFilter} onRemove={disabled ? undefined : removeFilter} />}
                            />;
                        }
                        return <MatrixLine
                            key={line.key}
                            row={line.row}
                            filter=""
                            columns={columns}
                            states={rowStatesCached(permissions, line.row, columns)}
                            onCycleCell={cycleCell}
                            onCycleLine={cycleLine}
                            disabled={disabled}
                            title={<FieldTitle row={line.row} />}
                        />;
                    })}
                    {end < lines.length && <tr style={{ height: (lines.length - end) * LINE_HEIGHT }} aria-hidden><td colSpan={columns.length + 2} style={{ padding: 0, border: 0, height: (lines.length - end) * LINE_HEIGHT }} /></tr>}
                </TableBody>
            </Table>
        </TableContainer>}

        {editing && <FilterEditor
            key={`${editing.row.key}|${editing.filter}`}
            row={editing.row}
            filter={editing.filter}
            onApply={(newFilter) => applyFilter(editing.row, editing.filter, newFilter)}
            onClose={() => setEditing(undefined)}
        />}

        {errorShow && error && <Typography variant="caption" color="error">{error}</Typography>}
    </OutlinedFieldset>;
}

/**
 * The filter dialog over the row's content type. The permission stores the
 * IFilter `fields` object as JSON (what PermissionChecker parses), the widget
 * edits a full IFilter — converted on the way in and out.
 */
function FilterEditor(props: {
    row: IMatrixRow;
    filter: string;
    onApply: (filter: string) => void;
    onClose: () => void;
}) {
    const { row, filter, onApply, onClose } = props;
    const t = useT();
    const [, bundle, entity] = row.segments;
    const { data: filterSchema } = useConfiguration<IFilter>(`/content/${bundle}/${entity}/filter-schema`);
    const [draft, setDraft] = useState<IFilter | undefined>(() => {
        if (!filter) return undefined;
        try {
            return { _hid: "", fields: JSON.parse(filter) } as IFilter;
        } catch {
            return undefined;
        }
    });
    const serialized = draft && draft.fields && Object.keys(draft.fields).length > 0 ? JSON.stringify(draft.fields) : "";

    return <Modal
        open
        label={`${t("Filter")}: ${t(bundle)} › ${t(entity)}`}
        size="md"
        applyLabel={t("Apply")}
        onApply={() => onApply(serialized)}
        onClose={onClose}
    >
        <Box sx={{ p: 2 }}>
            {filterSchema
                ? <FilterWidget filterSchema={filterSchema} value={draft} onChange={setDraft} debounceMs={200} />
                : <T>{"Loading filter schema..."}</T>}
        </Box>
    </Modal>;
}

const GroupLine = memo(function GroupLine(props: {
    line: Extract<Line, { kind: "group" }>;
    columnCount: number;
    onToggle: (key: string) => void;
}) {
    const { line, columnCount, onToggle } = props;
    const t = useT();
    return <TableRow
        hover
        onClick={() => onToggle(line.group.key)}
        sx={{ cursor: "pointer", "& td": { bgcolor: "action.hover", fontWeight: 500 } }}
    >
        <TableCell colSpan={columnCount + 2}>
            <Stack direction="row" alignItems="center" spacing={1}>
                {line.collapsed ? <ChevronRightIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                <span>{t(line.group.key)}</span>
                <Typography variant="caption" color="text.secondary">
                    {line.grantedRows} / {line.group.rows.length} {t("rows granted")}
                </Typography>
            </Stack>
        </TableCell>
    </TableRow>;
});

function rowTitle(row: IMatrixRow, t: (text: string) => string): string {
    if (row.unregistered) return row.fields.length > 0 ? `${row.schema} › ${row.fields.join(" › ")}` : row.schema;
    if (row.fields.length > 0) return row.fields.join(" › ");
    const name = (row.segments.length === 1 ? row.segments : row.segments.slice(1)).map(t).join(" › ");
    return row.covering ? `${name} (${t("all")})` : name;
}

/** A small inline pill button (the MUI Chip is too heavy for a line of a long table). */
function Pill(props: { label: string; active?: boolean; title?: string; onClick?: () => void }) {
    const { label, active, title, onClick } = props;
    return <Box
        component="button"
        type="button"
        title={title}
        onClick={onClick}
        sx={{
            ml: 1, px: 1, height: 22, borderRadius: 11, fontSize: 12, lineHeight: "20px", cursor: onClick ? "pointer" : "default",
            border: 1, borderColor: active ? "primary.main" : "divider",
            bgcolor: active ? "primary.main" : "transparent", color: active ? "primary.contrastText" : "text.secondary",
            "&:hover": onClick ? { borderColor: "text.primary" } : undefined,
        }}
    >{label}</Box>;
}

const RowTitle = memo(function RowTitle(props: {
    row: IMatrixRow;
    expanded: boolean;
    fieldCount: number;
    visibleFieldCount: number;
    onToggleExpanded: (key: string) => void;
    /** Absent on a read-only matrix. */
    onAddFilter?: (row: IMatrixRow) => void;
}) {
    const { row, expanded, fieldCount, visibleFieldCount, onToggleExpanded, onAddFilter } = props;
    const t = useT();
    const title = row.unregistered
        ? t("No registration names this schema: a wildcard or a stale schema. Its text is edited in the advanced mode.")
        : `${t(row.label)} · ${row.schema}`;
    return <>
        <Typography variant="body2" component="span" title={title} sx={{ fontFamily: row.unregistered ? "monospace" : undefined }}>
            {rowTitle(row, t)}
        </Typography>
        {row.unregistered && <Pill label={t("unregistered")} />}
        {fieldCount > 0 && <Pill
            active={expanded}
            label={visibleFieldCount === fieldCount ? `${fieldCount} ${t("fields")}` : `${visibleFieldCount} / ${fieldCount} ${t("fields")}`}
            onClick={() => onToggleExpanded(row.key)}
        />}
        {onAddFilter && canFilter(row) && <IconButton
            size="small"
            title={t("Add a filter line: the grants on it hold for matching records only")}
            aria-label={t("Add filter")}
            onClick={() => onAddFilter(row)}
            sx={{ ml: 0.5 }}
        >
            <FilterAltOutlinedIcon fontSize="small" />
        </IconButton>}
    </>;
});

const FieldTitle = memo(function FieldTitle(props: { row: IMatrixRow }) {
    const { row } = props;
    const t = useT();
    return <Typography
        variant="body2"
        component="span"
        color="text.secondary"
        title={`${t(row.label)} · ${row.schema} › ${row.fields.join(" › ")}`}
    >
        {rowTitle(row, t)}
    </Typography>;
});

const FilterTitle = memo(function FilterTitle(props: {
    row: IMatrixRow;
    filter: string;
    /** Absent on a read-only matrix, like onRemove. */
    onEdit?: (row: IMatrixRow, filter: string) => void;
    onRemove?: (row: IMatrixRow, filter: string) => void;
}) {
    const { row, filter, onEdit, onRemove } = props;
    const t = useT();
    const conditions = filterConditions(filter);
    const shown = conditions.slice(0, SHOWN_CONDITIONS);
    const hidden = conditions.length - shown.length;
    return <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0 }}>
        <FilterAltIcon fontSize="small" color="action" />
        {shown.map((condition, index) => <Chip key={index} size="small" label={condition} />)}
        {hidden > 0 && <Chip size="small" variant="outlined" label={`+${hidden}`} />}
        {conditions.length === 0 && <Chip size="small" variant="outlined" label={t("No filters")} />}
        {onEdit && <IconButton size="small" onClick={() => onEdit(row, filter)} aria-label={t("Edit filter")}><EditIcon fontSize="small" /></IconButton>}
        {onRemove && <IconButton size="small" onClick={() => onRemove(row, filter)} aria-label={t("Remove filter line")}><DeleteOutlineIcon fontSize="small" /></IconButton>}
    </Stack>;
});

/** One line of the matrix: a schema row, one of its filter lines, or a field row. */
const MatrixLine = memo(function MatrixLine(props: {
    row: IMatrixRow;
    filter: string;
    columns: Array<string>;
    states: ReturnType<typeof rowStatesCached>;
    title: ReactNode;
    onCycleCell: (row: IMatrixRow, action: string, filter: string) => void;
    onCycleLine: (row: IMatrixRow, filter: string) => void;
    disabled: boolean;
}) {
    const { row, filter, columns, states, title, onCycleCell, onCycleLine, disabled } = props;
    const t = useT();
    const face = summaryFace(rowSummaryActions(row, states).map((action) => directOf(states[action].state)));
    const held = lineHeld(states);
    const isFieldRow = row.fields.length > 0;
    const name = rowTitle(row, t);

    return <TableRow hover sx={isFieldRow ? { "& td": { color: "text.secondary" } } : undefined}>
        <TableCell sx={{ pl: isFieldRow || filter ? 6 : 3, fontWeight: held ? 600 : 400 }}>
            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", fontWeight: "inherit" }}>{title}</Box>
        </TableCell>
        <TableCell align="center" padding="checkbox">
            <MatrixToggle face={face} ariaLabel={`${name}: ${t("Every action of the row")}`} disabled={disabled} onClick={() => onCycleLine(row, filter)} />
        </TableCell>
        {columns.map((action) => {
            const cell = states[action];
            const supported = row.actions.includes(action);
            const listed = (sources: Array<ICellSource>) => sources.map((source) => `${source.schema}: ${source.actions.join(", ")}`).join("\n");
            const through = cell.sources.length > 0
                ? `${t(cell.state === "inheritedDenied" ? "Denied through" : "Granted through")}\n${listed(cell.sources)}`
                : undefined;
            // A grant an own grant limits to the user's own records says so: the face alone reads as a full grant.
            const narrowed = cell.narrowedBy?.length ? `${t("Limited to own records through")}\n${listed(cell.narrowedBy)}` : undefined;
            const sources = [through, narrowed].filter(Boolean).join("\n") || undefined;
            return <TableCell key={action} align="center" padding="checkbox">
                <MatrixToggle
                    face={supported ? faceOfCell(cell.state) : "unsupported"}
                    title={sources}
                    ariaLabel={`${name}: ${t(actionLabel(action))}`}
                    disabled={disabled}
                    onClick={() => onCycleCell(row, action, filter)}
                />
            </TableCell>;
        })}
    </TableRow>;
});

/**
 * A cell: a plain button with an icon face. Thousands of these sit in the
 * table, so no MUI Checkbox (ripple, form control, label wrapper) per cell.
 * A native disabled fieldset around the form still disables it.
 */
const MatrixToggle = memo(function MatrixToggle(props: {
    face: ToggleFace;
    title?: string;
    ariaLabel: string;
    disabled?: boolean;
    onClick: () => void;
}) {
    const { face, title, ariaLabel, disabled, onClick } = props;
    if (face === "unsupported") {
        return <Box component="span" sx={{ color: "text.disabled" }}>–</Box>;
    }
    const icon = face === "allow" ? <CheckBoxIcon fontSize="small" color="primary" />
        : face === "deny" ? <BlockIcon fontSize="small" color="error" />
        : face === "partial" ? <IndeterminateCheckBoxIcon fontSize="small" color="primary" />
        : face === "inherited" ? <CheckIcon fontSize="small" color="success" />
        : face === "inheritedDenied" ? <BlockIcon fontSize="small" color="error" sx={{ opacity: 0.6 }} />
        : <CheckBoxOutlineBlankIcon fontSize="small" sx={{ color: "action.disabled" }} />;
    return <Box
        component="button"
        type="button"
        role="checkbox"
        aria-checked={face === "allow" || face === "deny" ? true : face === "partial" ? "mixed" : false}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={onClick}
        sx={{
            width: 28, height: 28, p: 0, border: 0, borderRadius: 1, bgcolor: "transparent", cursor: "pointer",
            display: "inline-flex", alignItems: "center", justifyContent: "center", color: "inherit",
            "&:hover": { bgcolor: "action.hover" },
            "&:disabled": { cursor: "default", opacity: 0.4 },
        }}
    >{icon}</Box>;
});
