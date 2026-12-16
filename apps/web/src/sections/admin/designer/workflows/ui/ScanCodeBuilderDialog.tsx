import type { ISchema, IValues } from 'herp-types';
import { Alert, Button, Text } from "herp-ui";
import type { FormError } from '../../../../../components/forms/FormAction';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Stack } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DownloadIcon from '@mui/icons-material/Download';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { SCAN_CODE_MAX_BYTES } from 'herp-core';
import { parseWorkflowUserForm, workflowUserFormSchema } from 'herp-types';
import Form from '../../../../../components/forms/Form';
import T, { useT } from '../../../../../components/translation/Translation';
import Modal from '../../../../../app/modal/Modal';
import { workflowTaskFormConfig } from '../../../../../components/workflowTasks/workflowTaskForm';
import { useWorkflowMeta } from '../WorkflowDesignerContext';
import { useWorkflowHid } from '../WorkflowHidContext';
import { stripFormHid } from '../utils/formValues';
import { scanCodeDraft, scanCodeFileName } from '../utils/scanCodeBuilder';
import outer from "../../../../../ui/spacing/outerSpacing.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The scan trigger's QR code builder: a form generated from the trigger's payload schema
 * (plain values, no pills; a reference field picks a record), the live QR code (error correction
 * Q, quiet zone, black on white), the encoded text with copy and byte count, and PNG (1024 px)
 * and SVG downloads that are enabled only for a saved workflow, valid values and a code of at most
 * SCAN_CODE_MAX_BYTES. The code text is herp-core `buildScanTriggerCode` (see scanCodeBuilder).
 */

const PREVIEW_SIZE = 240;
const PNG_SIZE = 1024;
const EMPTY_SCHEMA: ISchema = {};
/** The builder's form starts empty, without schema defaults (stable identity: no re-seed per render). */
const EMPTY_VALUES: IValues = { _hid: '' };

/** Shared QR rendering: error correction Q, 4-module quiet zone, black on white (scans in dark
 *  mode and on paper alike). */
const QR_STYLE = { level: 'Q', marginSize: 4, bgColor: '#ffffff', fgColor: '#000000' } as const;

/** Whether a payload schema value cannot be read (a code built from it would lose fields). */
function isBrokenPayloadSchema(payloadSchema: unknown): boolean {
    const parsed = parseWorkflowUserForm(payloadSchema);
    if (!parsed) return true;
    try {
        workflowUserFormSchema(parsed);
        return false;
    } catch {
        return true;
    }
}

function download(href: string, fileName: string) {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.download = fileName;
    anchor.click();
}

export interface IScanCodeBuilderDialogProps {
    open: boolean;
    onClose: () => void;
    /** The scan trigger's `key` config value. */
    triggerKey: unknown;
    /** Caption of the code (the trigger's `label` config). */
    caption?: string;
    /** The scan trigger's `payloadSchema` config value. */
    payloadSchema: unknown;
}

export default function ScanCodeBuilderDialog(props: IScanCodeBuilderDialogProps) {
    const { open, onClose, triggerKey, caption, payloadSchema } = props;
    const t = useT();
    const meta = useWorkflowMeta();
    const { hid, unsaved } = useWorkflowHid();

    // Same render configuration the task forms use (schema + designer layout);
    // undefined for an empty payload — the code then carries none.
    const formConfig = useMemo(() => workflowTaskFormConfig(payloadSchema), [payloadSchema]);
    const broken = useMemo(() => isBrokenPayloadSchema(payloadSchema), [payloadSchema]);
    const schema = formConfig?.schema ?? EMPTY_SCHEMA;

    const [values, setValues] = useState<Record<string, unknown>>({});
    const [fieldErrors, setFieldErrors] = useState(0);
    const [copied, setCopied] = useState(false);

    const handleChange = useCallback((next: IValues) => setValues(stripFormHid(next)), []);
    const handleErrors = useCallback((errors: FormError[]) => setFieldErrors(errors.length), []);

    const draft = useMemo(
        () => scanCodeDraft({ workflowHid: hid, unsaved, triggerKey, schema, values, fieldErrors }),
        [hid, unsaved, triggerKey, schema, values, fieldErrors],
    );

    // A new text needs a new copy.
    useEffect(() => setCopied(false), [draft.text]);

    const svgRef = useRef<SVGSVGElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const keyText = typeof triggerKey === 'string' ? triggerKey : '';

    const handleCopy = useCallback(async () => {
        if (!draft.text) return;
        try {
            await navigator.clipboard.writeText(draft.text);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    }, [draft.text]);

    const handlePng = useCallback(() => {
        const canvas = canvasRef.current;
        if (!draft.downloadable || !canvas) return;
        download(canvas.toDataURL('image/png'), scanCodeFileName(meta.name, keyText, 'png'));
    }, [draft.downloadable, meta.name, keyText]);

    const handleSvg = useCallback(() => {
        const svg = svgRef.current;
        if (!draft.downloadable || !svg) return;
        // A data URL like the PNG path: a blob URL revoked right after click() breaks the
        // asynchronous download in Safari (and at times Firefox).
        const svgText = new XMLSerializer().serializeToString(svg);
        download('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText), scanCodeFileName(meta.name, keyText, 'svg'));
    }, [draft.downloadable, meta.name, keyText]);

    return <Modal
        open={open}
        label={t('QR code')}
        size="md"
        showApply={false}
        onClose={onClose}
    >
        <Box sx={{ p: 2 }}>
            {draft.saveFirst
                ? (
                    <Alert severity="info">
                        <T>Save the workflow first: a printed code names the saved workflow and its saved trigger key.</T>
                    </Alert>
                )
                : broken ? (
                    <Alert severity="error">
                        <T>The payload form cannot be read, so no code can be built from it.</T>
                    </Alert>
                ) : <>
                    {caption && <Text className={u.mb1} variant="h5">{caption}</Text>}
                    {formConfig
                        ? (
                            <Form
                                key={keyText}
                                showSaveButton={false}
                                hid={'workflowScanCodePayload'}
                                name="workflowScanCodePayload"
                                schema={formConfig.schema}
                                layouts={formConfig.layouts}
                                values={EMPTY_VALUES}
                                // No seeded defaults: Form emits onChange only after a user edit, so
                                // a shown default would never reach the code — the form shows
                                // exactly what the code carries.
                                applySchemaDefaults={false}
                                onChange={handleChange}
                                onErrors={handleErrors}
                                publishContext={false}
                                allowDataInput={false}
                            />
                        )
                        : (
                            <Text variant="body2" color="muted">
                                <T>This trigger declares no payload: the code only names the workflow and the key.</T>
                            </Text>
                        )}

                    <Stack spacing={1.5} sx={{ mt: 2, alignItems: 'center' }}>
                        {draft.text && (
                            <Box sx={{ bgcolor: '#ffffff', borderRadius: 1, lineHeight: 0 }}>
                                <QRCodeSVG ref={svgRef} value={draft.text} size={PREVIEW_SIZE} {...QR_STYLE} />
                            </Box>
                        )}
                        {/* The PNG source: drawn off-screen at print resolution. */}
                        {draft.text && (
                            <Box sx={{ display: 'none' }}>
                                <QRCodeCanvas ref={canvasRef} value={draft.text} size={PNG_SIZE} {...QR_STYLE} />
                            </Box>
                        )}
                        {draft.text && (
                            <Box
                                component="code"
                                sx={{ alignSelf: 'stretch', p: 1, borderRadius: 1, bgcolor: 'action.hover', fontSize: 12, wordBreak: 'break-all' }}
                            >
                                {draft.text}
                            </Box>
                        )}
                        {draft.text && (
                            <Text variant="caption" color={draft.bytes > SCAN_CODE_MAX_BYTES ? 'error' : 'muted'}>
                                <T replace={{ '%bytes%': draft.bytes, '%max%': SCAN_CODE_MAX_BYTES }}>%bytes% of %max% bytes</T>
                            </Text>
                        )}
                        {draft.problems.map((problem) => (
                            <Alert key={problem} severity="warning" className={outer.stretch}><T>{problem}</T></Alert>
                        ))}
                        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                            <Button size="small" startIcon={<ContentCopyIcon />} disabled={!draft.text} onClick={handleCopy}>
                                {copied ? t('Copied') : t('Copy text')}
                            </Button>
                            <Button size="small" variant="contained" startIcon={<DownloadIcon />} disabled={!draft.downloadable} onClick={handlePng}>
                                PNG
                            </Button>
                            <Button size="small" variant="contained" startIcon={<DownloadIcon />} disabled={!draft.downloadable} onClick={handleSvg}>
                                SVG
                            </Button>
                        </Stack>
                    </Stack>

                    <Alert severity="info" className={outer.mt2}>
                        <T>Renaming the trigger key, or renaming, removing or adding required payload fields, invalidates every code printed so far.</T>
                    </Alert>
                </>}
        </Box>
    </Modal>;
}
