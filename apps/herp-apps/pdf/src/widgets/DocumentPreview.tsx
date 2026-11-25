import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, CircularProgress, Stack } from "herp-ui";
import { T, useAppApi, type InputWidgetProps } from "herp-widget";
import { parseOverrides, previewDocument, serializeOverrides } from "../preview/previewDocument.js";
import styles from "./DocumentPreview.module.css";

/**
 * @file The `documentPreview` input widget of the ask-user step: shows a
 * document as it will print, with page 1's letterhead under it and the
 * template's slots editable in place; warns when the letterhead is missing
 * or the template has issues. Built on herp-ui, the host's component kit.
 */

export interface DocumentPreviewConfiguration {
    /** Name of the rendering app (defaults to pdf.herp.app). */
    appName?: string;
    /** Machine name of the template to preview — read in `tenant`. */
    templateKey?: string;
    /** An exact template record instead of the key. */
    template?: string;
    /** Tenant the template, its stationery and the assets are read in. */
    tenant?: string;
    /**
     * The record the document is about. Put here by the workflow — the ask-user
     * step resolves `{{context(nodes:/document/content;)}}` into the widget's
     * configuration — so the preview shows exactly the data the pdf will get,
     * read with the job's permissions, and this app needs no read rights.
     */
    data?: unknown;
    /** Further named sources for the template, resolved per run like `data`. */
    scopes?: Record<string, unknown>;
}

type Props = InputWidgetProps<string, DocumentPreviewConfiguration>;

/** The app's /api/preview answer. */
interface PreviewResponse {
    html: string;
    /** Page 1's stationery as an image data URI. */
    letterhead?: string;
    /** Why a named letterhead is missing. */
    warning?: string;
    /** What the block registry finds wrong with the template. */
    issues?: string[];
}

const DEFAULT_APP = "pdf.herp.app";
/** How long typing may go on before the field value follows. */
const EDIT_DELAY_MS = 300;
/** The shadow host's horizontal padding (see previewDocument's `:host` rule), both sides. */
const HOST_PADDING_PX = 32;

/**
 * Shrinks the sheet to the room the dialog gives it, never above its real
 * size. `zoom`, not a transform: zoom scales the LAYOUT too, so the scroll
 * height matches what is seen and a click lands in the slot under the cursor.
 */
function fitSheet(host: HTMLElement, sheet: HTMLElement): void {
    sheet.style.zoom = "1";
    const natural = sheet.offsetWidth;
    if (natural <= 0) return;
    const available = host.clientWidth - HOST_PADDING_PX;
    sheet.style.zoom = String(Math.min(1, Math.max(0.2, available / natural)));
}

/**
 * Preview of a document with its editable slots (the ones the TEMPLATE marks
 * with `slot`): the sheet shows the html the pdf is printed from, and what is
 * typed into a slot becomes the field value — a JSON object of slot → text the
 * workflow hands to the createPdf node as `overrides`.
 *
 * The sheet lives in a shadow root: the template's css must not reach the
 * host page, and the host's must not reach the document. It is rendered once
 * per template and record and then edited in place — re-rendering on every
 * keystroke would throw the caret out of the text being typed.
 */
export default function DocumentPreview(props: Props) {
    const { value, onChange, widget } = props;
    const configuration = (widget?.configuration ?? {}) as DocumentPreviewConfiguration;
    const api = useAppApi(configuration.appName ?? DEFAULT_APP);

    const hostRef = useRef<HTMLDivElement | null>(null);
    const overridesRef = useRef<Record<string, string>>(parseOverrides(value));
    const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    const [preview, setPreview] = useState<PreviewResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const html = preview?.html ?? null;
    const [edited, setEdited] = useState(Object.keys(overridesRef.current).length > 0);
    const [generation, setGeneration] = useState(0);

    // The record arrives as a fresh object with every form render; its content
    // decides whether the preview has to be fetched again.
    const dataKey = useMemo(
        () => JSON.stringify({ data: configuration.data ?? null, scopes: configuration.scopes ?? null }),
        [configuration.data, configuration.scopes],
    );
    const template = configuration.templateKey ?? configuration.template;
    const tenant = configuration.tenant;

    useEffect(() => {
        if (!template) {
            setError("No template configured for the preview");
            return;
        }
        let cancelled = false;
        setError(null);
        setPreview(null);
        const { data, scopes } = JSON.parse(dataKey) as { data: unknown; scopes: unknown };
        api.post<PreviewResponse>("/preview", {
            ...(configuration.templateKey ? { templateKey: configuration.templateKey } : { template }),
            tenant,
            data,
            scopes,
            overrides: overridesRef.current,
        })
            .then((response) => {
                if (cancelled) return;
                if (typeof response.data?.html !== "string") {
                    setError("The preview could not be rendered");
                    return;
                }
                setPreview(response.data);
            })
            .catch((e: unknown) => {
                if (cancelled) return;
                const body = (e as { response?: { data?: unknown } })?.response?.data;
                const message = typeof body === "string" ? body
                    : (body && typeof body === "object" ? (body as { message?: unknown; error?: unknown }).message ?? (body as { error?: unknown }).error : undefined);
                setError(typeof message === "string" && message.length > 0 ? message : "The preview could not be rendered");
            });
        return () => { cancelled = true; };
    }, [api, template, tenant, dataKey, generation, configuration.templateKey]);

    // Sheet into the shadow root, and every edit of a slot into the value.
    useEffect(() => {
        const host = hostRef.current;
        if (!host || preview === null) return;
        const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
        const { css, markup } = previewDocument(preview.html, preview.letterhead);
        root.innerHTML = `<style>${css}</style>${markup}`;

        const onInput = (event: Event) => {
            const target = event.target instanceof Element ? event.target.closest("[data-slot]") : null;
            const key = target?.getAttribute("data-slot");
            if (!target || !key) return;
            // innerText keeps the line breaks an editor typed, and drops any
            // formatting a paste brought along — the document takes text.
            overridesRef.current = { ...overridesRef.current, [key]: (target as HTMLElement).innerText };
            setEdited(true);
            clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => onChangeRef.current(serializeOverrides(overridesRef.current)), EDIT_DELAY_MS);
        };
        root.addEventListener("input", onInput);

        // Follows the dialog: a resized window or a wider dialog re-fits the sheet.
        // Width only: the zoom changes the sheet's HEIGHT, and reacting to that
        // would feed the observer its own change.
        const sheet = root.querySelector<HTMLElement>(".page");
        let fittedWidth = -1;
        const observer = sheet ? new ResizeObserver(() => {
            if (host.clientWidth === fittedWidth) return;
            fittedWidth = host.clientWidth;
            fitSheet(host, sheet);
        }) : undefined;
        if (sheet && observer) {
            fittedWidth = host.clientWidth;
            fitSheet(host, sheet);
            observer.observe(host);
        }

        return () => {
            observer?.disconnect();
            root.removeEventListener("input", onInput);
            // A pending edit still reaches the value when the sheet goes away.
            if (timerRef.current !== undefined) {
                clearTimeout(timerRef.current);
                timerRef.current = undefined;
                onChangeRef.current(serializeOverrides(overridesRef.current));
            }
        };
    }, [preview]);

    const reset = useCallback(() => {
        overridesRef.current = {};
        setEdited(false);
        onChangeRef.current(null);
        setGeneration((current) => current + 1);
    }, []);

    return (
        <Stack spacing={1}>
            {error && <Alert severity="error"><T>{error}</T></Alert>}
            {preview?.warning && <Alert severity="warning"><T>{preview.warning}</T></Alert>}
            {preview?.issues && preview.issues.length > 0 && (
                // One fixed sentence to translate; the findings go in untranslated.
                <Alert severity="warning">
                    <T replace={{ "%issues%": preview.issues.join("; ") }}>The template has issues: %issues%.</T>
                </Alert>
            )}
            {!error && html === null && (
                <div className={styles.loading}><CircularProgress size={28} /></div>
            )}
            <div ref={hostRef} className={styles.sheet} hidden={html === null} />
            {edited && (
                <div>
                    <Button size="small" onClick={reset}><T>Reset edited texts</T></Button>
                </div>
            )}
        </Stack>
    );
}
