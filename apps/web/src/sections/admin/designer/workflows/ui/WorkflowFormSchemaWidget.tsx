import type { IDataInputScope, IField, IFieldsInputWidgetProps, IForm, ILayout, ISchema, IValues } from 'herp-types';
import { Button } from "herp-ui";
import { parseWorkflowUserForm, workflowUserFormSchema } from 'herp-types';
import React, { Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import QrCodeIcon from '@mui/icons-material/QrCode';
import TuneIcon from '@mui/icons-material/Tune';
import Axios from 'axios';
import Config from '../../../../../Config';
import FieldUnknownDefault from '../../../../../components/fields/inputWidgets/unknown/FieldUnknownDefault';
import Form from '../../../../../components/forms/Form';
import T, { useT } from '../../../../../components/translation/Translation';
import Modal from '../../../../../app/modal/Modal';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import FormDesigner from '../../forms/FormDesigner';
import type { DesignerSaveRef } from '../../_shared/save/DesignerSave';
import { useWorkflowDesignerActions } from '../WorkflowDesignerContext';
import { useNodeEdit } from './NodeEditContext';
import {
    addFieldOptions,
    schemaSubsetForKeys,
    toOptionalFields,
} from './WorkflowEntityContentWidget';
import {
    buildDesignerSeedForm,
    completeBlobFields,
    serializeWorkflowUserForm,
    workflowUserFormSummary,
} from './workflowUserFormDesigner';
import { nodeTypeBehavior } from '../nodeTypeBehaviors';
import RemovableFieldRow from './RemovableFieldRow';
import AddFieldAutocomplete from './AddFieldAutocomplete';

/**
 * @file Inline user-form editor of a workflow node's form-schema config key, in three modes:
 * `task` — the Ask-user-input form with the "Set initial values" prefill modal; `payload` — the
 * fields a printed scan code carries (Scan trigger `payloadSchema`), without prefill, plus the
 * "QR code…" builder (both from nodeTypeBehaviors `userForm`); `fields` — any other node's
 * `schema` config field (e.g. an app node's output schema), the field designer alone. All edit
 * through the real FormDesigner in a dry-run modal; unreadable values fall back to the raw editor.
 */

/** Which editor the widget is: see the file comment. */
type FormMode = 'task' | 'payload' | 'fields';

// The QR builder (and its QR renderer) is only needed once someone opens it.
const ScanCodeBuilderDialog = React.lazy(() => import('./ScanCodeBuilderDialog'));

/** Pill picker scope of the prefill values (mirrors the node inputs form). */
const PREFILL_INPUT_SCOPE: IDataInputScope = {
    pillTypes: ['context', 'date', 'user'],
};

/** Field config by hid — completes blobs whose entity references EXISTING
 *  library fields (the chooser stores references, not copies). */
async function fetchFieldConfig(hid: string): Promise<IField | undefined> {
    const response = await Axios.get<IField>(`${Config.backend_uri}/fields/${hid}`);
    return response.data && typeof response.data === 'object' ? response.data : undefined;
}

/**
 * Partial prefill editor of the "Set initial values" modal: rows for the
 * explicitly added form fields (each value may hold a `{{...}}` pill against
 * the job context), an autocomplete to add further fields, a remove button
 * per row — update-node semantics over the node's OWN designed form.
 */
function InitialValuesEditor(props: {
    schema: ISchema;
    draft: Record<string, unknown>;
    onDraftChange: (next: Record<string, unknown>) => void;
}) {
    const { schema, draft, onDraftChange } = props;
    const keys = Object.keys(draft);
    const keysSignature = keys.join('|');
    const formSchema = useMemo(
        () => toOptionalFields(schemaSubsetForKeys(schema, keys)),
        [schema, keysSignature], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const remaining = useMemo(
        () => addFieldOptions(schema, keys),
        [schema, keysSignature], // eslint-disable-line react-hooks/exhaustive-deps
    );

    const handleFormChange = useCallback((values: IValues) => {
        const { _hid: _drop, ...rest } = values;
        const next: Record<string, unknown> = {};
        for (const key of Object.keys(draft)) {
            next[key] = key in rest ? rest[key] : draft[key];
        }
        onDraftChange(next);
    }, [draft, onDraftChange]);

    const removableRow = useCallback((row: { children: React.ReactElement, path: (string | number)[] }) => (
        <RemovableFieldRow
            onRemove={() => {
                const { [String(row.path[0])]: _removed, ...rest } = draft;
                onDraftChange(rest);
            }}
        >
            {row.children}
        </RemovableFieldRow>
    ), [draft, onDraftChange]);

    return <Box sx={{ p: 2 }}>
        {keys.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                <T>No initial values yet — add the form fields to prefill.</T>
            </Typography>
        )}
        <Form
            showSaveButton={false}
            hid={'workflowAskUserInitialValues'}
            key={keysSignature}
            name="workflowAskUserInitialValues"
            schema={formSchema}
            values={{ _hid: '', ...draft }}
            onChange={handleFormChange}
            publishContext={false}
            allowDataInput
            dataInputScope={PREFILL_INPUT_SCOPE}
            fieldWrapper={removableRow}
            configuration={{ emitInvalidValues: true }}
        />
        {remaining.length > 0 && (
            <AddFieldAutocomplete
                options={remaining}
                onAdd={(name) => onDraftChange({ ...draft, [name]: null })}
                placeholder="Add field…"
                sx={{ mt: 1, maxWidth: 320 }}
            />
        )}
    </Box>;
}

/**
 * Inline form editor for a node's form-schema config (Ask-user-input
 * `formSchema`, Scan-trigger `payloadSchema`): the
 * sidebar shows a compact summary of the configured fields; "Edit form"
 * opens a herp modal mounting the REAL admin FormDesigner, seeded from the
 * node's blob (`buildDesignerSeedForm`). The ONLY difference to the
 * standalone designer is the save seam: nothing is ever persisted via REST —
 * the designer runs with `dryRun` + `hideSave`, and Apply serializes the
 * whole session (`DesignerSaveRef.getStoreState()` + `getChanges()`) into
 * one `IWorkflowUserForm` blob emitted as a single onChange. Closing
 * discards the session.
 *
 * "Set initial values" (task mode, shown once a form exists) opens a second
 * modal: the designed form rendered as a PARTIAL prefill editor whose values
 * (pills against the job context) are written to the node's `initialValues`
 * input. Payload mode (Scan trigger `payloadSchema`) has no prefill; its
 * "QR code…" button opens the ScanCodeBuilderDialog instead.
 *
 * Fields mode (a `schema` config field of any other node type) shows only
 * the summary and the designer. Fallback to the raw JSON editor for foreign
 * keys that are no `schema` field, unreadable values and broken blobs — same
 * pattern as WorkflowEntityFilterWidget.
 */
function WorkflowFormSchemaWidget(props: IFieldsInputWidgetProps<unknown>) {
    const t = useT();
    const { value, onChange, path } = props;
    const nodeEdit = useNodeEdit();
    const { setNodeInputs } = useWorkflowDesignerActions();
    const formMode: FormMode | undefined = nodeTypeBehavior(nodeEdit?.nodeTypeId).userForm
        ?? (props.field?.fieldType === 'schema' ? 'fields' : undefined);
    const isPayload = formMode === 'payload';
    const isFields = formMode === 'fields';

    const parsed = useMemo(() => parseWorkflowUserForm(value), [value]);

    const [open, setOpen] = useState(false);
    const [seed, setSeed] = useState<{ form: IForm; layout?: ILayout } | null>(null);
    const [seedError, setSeedError] = useState(false);
    const saveRef = useRef<DesignerSaveRef | null>(null);
    const [qrOpen, setQrOpen] = useState(false);

    // "Set initial values" modal: local draft, committed on Apply.
    const [prefillOpen, setPrefillOpen] = useState(false);
    const [prefillDraft, setPrefillDraft] = useState<Record<string, unknown>>({});
    const prefillSchema = useMemo<ISchema>(() => {
        if (!parsed) return {};
        try {
            return workflowUserFormSchema(parsed);
        } catch {
            return {};
        }
    }, [parsed]);

    // Template main layouts get embedded into the blob at Apply. Shares the
    // react-query cache with the designer's own `/layouts` fetch.
    const layoutsQuery = useConfiguration<ILayout[]>(open ? '/layouts' : undefined);

    const handleOpen = useCallback(async () => {
        if (!parsed) return;
        try {
            // Blobs may reference existing library fields without carrying
            // them (older saves) — fetch-complete before seeding, so the
            // designer session has every document.
            const completed = parsed.kind === 'blob'
                ? { kind: 'blob' as const, blob: await completeBlobFields(parsed.blob, fetchFieldConfig) }
                : parsed;
            const form = buildDesignerSeedForm(completed);
            const layout = completed.kind === 'blob' ? completed.blob.layout : undefined;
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

    const handleApply = useCallback(async () => {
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
        // Fields placed from the library exist in the session only as
        // references — fetch-complete so the persisted blob stays
        // self-contained (the api validates submissions against it).
        const completed = await completeBlobFields(blob, fetchFieldConfig);
        // ONE emission — the node config's `formSchema` receives the whole
        // serialized session; no REST persistence ever happened.
        onChange(completed, path);
        setOpen(false);
        setSeed(null);
    }, [seed, layoutsQuery.data, onChange, path]);

    const handlePrefillOpen = useCallback(() => {
        const current = nodeEdit?.inputs?.initialValues;
        setPrefillDraft(current && typeof current === 'object' && !Array.isArray(current)
            ? { ...(current as Record<string, unknown>) }
            : {});
        setPrefillOpen(true);
    }, [nodeEdit?.inputs]);

    const handlePrefillApply = useCallback(() => {
        if (!nodeEdit?.nodeId) return;
        const inputs = { ...(nodeEdit.inputs ?? {}) };
        if (Object.keys(prefillDraft).length > 0) inputs.initialValues = prefillDraft;
        else delete inputs.initialValues;
        setNodeInputs(nodeEdit.nodeId, inputs);
        setPrefillOpen(false);
    }, [nodeEdit, prefillDraft, setNodeInputs]);

    if (formMode === undefined || parsed === undefined || seedError) {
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
    const configLabel = nodeEdit?.config.label;
    const qrCaption = typeof configLabel === 'string' && configLabel ? configLabel : undefined;
    const prefillCount = nodeEdit?.inputs?.initialValues && typeof nodeEdit.inputs.initialValues === 'object'
        ? Object.keys(nodeEdit.inputs.initialValues as Record<string, unknown>).length
        : 0;

    return <Box sx={{ mt: 1 }}>
        {summary.length === 0
            ? (
                <Typography variant="body2" color="text.secondary">
                    {isPayload
                        ? <T>No payload fields: codes carry only the workflow and the key.</T>
                        : isFields
                            ? <T>No fields yet.</T>
                            : <T>No form configured yet.</T>}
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
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <Button size="small" startIcon={<EditIcon />} onClick={handleOpen}>
                {isFields ? <T>Edit fields</T> : <T>Edit form</T>}
            </Button>
            {isPayload && (
                <Button size="small" startIcon={<QrCodeIcon />} onClick={() => setQrOpen(true)}>
                    {t('QR code…')}
                </Button>
            )}
            {formMode === 'task' && summary.length > 0 && (
                <Button size="small" startIcon={<TuneIcon />} onClick={handlePrefillOpen}>
                    {t('Set initial values')}{prefillCount > 0 ? ` (${prefillCount})` : ''}
                </Button>
            )}
        </Stack>

        <Modal
            open={open}
            label={isPayload ? t('Edit payload form') : isFields ? t('Edit fields') : t('Edit user input form')}
            size="fullscreen"
            applyLabel={t('Apply')}
            onApply={handleApply}
            onClose={handleCancel}
        >
            <Box sx={{ height: '100%', minHeight: 0, overflow: 'hidden' }}>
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
        </Modal>

        <Modal
            open={prefillOpen}
            label={t('Set initial values')}
            size="md"
            applyLabel={t('Apply')}
            onApply={handlePrefillApply}
            onClose={() => setPrefillOpen(false)}
        >
            <InitialValuesEditor
                schema={prefillSchema}
                draft={prefillDraft}
                onDraftChange={setPrefillDraft}
            />
        </Modal>

        {qrOpen && (
            <Suspense fallback={null}>
                <ScanCodeBuilderDialog
                    open={qrOpen}
                    onClose={() => setQrOpen(false)}
                    triggerKey={nodeEdit?.config.key}
                    caption={qrCaption}
                    payloadSchema={value}
                />
            </Suspense>
        )}
    </Box>;
}

// The widget manages the whole `formSchema` value itself — a field-level
// Static/Dynamic toggle around it would stringify the blob. The fallback
// branch (FieldUnknownDefault) renders its own DataInput.
WorkflowFormSchemaWidget.hasDataInput = true;

export default WorkflowFormSchemaWidget;
