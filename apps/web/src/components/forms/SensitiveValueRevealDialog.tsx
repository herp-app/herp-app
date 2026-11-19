import type { ISchema, IValues } from "herp-types";
import { Alert } from "herp-ui";
import { REVEAL_ONCE_KEY, hidHex } from "herp-types";
import { Box, IconButton, TextField, Tooltip } from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Modal } from "../../app/modal/Modal";
import { useT } from "../translation/Translation";
import { getHid } from "../../utils/helper";
import outer from "../../ui/spacing/outerSpacing.module.css";

/**
 * @file Dialog that shows reveal-once values (e.g. a freshly issued api key) a single time after the
 * save that generated them, with copy buttons.
 */

export interface IRevealedValue {
    /** Untranslated label; the dialog translates it. */
    label: string;
    value: string;
}

/**
 * The values a create response reveals once (the fields its `REVEAL_ONCE_KEY`
 * marker lists), in the order to show them: the record id (the part of the
 * hid after the type), each revealed field under its schema label, and — when
 * exactly one field is revealed — the `<id>.<value>` form clients such as
 * WebDAV and MCP take as one credential (the api key's `<keyId>.<secret>`).
 * The label of that form is translated in parts, so it follows the field
 * label's translation. Empty when the response carries no marker, which is
 * the case for every record without a reveal-once value.
 */
export function revealedValues(response: IValues | undefined, fields: ISchema | undefined): Array<IRevealedValue> {
    const marker = response?.[REVEAL_ONCE_KEY];
    if (!response || !Array.isArray(marker)) return [];

    const revealed: Array<IRevealedValue> = [];
    for (const name of marker) {
        if (typeof name !== "string") continue;
        const value = response[name];
        if (typeof value !== "string" || value === "") continue;
        revealed.push({ label: fields?.[name]?.label || name, value });
    }
    if (revealed.length === 0) return [];

    const hid = getHid(response);
    const id = hid.includes(".") ? hidHex(hid) : hid;
    if (!id) return revealed;

    const values: Array<IRevealedValue> = [{ label: "ID", value: id }, ...revealed];
    if (revealed.length === 1) {
        values.push({ label: `{{t(ID)}}.{{t(${revealed[0].label})}}`, value: `${id}.${revealed[0].value}` });
    }
    return values;
}

function RevealedValue({ entry }: { entry: IRevealedValue }) {
    const t = useT();
    const [copied, setCopied] = useState(false);

    const copy = useCallback(async () => {
        try {
            await navigator.clipboard.writeText(entry.value);
            setCopied(true);
        } catch {
            // The clipboard can be unavailable (no permission, insecure origin);
            // the value stays selectable in the field.
            setCopied(false);
        }
    }, [entry.value]);

    return <TextField
        label={t(entry.label)}
        value={entry.value}
        fullWidth
        margin="dense"
        onFocus={(event) => event.target.select()}
        InputProps={{
            readOnly: true,
            sx: { fontFamily: "monospace" },
            endAdornment: <Tooltip title={copied ? t("Copied") : t("Copy")}>
                <IconButton edge="end" onClick={copy} aria-label={t("Copy")}>
                    {copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                </IconButton>
            </Tooltip>,
        }}
    />;
}

type Props = {
    open: boolean;
    /** Untranslated path-bar label, usually the entity label. */
    title: string;
    values: Array<IRevealedValue>;
    onClose: () => void;
};

/** Vetoes every close but Done: Escape, a backdrop click and a crumb of a modal below. */
const onlyDoneCloses = () => false;

/**
 * Shows values the server reveals exactly once — a newly generated api-key
 * secret — read-only, each with a copy button. Display only: nothing here is
 * input, and closing it is the last chance to see the values. So Done is the
 * only way out: it has no close button, and Escape, a stray click on the
 * backdrop or a crumb of a modal below it do not close it.
 */
export default function SensitiveValueRevealDialog({ open, title, values, onClose }: Props) {
    const t = useT();
    return <Modal
        open={open}
        label={t(title)}
        size="sm"
        onClose={onClose}
        onApply={onClose}
        applyLabel={t("Done")}
        showClose={false}
        closeOnBackdrop={false}
        canClose={onlyDoneCloses}
    >
        <Box sx={{ p: 2 }}>
            <Alert severity="warning" className={outer.mb2}>
                {t("Copy this now — it cannot be shown again.")}
            </Alert>
            {values.map((entry, index) => <RevealedValue key={`${index}:${entry.label}`} entry={entry} />)}
        </Box>
    </Modal>;
}

type PendingReveal = { title: string; values: Array<IRevealedValue>; done: () => void };

export interface IRevealOnceStep {
    /**
     * Shows the values `response` reveals once and resolves when the user
     * closes the dialog, at once when it reveals nothing. A create flow awaits
     * it before anything that would unmount the caller — promoting the tab,
     * going back, selecting the new record in a picker — so the values are not
     * lost on the way.
     */
    reveal: (response: IValues | undefined, fields: ISchema | undefined, title: string) => Promise<void>;
    /** The dialog while values are pending; the caller renders it in its own tree. */
    revealDialog: ReactNode;
}

/**
 * The one-time reveal step of a create flow, meant for every place that
 * creates records through the content endpoint: the form page, the "create"
 * tab of a reference picker.
 */
export function useRevealOnce(): IRevealOnceStep {
    const [pending, setPending] = useState<PendingReveal | null>(null);

    const reveal = useCallback((response: IValues | undefined, fields: ISchema | undefined, title: string) => {
        const values = revealedValues(response, fields);
        if (values.length === 0) return Promise.resolve();
        return new Promise<void>((resolve) => setPending({ title, values, done: resolve }));
    }, []);

    const revealDialog = useMemo(() => pending && <SensitiveValueRevealDialog
        open
        title={pending.title}
        values={pending.values}
        onClose={() => {
            pending.done();
            setPending(null);
        }}
    />, [pending]);

    return useMemo(() => ({ reveal, revealDialog }), [reveal, revealDialog]);
}
