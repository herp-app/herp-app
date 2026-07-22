import type { IFieldsInputWidgetProps, IForm, ILayout } from 'herp-types';
import { parseWorkflowUserForm } from 'herp-types';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Box, Button, Chip, Dialog, Stack, Typography } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import FieldUnknownDefault from '../../../../../components/fields/inputWidgets/unknown/FieldUnknownDefault';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import FormDesigner from '../../forms/FormDesigner';
import type { DesignerSaveRef } from '../../_shared/save/DesignerSave';
import { useNodeEdit } from './NodeEditContext';
import {
    ASK_USER_NODE_TYPE,
    buildDesignerSeedForm,
    serializeWorkflowUserForm,
    workflowUserFormSummary,
} from './workflowUserFormDesigner';

/**
 * Inline form editor for the Ask-user-input node's `formSchema` config: the
 * sidebar shows a compact summary of the configured fields; "Edit form"
 * opens a full-screen dialog mounting the REAL admin FormDesigner, seeded
 * from the node's blob (`buildDesignerSeedForm`). The ONLY difference to
 * the standalone designer is the save seam: nothing is ever persisted via
 * REST — the designer runs with `dryRun` + `hideSave`, and Apply serializes
 * the whole session (`DesignerSaveRef.getStoreState()` + `getChanges()`)
 * into one `IWorkflowUserForm` blob emitted as a single onChange. Cancel
 * discards the session (the dialog unmounts, session state is local).
 *
 * The designer's own `HistoryProvider` (mounted inside FormDesigner) gives
 * session-local undo/redo for free.
 *
 * Fallback to the raw JSON editor for foreign node types, unreadable values
 * and broken blobs — same pattern as WorkflowEntityFilterWidget.
 */
function WorkflowFormSchemaWidget(props: IFieldsInputWidgetProps<unknown>) {
    const { value, onChange, path } = props;
    const nodeEdit = useNodeEdit();
    const isAskNode = nodeEdit?.nodeTypeId === ASK_USER_NODE_TYPE;

    const parsed = useMemo(() => parseWorkflowUserForm(value), [value]);

    const [open, setOpen] = useState(false);
    const [seed, setSeed] = useState<{ form: IForm; layout?: ILayout } | null>(null);
    const [seedError, setSeedError] = useState(false);
    const saveRef = useRef<DesignerSaveRef | null>(null);

    // Template main layouts get embedded into the blob at Apply. Shares the
    // react-query cache with the designer's own `/layouts` fetch.
    const layoutsQuery = useConfiguration<ILayout[]>(open ? '/layouts' : undefined);

    const handleOpen = useCallback(() => {
        if (!parsed) return;
        try {
            const form = buildDesignerSeedForm(parsed);
            const layout = parsed.kind === 'blob' ? parsed.blob.layout : undefined;
            setSeed({ form, ...(layout ? { layout } : {}) });
            setOpen(true);
        } catch {
            // Broken blob (missing field references) — never open a designer
            // that would silently drop data; offer the raw editor instead.
            setSeedError(true);
        }
    }, [parsed]);

    const handleCancel = useCallback(() => {
        setOpen(false);
        setSeed(null);
    }, []);

    const handleApply = useCallback(() => {
        const api = saveRef.current;
        if (!api || !seed) return;
        const store = api.getStoreState();
        const layoutsByHid: Record<string, ILayout> = {};
        for (const layout of layoutsQuery.data ?? []) {
            const hid = getHid(layout);
            if (hid) layoutsByHid[hid] = layout;
        }
        const blob = serializeWorkflowUserForm({
            seedForm: seed.form,
            seedLayout: seed.layout,
            storeFields: store?.fields ?? {},
            storeWidgets: store?.widgets ?? {},
            changes: api.getChanges(),
            layoutsByHid,
        });
        // ONE emission — the node config's `formSchema` receives the whole
        // serialized session; no REST persistence ever happened.
        onChange(blob, path);
        setOpen(false);
        setSeed(null);
    }, [seed, layoutsQuery.data, onChange, path]);

    if (!isAskNode || parsed === undefined || seedError) {
        return <>
            {(parsed === undefined || seedError) && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    <T>This form definition cannot be opened in the designer — edit the raw value so nothing gets lost.</T>
                </Typography>
            )}
            <FieldUnknownDefault {...props} />
        </>;
    }

    const summary = workflowUserFormSummary(parsed);

    return <Box sx={{ mt: 1 }}>
        {summary.length === 0
            ? (
                <Typography variant="body2" color="text.secondary">
                    <T>No form configured yet.</T>
                </Typography>
            )
            : (
                <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                    {summary.map((entry) => (
                        <Chip
                            key={entry.name}
                            size="small"
                            label={`${entry.label} · ${entry.fieldType}`}
                        />
                    ))}
                </Stack>
            )}
        <Button
            size="small"
            startIcon={<EditIcon />}
            onClick={handleOpen}
            sx={{ mt: 1 }}
        >
            <T>Edit form</T>
        </Button>

        <Dialog fullScreen open={open} onClose={handleCancel}>
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <Box
                    sx={{
                        display: 'flex', alignItems: 'center', gap: 1,
                        px: 2, py: 1, borderBottom: 1, borderColor: 'divider',
                    }}
                >
                    <Typography variant="h6" sx={{ flexGrow: 1 }}>
                        <T>Edit user input form</T>
                    </Typography>
                    <Button size="small" startIcon={<CloseIcon />} onClick={handleCancel}>
                        <T>Cancel</T>
                    </Button>
                    <Button size="small" variant="contained" startIcon={<CheckIcon />} onClick={handleApply}>
                        <T>Apply</T>
                    </Button>
                </Box>
                <Box sx={{ flexGrow: 1, minHeight: 0, overflow: 'hidden' }}>
                    {seed && (
                        <FormDesigner
                            hid={getHid(seed.form)}
                            form={seed.form}
                            dryRun
                            hideSave
                            saveRef={saveRef}
                        />
                    )}
                </Box>
            </Box>
        </Dialog>
    </Box>;
}

// The widget manages the whole `formSchema` value itself — a field-level
// Static/Dynamic toggle around it would stringify the blob. The fallback
// branch (FieldUnknownDefault) renders its own DataInput.
WorkflowFormSchemaWidget.hasDataInput = true;

export default WorkflowFormSchemaWidget;
