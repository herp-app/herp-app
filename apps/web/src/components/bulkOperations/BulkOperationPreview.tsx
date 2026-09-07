import type { IBulkDryRunResult, IBulkFieldOperation, IValues, IView } from "herp-types";
import type { ViewColumnComponent, ViewColumnComponentProps } from "../views/table/viewColumnComponents";
import { Alert, Box, Stack, Typography } from "@mui/material";
import { useMemo } from "react";
import FieldDisplay from "../fields/FieldDisplay";
import T, { useT } from "../translation/Translation";
import View from "../views/View";
import { ViewProvider } from "../views/ViewContext";
import { getTableViewConfigFromSchema } from "../views/ViewUtils";
import { getHid, getLabelKey } from "../../utils/helper";

/** Wire delimiter of bulk field paths (see the api's BulkOperationFormSchema). */
export const BULK_PATH_DELIMITER = "/";

type Props = {
    view: IView;
    operations: IBulkFieldOperation[];
    result: IBulkDryRunResult;
};

/**
 * Step two of the bulk wizard: the dry-run sample rendered as a table view of
 * the entity — the label column plus every touched field, each cell showing
 * the value before (struck through) and after. Records the validation
 * rejected are listed instead of shown.
 */
export default function BulkOperationPreview({ view, operations, result }: Props) {
    const t = useT();

    const touchedTopLevel = useMemo(
        () => [...new Set(operations.map(op => op.field.split(BULK_PATH_DELIMITER)[0]))],
        [operations],
    );

    const previewView = useMemo(() => {
        const labelKey = getLabelKey(view.entity.fields as unknown as IValues, undefined, true);
        const columns = [...(labelKey && !touchedTopLevel.includes(labelKey) ? [labelKey] : []), ...touchedTopLevel];
        return getTableViewConfigFromSchema(view.entity.name, view.entity.fields, {
            bundle: typeof view.entity.bundle === "string" ? view.entity.bundle : getHid(view.entity.bundle),
            label: view.label,
            columnsByName: columns,
        });
    }, [view, touchedTopLevel]);

    const columnComponents = useMemo<ViewColumnComponent[]>(() => touchedTopLevel.map(fieldName => ({
        match: fieldName,
        component: (props: ViewColumnComponentProps) => <BeforeAfterCell {...props} changes={result.changes[props.row._hid.toString()] ?? {}} />,
    })), [touchedTopLevel, result.changes]);

    return <Stack spacing={2}>
        <Alert severity="info">
            <T replace={{ "$count": result.length, "$sample": result.data.length }}>
                $count entries will be changed. Preview of the first $sample:
            </T>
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
