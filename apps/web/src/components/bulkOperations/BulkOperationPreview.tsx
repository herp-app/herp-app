import type { BulkOperationAction, IBulkDryRunResult, IBulkFieldOperation, IValues, IView } from "herp-types";
import { Alert } from "herp-ui";
import type { ViewColumnComponent, ViewColumnComponentProps } from "../views/table/viewColumnComponents";
import { Box, Stack, Typography } from "@mui/material";
import { useMemo } from "react";
import FieldDisplay from "../fields/FieldDisplay";
import T, { useT } from "../translation/Translation";
import View from "../views/View";
import { ViewProvider } from "../views/ViewContext";
import { getTableViewConfigFromSchema } from "../views/ViewUtils";
import { getHid, getLabelKey } from "../../utils/helper";

/**
 * @file Preview step of the bulk wizard: the dry-run sample as a table view of the entity, with
 * before/after cells for an update.
 */

/** Wire delimiter of bulk field paths (see the api's BulkOperationFormSchema). */
export const BULK_PATH_DELIMITER = "/";

type Props = {
    view: IView;
    action: BulkOperationAction;
    operations: IBulkFieldOperation[];
    result: IBulkDryRunResult;
};

/**
 * Preview step of the bulk wizard: the dry-run sample rendered as a table view
 * of the entity. For an update: the label column plus every touched field,
 * each cell showing the value before (struck through) and after. For a delete:
 * the host view's own columns (or the label), as the entries are. Records the
 * validation rejected are listed instead of shown.
 */
export default function BulkOperationPreview({ view, action, operations, result }: Props) {
    const t = useT();

    const touchedTopLevel = useMemo(
        () => action === "delete" ? [] : [...new Set(operations.map(op => op.field.split(BULK_PATH_DELIMITER)[0]))],
        [action, operations],
    );

    const previewView = useMemo(() => {
        const labelKey = getLabelKey(view.entity.fields as unknown as IValues, undefined, true);
        const hostColumns = (view.viewType?.table?.columns ?? [])
            .map(column => column.field?.name)
            .filter((name): name is string => typeof name === "string" && name in view.entity.fields);
        const columns = action === "delete"
            ? (hostColumns.length > 0 ? hostColumns : (labelKey ? [labelKey] : []))
            : [...(labelKey && !touchedTopLevel.includes(labelKey) ? [labelKey] : []), ...touchedTopLevel];
        return getTableViewConfigFromSchema(view.entity.name, view.entity.fields, {
            bundle: typeof view.entity.bundle === "string" ? view.entity.bundle : getHid(view.entity.bundle),
            label: view.label,
            columnsByName: columns,
        });
    }, [view, action, touchedTopLevel]);

    const columnComponents = useMemo<ViewColumnComponent[]>(() => touchedTopLevel.map(fieldName => ({
        match: fieldName,
        component: (props: ViewColumnComponentProps) => <BeforeAfterCell {...props} changes={result.changes[getHid(props.row._hid)] ?? {}} />,
    })), [touchedTopLevel, result.changes]);

    return <Stack spacing={2}>
        <Alert severity={action === "delete" ? "warning" : "info"}>
            {action === "delete"
                ? <T replace={{ "$count": result.length, "$sample": result.data.length }}>
                    $count entries will be deleted. Preview of the first $sample:
                </T>
                : <T replace={{ "$count": result.length, "$sample": result.data.length }}>
                    $count entries will be changed. Preview of the first $sample:
                </T>}
        </Alert>

        {result.errors.length > 0 && <Alert severity="warning">
            <Typography variant="body2">{t("Entries the validation rejected (they will be skipped):")}</Typography>
            <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {result.errors.map(error => <li key={error.hid}>
                    <Typography variant="caption">{error.hid}{error.field ? ` · ${error.field}` : ""}: {t(error.message)}</Typography>
                </li>)}
            </Box>
        </Alert>}

        {result.data.length > 0 && <Box sx={{ minHeight: 200 }}>
            <ViewProvider
                configuration={previewView}
                data={{ data: result.data, length: result.data.length }}
            >
                <View view={previewView} disableActions={true} columnComponents={columnComponents} />
            </ViewProvider>
        </Box>}
    </Stack>;
}

/** A preview cell: the touched field's value before → after. */
function BeforeAfterCell(props: ViewColumnComponentProps & { changes: IBulkDryRunResult["changes"][string] }) {
    const { value, field, changes } = props;
    if (!field) return <>{String(value ?? "")}</>;

    const display = { _hid: "", displayLabel: "disable" as const, hideItemLabels: true };
    const topLevelChange = changes[field.name];
    // Sub-field edits of a document/composite: list them as text lines.
    const nestedChanges = Object.entries(changes).filter(([path]) => path !== field.name && path.startsWith(field.name + BULK_PATH_DELIMITER));

    return <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
        {topLevelChange && topLevelChange.before !== undefined && topLevelChange.before !== null && <Box sx={{ opacity: 0.6, textDecoration: "line-through" }}>
            <FieldDisplay value={topLevelChange.before} field={field} display={display} />
        </Box>}
        {nestedChanges.map(([path, change]) => <Typography key={path} variant="caption" color="text.secondary">
            {path.split(BULK_PATH_DELIMITER).slice(1).join(".")}: <s>{formatValue(change.before)}</s> → {formatValue(change.after)}
        </Typography>)}
        {(value !== undefined && value !== null)
            ? <FieldDisplay value={value} field={field} display={display} />
            : <Typography variant="caption" color="text.secondary">—</Typography>}
    </Box>;
}

function formatValue(value: unknown): string {
    if (value === undefined || value === null || value === "") return "—";
    return typeof value === "object" ? JSON.stringify(value) : String(value);
}
